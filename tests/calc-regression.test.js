import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  fit,
  regressions,
  rowsFor,
  transformList,
} from "../src/calc/data-stats.js";
import { mountData } from "../src/calc/data.js";
import { compile } from "../src/calc/math.js";

function close(value, expected, tolerance = 1e-8) {
  assert.ok(
    Number.isFinite(value) &&
      Math.abs(value - expected) < tolerance * Math.max(1, Math.abs(expected)),
    value + " expected " + expected,
  );
}
const range = (n) => Array.from({ length: n }, (_, i) => i);
const expand = (a, w) => a.flatMap((v, i) => Array(w[i]).fill(v));
// The first seven registry entries have independent polynomial/logarithmic
// fixtures in calc-data.test.js. These four require different input shapes.
// Median-median example from TI Solution 34855. Outer medians are (20,6.5)
// and (87.5,57.5), with a middle point of (50,31).
// https://education.ti.com/en/customer-support/knowledge-base/ti-83-84-plus-family/product-usage/34855
// Nonlinear reference values from an independent NumPy Gauss–Newton solve
// on the full Jacobian weighted by sqrt(frequency), not variable projection.
const fixtures = [
  {
    name: "LinReg(a+bx)",
    x: [1, 2, 3, 4, 5, 6],
    y: [3, 4, 7, 6, 9, 10],
    w: [1, 2, 1, 3, 1, 2],
    expected: [1.3256704980842928, 1.3984674329501916],
    r2: 0.9034347133218052,
  },
  {
    name: "Med-Med",
    x: [15, 25, 50, 50, 75, 80, 95],
    y: [4, 9, 20, 31, 55, 42, 73],
    expected: [34 / 45, -8],
    r2: 0.9106596828726021,
  },
  {
    name: "SinReg",
    x: [0, 0.5, 1.5, 2, 2.5, 3.5, 4, 5, 6, 7, 8, 9],
    y: [2, 4, 5, 3, 2, 0, -1, 2, 5, 2, -1, 2],
    w: [1, 2, 1, 1, 2, 1, 1, 1, 2, 1, 2, 1],
    expected: [
      2.857780482168364, 1.371476440021811, -0.1407039797856791,
      2.1417517491594844,
    ],
    r2: 0.9262505255324804,
  },
  {
    name: "Logistic",
    x: range(8),
    y: [5, 9, 15, 26, 35, 44, 47, 50],
    w: [1, 2, 1, 1, 3, 2, 1, 2],
    expected: [10.96748229923328, 0.7813511960809404, 52.471959518121004],
    r2: 0.998606799067671,
  },
];
test("All 11 registered models have numerical fixtures. New Y1 expressions agree with predictions in both modes", () => {
  assert.equal(regressions.length, 7 + fixtures.length);
  assert.deepEqual(
    regressions.slice(7),
    fixtures.map((f) => f.name),
  );
  for (const { name, x, y, w, expected, r2 } of fixtures) {
    const f = fit(rowsFor(x, y, w), name);
    expected.forEach((v, i) => close(f.values[i], v));
    close(f.r2, r2, 1e-11);
    for (const degrees of [true, false]) {
      const graph = compile(f.curve, { degrees });
      for (const v of [...x, -1.23, 8.9]) close(graph(v), f.predict(v), 1e-11);
    }
    if (w) {
      const expanded = fit(rowsFor(expand(x, w), expand(y, w)), name);
      f.values.forEach((v, i) => close(expanded.values[i], v, 1e-6));
    }
    const unweighted = fit(rowsFor(x, y), name);
    transformList("residual", x, name, y).forEach((res, i) =>
      close(res, y[i] - unweighted.predict(x[i])),
    );
  }
});
test("Median groups respect uneven sample sizes, weights across boundaries and outliers", () => {
  const x = [1, 2, 3, 4, 5],
    y = [3, 5, 7, 9, 11];
  const med = fit(rowsFor(x, y), "Med-Med");
  assert.deepEqual(med.points, [
    { x: 1.5, y: 4 },
    { x: 3, y: 7 },
    { x: 4.5, y: 10 },
  ]);
  const w = [1, 5, 3, 1, 3];
  const split = fit(rowsFor(x, y, w), "Med-Med");
  assert.deepEqual(
    split.points,
    fit(rowsFor(expand(x, w), expand(y, w)), "Med-Med").points,
  );
  const resistant = fit(
    rowsFor(range(9), [0, 1, 2, 3, 9999, 5, 6, 7, 8]),
    "Med-Med",
  );
  close(resistant.values[0], 1);
  close(resistant.values[1], 1 / 3);
  assert.throws(
    () => fit(rowsFor([1, 1, 1], [1, 2, 3]), "Med-Med"),
    /same median/,
  );
  assert.throws(() => fit(rowsFor([1, 2], [1, 2]), "Med-Med"));
});
test("Published Orange tree 1 growth benchmark and synthetic logistic decay", () => {
  // R datasets::Orange tree 1, transformed to Asym / (1+exp((xmid-x)/scal)).
  // https://raw.githubusercontent.com/vincentarelbundock/Rdatasets/master/csv/datasets/Orange.csv
  // https://asancpt.github.io/nlme/chapter-8.html
  const x = [118, 484, 664, 1004, 1231, 1372, 1582],
    y = [30, 58, 87, 115, 120, 142, 145];
  const f = fit(rowsFor(x, y), "Logistic"),
    [a, b, c] = f.values;
  assert.deepEqual(
    [c, Math.log(a) / b, 1 / b].map((v) => +v.toFixed(2)),
    [154.16, 627.19, 362.57],
  );
  close(c, 154.16304856005607);
  close(f.r2, 0.9842611276452962);
  const times = range(30),
    decreasing = times.map((x) => 42 / (1 + 0.01 * Math.exp(0.3 * x)));
  const decay = fit(rowsFor(times, decreasing), "Logistic");
  [0.01, -0.3, 42].forEach((v, i) => close(decay.values[i], v));
  for (const t of [-1e5, 1e5]) close(compile(decay.curve)(t), decay.predict(t));
});
test("Full-length repeated frequencies remain compact with deterministic sine and logistic predictions", () => {
  const x = range(999),
    w = x.map(() => 1e6);
  for (const [name, y] of [
    ["SinReg", x.map((v) => 3 * Math.sin(v * 0.11 - 0.4) + 2)],
    ["Logistic", x.map((v) => 10 / (1 + 35 * Math.exp(-0.009 * v)))],
  ]) {
    const rows = rowsFor(x, y, w),
      result = fit(rows, name);
    assert.equal(result.n, 999000000);
    close(result.r2, 1);
    for (const v of [0, 100, 394, 998]) close(result.predict(v), y[v], 1e-7);
    assert.deepEqual(fit(rows, name).values, result.values);
    if (name === "SinReg") close(result.period, (2 * Math.PI) / 0.11);
  }
});
test("Insufficient data, numerical singularities and unbounded fits fail clearly. Boundaries warn", () => {
  const x = range(20).map((v) => v / 19);
  assert.throws(
    () =>
      fit(
        rowsFor(
          x,
          x.map((i) => -1 - i),
        ),
        "Logistic",
      ),
    /nonnegative/,
  );
  assert.throws(
    () =>
      fit(
        rowsFor(
          x,
          x.map((i) => Math.exp(i)),
        ),
        "Logistic",
      ),
    /converge/,
  );
  assert.throws(
    () =>
      fit(
        rowsFor(
          x,
          x.map(() => 1),
        ),
        "Logistic",
      ),
    /varying/,
  );
  assert.throws(() => fit(rowsFor([1, 2, 3], [1, 2, 1]), "SinReg"), /four/);
  assert.throws(
    () =>
      fit(
        rowsFor(
          x,
          x.map(() => 2),
        ),
        "SinReg",
      ),
    /varying/,
  );
  const sine = fit(
    rowsFor(
      x,
      x.map((i) => Math.sin(0.7 * i)),
    ),
    "SinReg",
  );
  assert.match(sine.warning, /search limit/);
  assert.match(sine.warning, /cycle/);
});

