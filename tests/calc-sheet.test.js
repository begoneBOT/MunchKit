import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  evaluateSheet,
  pasteCells,
  sheetCSV,
  mountSheet,
} from "../src/calc/sheet.js";
test("Rows and rectangular ranges use live values, skip labels, preserve full precision and support nesting", () => {
  const input = {
    A1: "Qty",
    A2: "3",
    A3: "2",
    B1: "Cost",
    B2: "4.5",
    B3: "2.25",
    C1: "Total",
    C2: "=A2*B2",
    C3: "=a3 × b3",
    C4: "=SUM(C2:C3)",
    D1: "=AVERAGE(A1:B4)",
    D2: "=MIN(B3:A2)",
    D3: "=MAX(A2:B3,C4)",
    D4: "=ROUND(SQRT(16)+MEDIAN(A2:B3),1)",
    D5: "=COUNT(C1:C4)",
    D6: "=PRODUCT(A2:A3)",
  };
  const first = evaluateSheet(input);
  assert.deepEqual(first.errors, {});
  const v = first.values;
  assert.equal(v.C4, 18);
  assert.equal(v.D1, 2.9375);
  assert.equal(v.D2, 2);
  assert.equal(v.D3, 18);
  assert.equal(v.D4, 6.6);
  assert.equal(v.D5, 3);
  assert.equal(v.D6, 6);
  input.A2 = "8";
  assert.equal(evaluateSheet(input).values.C4, 40.5);
  assert.equal(first.values.C4, 18);
});
test("Signed numbers, exponents, angle modes, percentages and blank arithmetic are explicit", () => {
  const cells = {
    A1: "−1.2E-2",
    A2: "=SIN(30)",
    B1: "=COS(PI())",
    C2: "=10+Z2",
    D1: "=-2^2",
    E2: "=2^-3",
    F1: "=A1+E2+F2",
    F3: "=200*12.5%",
    F4: "=2^3^2",
    F5: "=SUM(A10:B40)",
  };
  const { values: v, errors } = evaluateSheet(cells, true);
  assert.equal(v.A1, -0.012);
  assert.equal(v.A2, 0.5);
  assert.equal(evaluateSheet(cells).values.B1, -1);
  assert.equal(errors.C2.code, "#REF!");
  assert.equal(v.D1, -4);
  assert.equal(v.E2, 0.125);
  assert.equal(v.F1, 0.113);
  assert.equal(v.F3, 25);
  assert.equal(v.F4, 512);
  assert.equal(v.F5, 0);
});
test("Cycle detection propagates through ranges while valid independent cells keep working", () => {
  const calc = evaluateSheet({
    A1: "=B1",
    B1: "=C1+2",
    C1: "=SUM(A1:A4)",
    D1: "=A1+5",
    D2: "=D2",
    E1: "=6*7",
    F1: "=E1/0",
    F2: "=AVERAGE(A9:A13)",
  });
  for (const k of ["A1", "B1", "C1", "D1", "D2"])
    assert.equal(calc.errors[k].code, "#CYCLE!");
  assert.equal(calc.values.E1, 42);
  assert.equal(calc.errors.F1.code, "#DIV/0!");
  assert.equal(calc.errors.F2.code, "#DIV/0!");
  assert.throws(() => sheetCSV(calc));
});
test("The formula grammar rejects unrecognized names, invalid references, oversized cells and non-real results", () => {
  for (const formula of [
    "=globalThis.x=1",
    "=constructor()",
    "=eval(1)",
    "=A0",
    "=A41",
    "=G1",
    "=SQRT(-3)",
    "=SUM(A2:)",
    "=A2:B3",
    "=2+",
    "=1/0",
    "=1e999",
    "=1e-999",
    "=" + "2".repeat(160),
  ]) {
    assert.ok(evaluateSheet({ A1: formula }).errors.A1, formula);
  }
  assert.equal(
    evaluateSheet({ A1: "text", B1: "=A1+2" }).errors.B1.code,
    "#VALUE!",
  );
});
test("A long reference chain does not stack deeply nested expressions across cells", () => {
  const all = Array.from(
    { length: 240 },
    (_, i) => "ABCDEF"[i % 6] + (Math.floor(i / 6) + 1),
  );
  const cells = Object.fromEntries(
    all.map((a, i) => [
      a,
      i === all.length - 1
        ? "1"
        : "=" + "(".repeat(70) + all[i + 1] + ")".repeat(70) + "+1",
    ]),
  );
  assert.equal(evaluateSheet(cells).values.A1, 240);
  cells.F40 = "=A1";
  assert.equal(evaluateSheet(cells).errors.A1.code, "#CYCLE!");
});
test("TSV paste is atomic and exported labels cannot become spreadsheet formulas", () => {
  const src = { C4: "kept" };
  const next = pasteCells(
    src,
    'Name\tQty\tCost\r\nWidget\t2\t=A3+B2\r\n3\t"foo"\t@warning\r\n',
    0,
    0,
  );
  assert.deepEqual(src, { C4: "kept" });
  assert.equal(next.C2, "=A3+B2");
  const csv = sheetCSV(evaluateSheet(next));
  assert.equal(
    csv,
    '"Name","Qty","Cost"\r\n"Widget",2,5\r\n3,"""foo""","\'@warning"\r\n,,"kept"\r\n',
  );
  assert.equal(
    sheetCSV(evaluateSheet({ A1: "'=1+2", B1: "-3" })),
    '"\'=1+2",-3\r\n',
  );
  assert.throws(() => pasteCells(src, "2\t3", 39, 5));
  assert.throws(() => pasteCells(src, "1\n2", 39, 0));
  assert.throws(() => sheetCSV(evaluateSheet({})));
});
test("Keyboard editing, formula dependencies, transfer and undo use the integrated state contract", async (t) => {
  const { window } = new JSDOM("<main/>"),
    doc = window.document,
    prior = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    window.close();
    if (prior) globalThis.document = prior;
    else delete globalThis.document;
  });
  const state = { lists: Array.from({ length: 6 }, () => []) };
  let csv, answer;
  const panel = mountSheet(doc.querySelector("main"), {
    state,
    button(parent, label, fn, cls) {
      const b = doc.createElement("button");
      b.textContent = label;
      b.onclick = fn;
      b.className = cls || "";
      parent.append(b);
      return b;
    },
    setAnswer: (v) => (answer = v),
    download: (_, b) => (csv = b),
    setList: (i, v) => (state.lists[i] = v),
  });
  const click = (label) =>
    [...doc.querySelectorAll("button")]
      .find((b) => b.textContent === label)
      .click();
  const edit = doc.querySelector("input");
  const update = (v) => {
    edit.value = v;
    edit.oninput();
  };
  const key = (k) =>
    edit.dispatchEvent(
      new window.KeyboardEvent("keydown", { key: k, cancelable: true }),
    );
  update("21");
  edit.setSelectionRange(1, 1);
  key("ArrowRight");
  assert.equal(state.sheetUI.col, 0);
  update("2");
  edit.setSelectionRange(1, 1);
  key("ArrowRight");
  assert.equal(state.sheetUI.col, 1);
  key("ArrowLeft");
  assert.equal(state.sheetUI.col, 0);
  key("Tab");
  update("=A1*3");
  key("Enter");
  update("=B1+4");
  click("→ Ans");
  assert.equal(answer, 10);
  click("Column B → L1");
  assert.deepEqual(state.lists[0], [6, 10]);
  panel.press("Left");
  panel.press("Up");
  update("4");
  click("Export CSV");
  assert.equal(await csv.text(), "4,12\r\n,16\r\n");
  click("Undo");
  assert.equal(edit.value, "2");
  click("Clear sheet");
  assert.deepEqual(state.sheetUI.cells, {});
  click("Example");
  click("→ Ans");
  assert.equal(answer, 18);
  panel.dispose();
});
