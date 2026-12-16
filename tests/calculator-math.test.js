import assert from "node:assert/strict";
import test from "node:test";
import { compile } from "../src/calc/math.js";
import { evaluate } from "../src/calc/formula.js";
import { buildSeries } from "../src/calc/equations.js";
import { newSession } from "../src/calc/session.js";
import { display, formatNumber, fraction } from "../src/calc/numbers.js";

const calc = (expr, opts = {}) =>
  evaluate(expr, Object.assign(newSession(), opts));
const complex = { complex: "a+bi" };
test("Y function tokens are callable only when bound and symbolic constants stay independent of variables", () => {
  const opts = {
    functions: { y1: [1, (x) => x + 1], y10: [1, (x) => x * x] },
    variables: { y: 4, i: 5, e: 6 },
    complex: true,
  };
  assert.equal(compile("Y1(3)+2Y10 (x)", opts)(2), 12);
  assert.equal(compile("2x² + 3Y + Y10(Y1(2))", opts)(2), 29);
  assert.equal(compile("2ℯ + E", opts)(), 2 * Math.E + 6);
  assert.deepEqual(compile("2ⅈ + I", opts)(), { re: 5, im: 2 });
  assert.equal(compile("ⅈ²", opts)(), -1);
  assert.equal(compile("1e2", opts)(), 100);
  assert.throws(() => compile("ⅈ", { variables: { i: 2 } }), /imaginary/);
  for (const expr of ["Y11(2)", "Y0(1)", "Y2(1)", "Y1()", "Y10(1,2)"])
    assert.throws(() => compile(expr, opts), expr);
});
const near = (actual, expected) =>
  assert.ok(
    Math.abs((actual - expected) / expected) < 1e-12,
    String(actual) + " ≠ " + expected,
  );

test("Superscript keys bind to the preceding expression before the next postfix or power", () => {
  for (const [expr, n] of [
    ["2²%", 0.04],
    ["3²!", 362880],
    ["2³²", 64],
    ["2²^3", 64],
    ["2^3²", 512],
    ["2⁻¹%", 0.005],
    ["(-2)³", -8],
    ["-3²", -9],
    ["3!²", 36],
    ["2^3^2", 512],
    ["2^3!", 64],
    ["³√(8)", 2],
    ["sin⁻¹(1)", Math.PI / 2],
  ])
    assert.equal(calc(expr), n, expr);
  assert.deepEqual(calc("(1+i)⁻¹", complex), { re: 0.5, im: -0.5 });
});

test("Chained comparisons use both neighboring values and evaluate middle terms once", () => {
  assert.equal(calc("1<5<3"), 0);
  assert.equal(calc("2<1<3"), 0);
  assert.equal(calc("0=0=0"), 1);
  assert.equal(calc("(1<5)<3"), 1);
  let calls = 0;
  const f = compile("1≤tick()<3", {
    comparison: true,
    functions: {
      tick: [
        0,
        () => {
          calls++;
          return 2;
        },
      ],
    },
  });
  assert.equal(f(), 1);
  assert.equal(calls, 1);
  const session = newSession();
  session.graphs.Func.entries[0].a = "1<x≤3";
  const [g] = buildSeries(session);
  assert.deepEqual(
    [-1, 1, 2, 3, 4].map((x) => g.fn(x)),
    [0, 0, 1, 1, 0],
  );
});

test("Sequences and sums evaluate predicates while solve finds equation roots", () => {
  assert.deepEqual(calc("seq(x=3,x,1,5)"), [0, 0, 1, 0, 0]);
  assert.deepEqual(calc("seq(x>=3,x,1,5)"), [0, 0, 1, 1, 1]);
  assert.equal(calc("sum(0<x<=3,x,-5,5)"), 3);
  assert.equal(calc("solve(x²=9,x,1,5)"), 3);
  near(calc("solve(x²-2,x,1,2)"), Math.SQRT2);
});

