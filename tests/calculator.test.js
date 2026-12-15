import assert from "node:assert/strict";
import test from "node:test";
import { compile, plotPath } from "../src/calc/math.js";
test("Calculator precedence, implicit multiplication, factorials and memory", () => {
  for (const [s, result] of [
    ["-2^2", -4],
    ["2^3^2", 512],
    ["2^-2", 0.25],
    ["2(3+4)", 14],
    ["3!+20%", 6.2],
    ["2x²+ans", 23],
    ["2π", 2 * Math.PI],
    ["1.2e-3", 0.0012],
    ["√(4)+log(100)", 4],
    ["2x(x+1)", 24],
    ["(5-8)÷(-3)", 1],
  ]) {
    assert.equal(compile(s, { ans: 5 })(3), result, s);
  }
});
test("Trig units and undefined results are consistent", () => {
  assert.ok(
    Math.abs(compile("asin(sin(30))", { degrees: true })() - 30) < 1e-12,
  );
  assert.equal(compile("sin(pi/2)")(), 1);
  assert.ok(Number.isNaN(compile("tan(90)", { degrees: true })()));
  for (const s of ["1/0", "sqrt(-1)", "log(0)", "171!", "(-1)!", "1/(1/0)"])
    assert.ok(Number.isNaN(compile(s)()));
});
test("Invalid syntax cannot run JavaScript or make graph sampling unbounded", () => {
  for (const s of [
    "",
    "a()",
    "1..2",
    "(2+3",
    "3+",
    "foo.bar()",
    "x=3",
    "1".repeat(257),
  ])
    assert.throws(() => compile(s));
  assert.throws(() => compile("2x", { variable: false }));
  const window = { cx: 0, cy: 0, radius: 10 };
  const path = plotPath(compile("1/x"), window);
  assert.equal(path.match(/M/g).length, 2);
  assert.ok(!/NaN|Infinity/.test(path));
  assert.match(plotPath(compile("x"), window), /L360,210\.00/);
});

test("The calculator keypad, graph samples and table use the same parser", async (t) => {
  const { app } = await import("./helpers.js");
  const { open, q, all } = app(t);
  open("MunchCalc");
  const click = (label) =>
    all(".calc button")
      .find((b) => b.textContent === label)
      .click();
  for (const key of ["RAD", "sin", "3", "0", ")", "Enter"]) click(key);
  assert.equal(q(".calc-answer").textContent, "0.5");
  click("Y=");
  const input = q(".calc-plots input");
  input.value = "3x-2";
  input.oninput();
  click("Graph");
  assert.ok(q(".calc-chart path").getAttribute("d").includes("L360,282.00"));
  click("Table");
  assert.equal(q(".calc-table td").textContent, "-14");
});
