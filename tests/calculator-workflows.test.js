import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./helpers.js";
import {
  newSession,
  exportMemory,
  readMemory,
  historyCSV,
} from "../src/calc/session.js";
import { evaluate, showValue, dms } from "../src/calc/formula.js";
import { buildSeries, setDegrees } from "../src/calc/equations.js";
import { rows, arrows } from "../src/calc/keypad.js";
import { templateText } from "../src/calc/templates.js";

test("50 physical keys stay in graphing calculator order, including a four-way pad", () => {
  const map = rows.map((row) => row.map((key) => key[0]));
  assert.deepEqual(map, [
    ["Y=", "Window", "Zoom", "Trace", "Graph"],
    ["2nd", "Mode", "DEL"],
    ["Alpha", "X,T,θ,n", "Stat"],
    ["Math", "Apps", "Prgm", "Vars", "Clear"],
    ["x⁻¹", "sin", "cos", "tan", "^"],
    ["x²", ",", "(", ")", "÷"],
    ["log", "7", "8", "9", "×"],
    ["ln", "4", "5", "6", "−"],
    ["STO→", "1", "2", "3", "+"],
    ["ON", "0", ".", "(−)", "Enter"],
  ]);
  assert.deepEqual(Object.keys(arrows).sort(), ["Down", "Left", "Right", "Up"]);
  assert.equal(new Set([...map.flat(), ...Object.keys(arrows)]).size, 50);
});
test("Memory export validates all fields before restoring and excludes programs, history and drafts", () => {
  const s = newSession();
  s.input = "private expression";
  s.appUI = { programs: [{ name: "private program" }] };
  s.history = [{ input: "private tape" }];
  evaluate("6→A", s);
  evaluate("sin(π/2)→B", s);
  evaluate("{1,2,3}→L2", s);
  s.matrices.C = [
    [4, 5],
    [-1, 3],
  ];
  s.variables.theta = 8;
  s.type = "Seq";
  s.style = "Fraction";
  s.complex = "a+bi";
  evaluate("√(−1)→J", s);
  const save = exportMemory(s);
  assert.doesNotMatch(save, /private/);
  const restored = readMemory(save);
  assert.equal(exportMemory(restored), save);
  assert.equal(evaluate("A+B+mean(L2)", restored), 9);
  assert.equal(evaluate("det([C])", restored), 17);
  assert.equal(evaluate("J²", restored), -1);
  assert.equal(evaluate("θ+2", restored), 10);
  const beforeInvalid = exportMemory(restored);
  for (const breakIt of [
    (state) => (state.variables.a = "6"),
    (state) => (state.variables.__invalid = 0),
    (state) => (state.lists[2] = Array(1000).fill(7)),
    (state) => (state.lists[5] = [null]),
    (state) => (state.matrices.A = [[2], []]),
    (state) => (state.graphs.Func.entries[2].a = "n".repeat(257)),
    (state) => (state.graphs.Param.domain = {}),
    (state) => (state.graphs.Polar.bounds = { xmin: -1 }),
    (state) => (state.type = "__proto__"),
    (state) => (state.complex = "imaginary"),
    (state) => (state.places = 48),
    (state) => (state.style = "constructor"),
    (state) => (state.ans = { re: 1, im: "invalid" }),
  ]) {
    const copy = JSON.parse(save);
    breakIt(copy);
    assert.throws(() => readMemory(JSON.stringify(copy)));
  }
  assert.throws(() => readMemory(" ".repeat(1000001)));
  assert.throws(() => readMemory("not JSON"));
  assert.equal(exportMemory(restored), beforeInvalid);
  assert.match(
    historyCSV([{ input: "=A1", text: "123", angle: "RAD" }]),
    /"'=A1"/,
  );
});
test("Variable links and table expressions share one bounded acyclic equation graph", () => {
  const s = newSession(),
    g = s.graphs.Func.entries;
  g[1].a = "Y1(x)+5";
  g[9].a = "Y2(x)−Y1(x)";
  assert.equal(evaluate("Y10(7)", s), 5);
  assert.equal(evaluate("Y1(3)", s), 5);
  assert.equal(evaluate("nDeriv(Y1(x),x,3)", s), 6);
  assert.ok(Math.abs(evaluate("fnInt(Y1(x),x,0,1)", s) + 11 / 3) < 1e-10);
  assert.equal(buildSeries(s)[1].fn(3), 10);
  g[0].on = false;
  assert.equal(buildSeries(s)[0].fn(3), 10);
  assert.throws(() => evaluate("Y8(0)", s), /Enter Y8/);
  g[0].a = "Y2(x)";
  assert.throws(() => evaluate("Y10(0)", s), /Circular/);
  assert.throws(() => buildSeries(s), /Circular/);
  g[0].a = "x";
  for (let i = 1; i < 9; i++) g[i].a = "Y" + i + "(x)+Y" + i + "(x)";
  assert.throws(() => evaluate("Y9(0)", s), /Simplify/);
});
test("Function, parametric, polar and sequence editors keep separate formulas and windows", () => {
  const s = newSession();
  s.type = "Param";
  let point = buildSeries(s)[0].param(Math.PI / 2);
  assert.ok(Math.abs(point.x) < 1e-10);
  assert.equal(point.y, 3);
  s.type = "Polar";
  setDegrees(s, true);
  const curve = buildSeries(s)[0];
  assert.deepEqual(curve.range, [0, 360, 3.75]);
  assert.equal(curve.radius(45), 4);
  assert.ok(Math.abs(curve.param(45).x - Math.sqrt(8)) < 1e-12);
  s.graphs.Polar.domain = ["1", "20", "1"];
  setDegrees(s, false);
  assert.deepEqual(buildSeries(s)[0].range, [1, 20, 1]);
  s.type = "Seq";
  const g = s.graphs.Seq;
  g.entries[0].a = "u(n−1)+u(n−2)";
  g.entries[0].b = "0,1";
  g.domain = ["0", "12"];
  const f = buildSeries(s)[0].fn;
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7, 8].map(f),
    [0, 1, 1, 2, 3, 5, 8, 13, 21],
  );
  assert.ok(Number.isNaN(f(0.5)));
  assert.ok(Number.isNaN(f(14)));
  g.entries[0].b = "2";
  assert.throws(() => buildSeries(s), /initial/);
  g.domain[1] = "1000000";
  assert.throws(() => buildSeries(s), /bounds/);
  s.type = "Func";
  assert.equal(buildSeries(s)[0].fn(4), 12);
});
test("Template arithmetic does not alter order of operations and handles negative mixed numbers", () => {
  const s = newSession();
  const calc = (key, ...args) => evaluate(templateText(key, args), s);
  assert.equal(calc("frac", "1+2", "1+3"), 0.75);
  assert.equal(calc("mixed", "−2", "1", "4"), -2.25);
  assert.throws(() => calc("mixed", "1", "2", "0"));
  assert.throws(() => calc("frac", "1", ""));
  assert.equal(calc("factorial", "2+3"), 120);
  assert.equal(calc("nCr", "8", "3"), 56);
  assert.equal(calc("sum", "x", "x", "1", "5"), 15);
  assert.equal(dms(-0.5), "−0° 30′ 0″");
  assert.equal(showValue(evaluate("3/4", s), { style: "Fraction" }), "3/4");
});
function UI(t) {
  const { open, q, all, w } = app(t);
  open("MunchCalc");
  const keys = (...names) => {
    for (const name of names) {
      const key = all(".ck").find((k) => k.dataset.key === name);
      assert.ok(key, name);
      key.click();
    }
  };
  const field = () => q(".calc-entry input");
  const mode = (name) => assert.equal(q(".calc").dataset.mode, name);
  const answer = (n) =>
    assert.equal(
      q(".calc-answer").textContent,
      String(n),
      q(".calc-message").textContent,
    );
  return { q, all, w, keys, mode, answer, field };
}
test("Vars and Recall accept the same letter keys as the expression line", (t) => {
  const { keys, mode, answer, field, all, q } = UI(t);
  keys("1", "7", "STO→", "Alpha", "Math", "Enter");
  keys("Clear", "2nd", "STO→", "Alpha", "Math");
  mode("Calculate");
  assert.equal(field().value, "17");
  keys("+", "Vars", "Alpha", "Math", "Enter");
  answer(34);
  keys("Clear", "2nd", "STO→", "Alpha", "Apps");
  mode("Recall");
  assert.match(q(".calc-message").textContent, /Store a value/);
  keys("Clear");
  for (const [name, symbol] of [
    ["Parametric", "t"],
    ["Polar", "θ"],
    ["Sequence", "n"],
    ["Function", "x"],
  ]) {
    keys("Y=");
    all(".calc-type button")
      .find((b) => b.textContent === name)
      .click();
    keys("ON", "Clear", "6", "STO→", "X,T,θ,n");
    assert.equal(field().value, "6→" + symbol);
    keys("Enter", "Clear", "2nd", "STO→", "X,T,θ,n");
    assert.equal(field().value, "6");
  }
});
test("A trig key, a variable, Alpha E and EE retain their separate meanings", (t) => {
  const { keys, field, answer, q } = UI(t);
  keys("2", "STO→", "Alpha", "Math", "Enter");
  keys("3", "STO→", "Alpha", "Apps", "Enter");
  keys(
    "Y=",
    "Clear",
    "Alpha",
    "Math",
    "X,T,θ,n",
    "x²",
    "+",
    "Alpha",
    "Apps",
    "X,T,θ,n",
  );
  assert.equal(q(".calc-curve input").value, "A×x²+B×x");
  keys("Graph");
  assert.ok(q(".calc-plot"));
  keys(
    "ON",
    "Clear",
    "Alpha",
    "Math",
    "sin",
    "2nd",
    "^",
    "÷",
    "2",
    ")",
    "Enter",
  );
  answer(2);
  keys("4", "STO→", "Alpha", "sin", "Enter", "2", "Alpha", "sin", "3");
  assert.equal(field().value, "2×E×3");
  keys("Enter");
  answer(24);
  keys("2", "2nd", ",", "3", "Enter");
  answer(2000);
  keys("2nd", "(", "1", ",", "2", "2nd", ")", "Enter", "×", "2", "Enter");
  answer("{2, 4}");
  keys("STO→", "2nd", "1", "Enter");
  answer("{2, 4}");
});
test("Each secondary and Alpha route opens its intended panel and keeps Quit available", (t) => {
  const { keys, mode, q } = UI(t);
  for (const [prefix, commands] of [
    [
      "2nd",
      {
        "Y=": "StatPlot",
        Window: "TblSet",
        Zoom: "Format",
        Trace: "Calc",
        Graph: "Table",
        "X,T,θ,n": "Link",
        Stat: "List",
        Math: "Test",
        Apps: "Angle",
        Prgm: "Draw",
        Vars: "Distr",
        "x⁻¹": "Matrix",
        "STO→": "Recall",
        "+": "Memory",
        0: "Catalog",
        ON: "Off",
      },
    ],
    [
      "Alpha",
      {
        "Y=": "Fractions",
        Window: "Functions",
        Zoom: "Matrix",
        Trace: "YVars",
        Graph: "Special",
        Enter: "Solver",
      },
    ],
  ]) {
    for (const [key, screen] of Object.entries(commands)) {
      keys(prefix, key);
      mode(screen);
      assert.ok(q(".calc-face:not([hidden])").childElementCount > 0, screen);
      assert.ok(!q(".calc-message.calc-error"), screen);
      keys("ON");
      mode("Calculate");
    }
  }
});
test("Full Alpha shortcuts and fraction templates can be completed using the pad alone", (t) => {
  const { keys, mode, answer, q, field } = UI(t);
  keys("Alpha", "Y=", "1");
  mode("Template");
  keys("3", "Enter", "8", "Enter");
  mode("Calculate");
  answer(0.375);
  keys("Alpha", "Window", "2");
  mode("Template");
  keys("X,T,θ,n", "x²", "Enter", "Enter", "3", "Enter");
  answer(6);
  keys("Alpha", "Trace", "1", "3", ")", "Enter");
  answer(5);
  keys("2nd", "Alpha", "Math", "Apps", "Prgm", "Alpha");
  assert.equal(field().value, "ABC");
  keys("Clear", "2", "STO→", "Alpha", "sin", "Enter");
  answer(2);
  keys("2nd", "÷", "Enter");
  assert.ok(Math.abs(+q(".calc-answer").textContent - Math.E) < 1e-10);
  keys("2nd", ".", "x²", "Enter");
  answer(-1);
  keys("(−)", "4", "Enter");
  answer(-4);
});
test("The editable source is authoritative with typeset history, grouped input and Classic mode", (t) => {
  const { q, all, keys, answer, field } = UI(t);
  keys("2nd", "x²", "9", "Enter");
  answer(3);
  assert.equal(field().value, "√(9)");
  assert.equal(q(".calc-history msqrt")?.textContent, "9");
  keys("Clear", "1", "÷", "2");
  assert.equal(q(".calc-preview mfrac")?.children.length, 2);
  keys("Enter", "Mode");
  all(".calc-menu button")
    .find((b) => b.textContent === "Classic")
    .click();
  keys("Enter");
  assert.equal(q(".calc-written math"), null);
  assert.equal(q(".calc-written").textContent, "√(9)");
  field().value = "<img src=x onerror=alert(1)>/2";
  field().oninput();
  keys("Enter");
  assert.equal(q(".calc-home img"), null);
  assert.ok(q(".calc-message.calc-error"));
});
test("Memory import cannot run commands, redirect a page or silently replace a session with a malformed file", async (t) => {
  const { q, all, keys, answer, field, w } = UI(t);
  keys("4", "2", "STO→", "Alpha", "Math", "Enter");
  answer(42);
  keys("2nd", "+");
  const box = q(".calc-menu input[type=file]");
  const load = async (doc) => {
    const f = new File([doc], "input.json");
    Object.defineProperty(box, "files", { value: [f], configurable: true });
    await box.onchange();
  };
  await load("{");
  assert.equal(q(".cm-review button"), null);
  const incoming = newSession();
  incoming.variables.a = 10;
  incoming.graphs.Func.entries[0].a =
    "<script>window.name='unexpected'</script>";
  await load(exportMemory(incoming));
  assert.equal(q(".calc-menu script"), null);
  all(".cm-review button")
    .find((b) => b.textContent === "Load this memory")
    .click();
  keys("Alpha", "Math", "Enter");
  answer(10);
  keys("Y=");
  assert.ok(q(".calc-plots input").value.includes("script"));
  keys("Graph");
  assert.ok(q(".calc-message.calc-error"));
  assert.equal(w.name, "");
});