test("Exact trig angles produce exact zeros and reciprocals reject poles", () => {
  for (const x of ["sin(π)", "cos(π/2)", "tan(-2π)", "sin(180°)", "rx(5,π/2)"])
    assert.equal(calc(x), 0, x);
  for (const x of ["tan(3π/2)", "1/cos(π/2)", "1/sin(π)"])
    assert.throws(() => calc(x), /Undefined/);
  const degrees = { degrees: true };
  for (const x of ["1/sin(180)", "1/cos(90)", "tan(-270)"])
    assert.throws(() => calc(x, degrees), /Undefined/);
  assert.equal(calc("sin(30)=cos(60)=0.5", degrees), 1);
  assert.equal(calc("sin(45)=cos(45)", degrees), 1);
  assert.equal(calc("tan(π/4)"), 1);
  near(calc("sin(1e-16)"), 1e-16);
  near(calc("imag(1e16*exp(i*1e-16))", complex), 1);
  assert.equal(calc("exp(i*π)+1", complex), 0);
});

test("Undefined logarithms and invalid bases cannot turn into a valid zero", () => {
  for (const expr of [
    "1/ln(0)",
    "1/log(0)",
    "logBase(8,0)",
    "logBase(8,1)",
    "logBase(0,10)",
    "1/exp(800)",
  ])
    assert.throws(() => calc(expr), /Undefined/, expr);
  assert.equal(calc("logBase(8,2)"), 3);
  near(calc("imag(ln(-1))", complex), Math.PI);
});

test("Real-only functions refuse complex objects without coercion", () => {
  const a = {
    re: 2,
    im: 1,
    [Symbol.toPrimitive]() {
      throw Error("Unexpected coercion.");
    },
  };
  const options = { variable: false, variables: { a }, complex: true };
  for (const expr of [
    "floor(A)",
    "min(1,A)",
    "root(A,4)",
    "asin(A)",
    "round(A,1)",
    "A!",
    "gcd(A,2)",
    "mod(A,3)",
    "polar(A,1)",
  ])
    assert.ok(Number.isNaN(compile(expr, options)()), expr);
  assert.throws(() => calc("normalcdf(i,1)", complex), /Undefined/);
  assert.deepEqual(compile("sum(A,2)", options)(), { re: 4, im: 1 });
  assert.equal(calc("mean(1+i,3-i)", complex), 2);
});

test("Scaled complex quotients and logarithms avoid intermediate overflow", () => {
  assert.deepEqual(calc("1e308/(1e308+1e308i)", complex), {
    re: 0.5,
    im: -0.5,
  });
  assert.equal(calc("(1e308+1e308i)/(1e308+1e308i)", complex), 1);
  near(
    calc("real(ln(1.4e308+1.4e308i))", complex),
    Math.log(1.4e308) + Math.LN2 / 2,
  );
});

test("Long sums preserve cancellation, binomial coefficients cancel before multiplying", () => {
  assert.equal(calc("1e16+1-1e16"), 1);
  assert.equal(calc("1e200+1e120+1e10+1-1e10-1e120-1e200"), 1);
  assert.equal(calc("sum(1e16,1,-1e16)"), 1);
  assert.equal(calc("sum(1e308,1e308,-1e308)"), 1e308);
  assert.equal(calc("mean(1e308,1e308)"), 1e308);
  assert.equal(calc("nCr(56,28)"), 7648690600760440);
  near(calc("nCr(1024,512)"), 4.481254552098971e306);
  assert.throws(() => calc("nCr(20000,2000)"), /Undefined/);
});

test("Rounding follows decimal ties and mantissa rollovers normalize exponents", () => {
  for (const [expr, value] of [
    ["round(1.005,2)", 1.01],
    ["round(-1.005,2)", -1.01],
    ["round(1.275,2)", 1.28],
    ["round(125,-1)", 130],
  ])
    assert.equal(calc(expr), value);
  assert.equal(display(9.999, { style: "Sci", places: 2 }), "1.00E1");
  assert.equal(display(-999.995, { style: "Eng", places: 2 }), "-1.00E3");
  assert.equal(display(0.00099999, { style: "Sci", places: 2 }), "1.00E-3");
  assert.equal(display(0.00099999, { style: "Eng", places: 1 }), "1.0E-3");
  assert.equal(display(Number.MIN_VALUE, { style: "Sci" }), "5E-324");
  assert.equal(display(1.005, { places: 2 }), "1.01");
  assert.equal(fraction(1e12 + 0.5), "2000000000001/2");
  assert.equal(
    formatNumber(Number.MAX_SAFE_INTEGER),
    String(Number.MAX_SAFE_INTEGER),
  );
  assert.equal(
    formatNumber(Number.MAX_VALUE),
    Number.MAX_VALUE.toPrecision(12),
  );
});
