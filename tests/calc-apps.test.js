import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { mountApps } from "../src/calc/apps.js";
import { amortization, cashFlows, solveTVM } from "../src/calc/apps-finance.js";
import { linearSystem, polynomial, convert } from "../src/calc/apps-solvers.js";
import { execute, parseProgram, programName } from "../src/calc/apps-basic.js";

function near(actual, expected, epsilon = 1e-8) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon * Math.max(1, Math.abs(expected)),
    actual + " ≠ " + expected,
  );
}
const terms = {
  n: 36,
  py: 12,
  cy: 12,
  rate: 6,
  pv: 12000,
  pmt: 0,
  fv: 0,
  begin: false,
};
test("TVM solves all five terms with matched or unequal frequencies, including zero rates", () => {
  near(solveTVM("pmt", terms), -365.06324941866);
  for (const rate of [-1, 0, 1e-8, 6, 10])
    for (const begin of [true, false])
      for (const cy of [1, 4, 12]) {
        const t = { ...terms, rate, begin, cy };
        t.pmt = solveTVM("pmt", t);
        near(solveTVM("pv", t), t.pv);
        near(solveTVM("fv", t), t.fv);
        near(solveTVM("n", t), t.n);
        near(solveTVM("rate", t), t.rate);
        let balance = t.pv;
        const growth = (1 + rate / 100 / cy) ** (cy / t.py);
        for (let i = 0; i < t.n; i++)
          balance = begin
            ? (balance + t.pmt) * growth
            : balance * growth + t.pmt;
        near(balance, 0, 1e-7);
      }
  assert.throws(() => solveTVM("rate", { ...terms, pmt: 100 }));
  assert.throws(() => solveTVM("n", { ...terms, pmt: -1 }));
  assert.throws(() => solveTVM("pmt", { ...terms, py: 0 }));
});
test("amortization balances close at zero and reconcile with the payment total", () => {
  const { payment, interest, rows } = amortization(terms);
  near(rows[0][3], 60);
  near(interest, 1142.27697907181);
  near(interest + terms.pv, terms.n * payment);
  assert.equal(rows.at(-1)[4], 0);
  near(
    rows.reduce((s, r) => s + r[2], 0),
    terms.pv,
  );
  near(amortization({ ...terms, rate: 0 }).payment, terms.pv / terms.n);
  assert.throws(() => amortization({ ...terms, n: 1201 }));
});
test("cash flow timing, negative IRR and ambiguous roots", () => {
  const v = cashFlows([-1000, 300, 400, 500], 8);
  near(v.npv, -1000 + 300 / 1.08 + 400 / 1.08 ** 2 + 500 / 1.08 ** 3);
  near(v.irr, 8.896339469335);
  near(cashFlows([0, -100, 90, 0], 0).irr, -10);
  near(cashFlows([-1, 0, 4], 10).irr, 100);
  near(cashFlows([-10, 5, 5], 0).irr, 0);
  for (const f of [
    [100, -230, 132],
    [1, 2, 3],
  ])
    assert.equal(cashFlows(f, 0).irr, null);
  assert.throws(() => cashFlows([2, 4], -100));
});
test("polynomial roots include complex pairs, zeros, repeated factors and disparate scales", () => {
  assert.deepEqual(polynomial([1, 0, 2, 0, 1]), [
    [0, -1],
    [0, -1],
    [0, 1],
    [0, 1],
  ]);
  assert.deepEqual(polynomial([1, 0, 0, 0]), [
    [0, 0],
    [0, 0],
    [0, 0],
  ]);
  const triple = polynomial([1, 2, -1, -5, -4, -1]);
  triple.slice(0, 3).forEach(([x, y]) => {
    near(x, -1);
    near(y, 0);
  });
  const real = polynomial([1, -6, 11, -6]);
  real.forEach(([x, y], i) => {
    near(x, i + 1);
    near(y, 0);
  });
  const wide = polynomial([1, 1e9, 1]);
  near(wide[1][0], -1e-9, 1e-16);
  const eighth = polynomial([1, 0, 0, 0, 0, 0, 0, 0, -1]);
  assert.equal(eighth.length, 8);
  eighth.forEach(([x, y]) => near(Math.hypot(x, y), 1));
  assert.throws(() => polynomial([0, 1, 2]));
});
test("linear systems reject non-unique answers, conversion handles offsets", () => {
  const result = linearSystem(
    [
      [0, 1, 2],
      [1, 0, 4],
      [2, 3, 1],
    ],
    [8, 13, 11],
  );
  result.forEach((x, i) => near(x, i + 1));
  assert.throws(() =>
    linearSystem(
      [
        [1, 2],
        [2, 4],
      ],
      [5, 10],
    ),
  );
  near(convert(32, "Temperature", "°F", "K"), 273.15);
  near(convert(1, "Length", "mi", "ft"), 5280);
  near(convert(180, "Angle", "deg", "rad"), Math.PI);
});
function run(code, values = [], options = {}) {
  const prg = execute(code, options);
  let event = prg.next();
  for (const v of values) {
    assert.equal(event.done, false);
    event = prg.next(v);
  }
  assert.equal(event.done, true);
  return event.value;
}
test("program prompts validate and resume with private variable snapshots", () => {
  const shared = { x: 4 };
  const p = execute('Input "Your value",X\nDisp X²', { variables: shared });
  assert.equal(p.next().value.label, "Your value");
  assert.ok(p.next("1/0").value.error);
  const result = p.next("2+3");
  assert.equal(result.done, true);
  assert.equal(result.value.variables.x, 5);
  assert.deepEqual(result.value.lines, ["25"]);
  assert.equal(shared.x, 4);
});
test("programs branch, iterate, store and position output", () => {
  const sum =
    ':Prompt N\n:0→S\nFor(I,N,1,-1)\nS+I->S\nEnd\nIf S≥10\nThen\nDisp "TOTAL",S\nElse\nDisp "SMALL"\nEnd';
  assert.deepEqual(run(sum, [5]).lines, ["TOTAL 15"]);
  assert.deepEqual(run(sum, [2]).lines, ["SMALL"]);
  const nested =
    "X=0\nWhile X<2\nX=X+1\nEnd\nRepeat X=4\nX=X+1\nEnd\nIf X!=4\nStop\nOutput(2,3,X)\nReturn\nDisp 5";
  assert.deepEqual(run(nested).lines, ["", "  4"]);
  const trig = run(
    "Prompt A,B\nIf A=B Then\nDisp sin(A)\nElse\nDisp 0\nEnd",
    [30, 30],
    { degrees: true },
  );
  near(trig.ans, 0.5);
  assert.equal(run("E=3\nI=2\nX=1\nDisp I+X+E").ans, 6);
  assert.deepEqual(run('Disp "literal, text"\nClrHome\nDisp "Done"').lines, [
    "Done",
  ]);
});
test("program limits and syntax prevent invalid blocks, unbounded loops and arbitrary code", () => {
  for (const source of [
    "While 1\nEnd",
    "For(I,1,1000000)\nEnd",
    "For(I,1,5,0)\nEnd",
    "Disp sqrt(-1)",
    "Output(900,2,1)",
    "A=globalThis.process",
    'fetch("example")',
    'If 1\nThen\nDisp "Oops"',
  ]) {
    assert.throws(() => run(source), /Line/);
  }
  assert.throws(() => parseProgram("Disp 1\n".repeat(161)));
  assert.throws(() =>
    parseProgram("While 0\n".repeat(13) + "End\n".repeat(13)),
  );
  assert.throws(() => run("For(I,1,121)\nDisp I\nEnd"));
  assert.equal(programName(" demo1 "), "DEMO1");
  assert.throws(() => programName("0bad"));
  assert.throws(() => programName("../OTHER"));
});
test("app UI supports menu keys, finance CSV, named programs, prompts, deletion and cancellation", async (t) => {
  const dom = new JSDOM('<main id="app"></main>');
  const doc = dom.window.document,
    host = doc.querySelector("main");
  const prior = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    dom.window.close();
    if (prior) globalThis.document = prior;
    else delete globalThis.document;
  });
  let last, answer, current;
  const state = {},
    variables = {};
  function open(mode) {
    current?.dispose();
    current = mountApps(host, {
      state,
      mode,
      variables,
      ans: answer || 0,
      degrees: false,
      setAnswer: (n) => (answer = n),
      open,
      button(parent, s, fn, cls) {
        const b = doc.createElement("button");
        b.textContent = s;
        b.className = cls || "";
        b.onclick = fn;
        parent.append(b);
        return b;
      },
      download(name, blob) {
        last = { name, blob };
      },
    });
  }
  const click = (label) => {
    const button = [...host.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    assert.ok(button, label);
    button.click();
  };
  const edit = (box, s) => {
    box.value = s;
    box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  open("Apps");
  assert.equal(current.press("1"), true);
  current.press("ENTER");
  host.querySelector(".ca-value").click();
  near(answer, -365.06324941866);
  click("Amortization");
  click("Build schedule");
  click("Save schedule CSV");
  assert.equal((await last.blob.text()).split("\r\n").length, 37);
  click("Cash flows");
  click("NPV & IRR");
  assert.equal(host.querySelectorAll(".ca-value").length, 2);
  open("Systems");
  click("Solve");
  assert.equal(host.querySelectorAll(".ca-value").length, 2);
  open("Polynomial");
  click("Find roots");
  assert.equal(host.querySelectorAll(".ca-value").length, 2);
  open("Apps");
  current.press("4");
  click("Convert");
  host.querySelector(".ca-value").click();
  near(answer, 1.8288);
  open("Prgm");
  click("Run");
  edit(doc.activeElement, "5");
  current.press("Enter");
  assert.equal(variables.s, 15);
  click("New");
  edit(host.querySelector('[aria-label="Program name"]'), "ABC");
  edit(host.querySelector("textarea"), "7→X\nInput Y\nDisp X+Y");
  click("Run");
  click("Stop");
  assert.equal(variables.x, undefined);
  click("Run");
  edit(doc.activeElement, "4");
  click("Continue");
  assert.equal(answer, 11);
  click("Save TXT");
  assert.equal(last.name, "ABC.txt");
  assert.match(await last.blob.text(), /X\+Y/);
  click("Delete");
  click("Undo delete");
  open("Prgm");
  assert.equal(host.querySelector("select").value, "ABC");
  assert.equal(host.querySelector("textarea").value, "7→X\nInput Y\nDisp X+Y");
  edit(host.querySelector("textarea"), "Disp Ans+1");
  current.press("ENTER");
  current.press("ENTER");
  assert.equal(answer, 13);
  current.dispose();
  assert.equal(host.childElementCount, 0);
});