test("Residual CSV exports predictions from the actual weighted model and original positive-count row numbers", async (t) => {
  const { window } = new JSDOM("<main></main>");
  const doc = window.document,
    prior = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    window.close();
    if (prior) globalThis.document = prior;
    else delete globalThis.document;
  });
  const { name, x, y, w } = fixtures[3];
  const weights = w.slice();
  weights[3] = 0;
  const view = { cx: 0, cy: 0, radius: 10, traceX: -2, plotFunction: "Y2" };
  const state = {
    lists: [x, y, weights, [], [], []],
    matrices: {},
    graphs: { Func: { view } },
  };
  let download, curve, next;
  const panel = mountData(doc.querySelector("main"), {
    mode: "Stat",
    state,
    download: (_, blob) => (download = blob),
    setCurve: (text, index) => (curve = [text, index]),
    open: (mode) => (next = mode),
    button(parent, label, fn, cls = "") {
      const b = doc.createElement("button");
      b.textContent = label;
      b.className = cls;
      b.onclick = fn;
      parent.append(b);
      return b;
    },
  });
  function select(label, v) {
    const field = doc.querySelector('[aria-label="' + label + '"]');
    field.value = v;
    field.onchange();
  }
  select("Calculation", name);
  select("Frequency", "L3");
  panel.press("Enter");
  const csv = [...doc.querySelectorAll("button")].find(
    (b) => b.textContent === "Residuals CSV",
  );
  csv.click();
  const rows = (await download.text())
    .trim()
    .split("\r\n")
    .slice(1)
    .map((line) => line.split(",").map(Number));
  assert.equal(rows.length, x.length - 1);
  assert.deepEqual(
    rows.map((r) => r[0]),
    [1, 2, 3, 5, 6, 7, 8],
  );
  const reg = fit(rowsFor(x, y, weights), name);
  rows.forEach(([n, v, target, count, fitted, residual]) => {
    close(fitted, reg.predict(v));
    close(residual, target - fitted);
    assert.equal(count, weights[n - 1]);
  });
  [...doc.querySelectorAll("button")]
    .find((b) => b.textContent === "Replace Y1 & graph")
    .click();
  assert.deepEqual(curve, [reg.curve, 0]);
  assert.equal(next, "Graph");
  assert.equal(view.plotFunction, "Y1");
  assert.equal(view.traceX, undefined);
  assert.equal(view.previousBounds.xmin, -10);
  assert.ok(
    view.bounds.xmin < Math.min(...x) && view.bounds.xmax > Math.max(...x),
  );
  assert.ok(
    view.bounds.ymin < Math.min(...y) && view.bounds.ymax > Math.max(...y),
  );
  panel.dispose();
});
