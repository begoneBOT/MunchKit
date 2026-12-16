import test from "node:test";
import assert from "node:assert/strict";
import {
  constants,
  measurement,
  significantResult,
  vector,
  combineVectors,
} from "../src/calc/science.js";

const result = (...args) => significantResult(...args).text;
const near = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-12, actual + " ≠ " + expected);

test("written decimal precision is retained, including trailing zeros", () => {
  for (const [source, figures, place] of [
    ["1200", 2, 2],
    ["1200.", 4, 0],
    ["0012.00", 4, -2],
    ["−1.20e+3", 3, 1],
    ["+.00200", 3, -5],
    ["0.00", 2, -2],
    ["0", 1, 0],
    ["2.003E−7", 4, -10],
    ["0.000e2", 3, -1],
  ]) {
    const m = measurement(source);
    assert.deepEqual([m.figures, m.place], [figures, place], source);
  }
});

test("addition and subtraction choose the coarsest place, even above units", () => {
  assert.equal(result("1.20e3", "+", "25.2"), "1.23e3");
  assert.equal(result("1200", "+", "25.2"), "1.2e3");
  assert.equal(result("9.9", "+", "0.1"), "10.0");
  assert.equal(result("2.005", "-", "2.005"), "0.000");
  assert.equal(
    result("9999999999999999999.00001", "-", "9999999999999999999.00000"),
    "0.00001",
  );
  assert.equal(result("1200", "-", "1198"), "0e2");
  assert.equal(result("-3.1", "+", "3.26"), "0.2");
  assert.equal(result("0.0001", "+", "1.1"), "1.1");
});

test("multiplication and division use fewest significant figures with exact ratios", () => {
  assert.equal(result("3.40", "*", "2.1"), "7.1");
  assert.equal(result("3.40", "*", "2.00"), "6.80");
  assert.equal(result("19.98", "/", "2.0"), "1.0e1");
  assert.equal(result("1.0000", "/", "-3.0000"), "-0.33333");
  assert.equal(result("0.00120", "/", "1.00"), "0.00120");
  assert.equal(result("0.00", "*", "1.20"), "0.00");
  assert.equal(result("1.23e-99", "/", "1.00e99"), "1.23e-198");
  assert.equal(result("1.23e99", "*", "1.00e99"), "1.23e198");
});

test("rounding can use ties to even or away from zero and propagates carries", () => {
  assert.equal(result("1.005", "places", 2), "1.00");
  assert.equal(result("-1.005", "places", 2, "away"), "-1.01");
  assert.equal(result("2.675", "places", 2), "2.68");
  assert.equal(result("2.50", "/", "2.0"), "1.2");
  assert.equal(result("2.50", "/", "-2.0", "away"), "-1.3");
  assert.equal(result("9.99", "sig", 2), "1.0e1");
  assert.equal(result("993.1", "sig", 2), "9.9e2");
  assert.equal(result("0.09999", "sig", 2), "0.10");
  assert.equal(result("0.09999", "places", 0), "0");
  assert.equal(result("0.000", "places", 2), "0.00");
  assert.equal(
    result("1.23456789012345678901234", "sig", 22),
    "1.234567890123456789012e0",
  );
  assert.equal(significantResult("0.05", "places", 1).tie, true);
  assert.equal(significantResult("0.0500000000000001", "places", 1).tie, false);
});

test("bounded decimal operations refuse expressions, invalid input and zero divisors", () => {
  for (const value of [
    ".",
    "1+1",
    "1..0",
    "1e100",
    "-1e-100",
    "1e",
    "Infinity",
    "1".repeat(25),
    "0".repeat(500),
  ])
    assert.throws(() => measurement(value));
  assert.throws(() => significantResult("3", "/", "-0.0"), /zero/);
  for (const n of [0, -1, 25, 1.3, "0x09"])
    assert.throws(() => significantResult("1", "sig", n));
  assert.throws(() => significantResult("1", "%", "1"));
});

test("two vectors, components and polar, addition, difference and both angle units", () => {
  const a = vector(3, 4);
  const b = vector(5, -90, true, true);
  assert.deepEqual(b, { x: 0, y: -5 });
  assert.deepEqual(b, vector(5, (3 * Math.PI) / 2, true));
  const sum = combineVectors(a, b, false, true);
  assert.equal(sum.dot, -20);
  assert.equal(sum.cross, -15);
  near(sum.angle, 143.13010235415598);
  near(sum.rows[0].angle, 53.13010235415598);
  assert.equal(sum.rows[2].x, 3);
  assert.equal(sum.rows[2].y, -1);
  near(sum.rows[2].magnitude, Math.sqrt(10));
  const diff = combineVectors(a, b, true);
  near(diff.rows[2].angle, Math.atan2(9, 3));
  near(diff.rows[2].magnitude, Math.sqrt(90));
  near(diff.angle, (sum.angle * Math.PI) / 180);
});

test("zero direction is undefined, opposite and perpendicular vectors are handled", () => {
  const a = vector(15, 29, true, true);
  const { rows, angle } = combineVectors(
    a,
    vector(15, 209, true, true),
    false,
    true,
  );
  assert.equal(angle, 180);
  assert.equal(rows[2].magnitude, 0);
  assert.equal(rows[2].angle, null);
  assert.equal(combineVectors(a, vector(0, 0)).angle, null);
  assert.equal(combineVectors(vector(1, 0), vector(0, 1)).angle, Math.PI / 2);
  assert.equal(
    combineVectors(vector(1e-120, 0), vector(0, 1e-120)).angle,
    Math.PI / 2,
  );
  assert.equal(combineVectors(a, a, true).rows[2].angle, null);
  for (const args of [
    [NaN, 1],
    [1, Infinity],
    [1.01e9, 1],
    [1e-123, 0],
    [-2, 4, true],
  ])
    assert.throws(() => vector(...args));
});

test("SI constants use distinct labels and preserve measured uncertainties", () => {
  const data = Object.fromEntries(
    constants.map(([symbol, ...row]) => [symbol, row]),
  );
  assert.equal(Object.keys(data).length, constants.length);
  assert.deepEqual(data.G.slice(1), ["6.67430e-11", "m³ kg⁻¹ s⁻²", "1.5e-15"]);
  assert.deepEqual(data.h.slice(1), ["6.62607015e-34", "J s"]);
  assert.equal(+data.c[1], 299792458);
  assert.equal(data.R[1], "8.31446261815324");
  assert.equal(data.F[1], "96485.3321233100184");
  for (const [, name, value, unit, u] of constants) {
    assert.ok(
      name && unit && Number(value) > 0 && Number.isFinite(Number(value)),
    );
    if (u) assert.ok(Number(u) > 0 && Number(u) < Number(value));
  }
});
