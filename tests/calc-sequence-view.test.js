import test from "node:test";
import assert from "node:assert/strict";
import { newGraphs, buildSeries } from "../src/calc/equations.js";
import { width, height, project } from "../src/calc/plot-geometry.js";
import {
  sequencePairs,
  sequenceBounds,
  pairPaths,
  pairCSV,
  transitionMap,
} from "../src/calc/sequence-view.js";

function fixture(rules, domain = [0, 6], variables = {}) {
  const state = {
    type: "Seq",
    graphs: newGraphs(),
    variables,
    ans: 0,
    degrees: false,
    complex: "Real",
  };
  state.graphs.Seq.domain = domain.map(String);
  for (const [index, [a, b = ""]] of rules.entries())
    Object.assign(state.graphs.Seq.entries[index], { a, b });
  return { state, series: buildSeries(state) };
}
function verifyFit(data) {
  const bounds = sequenceBounds(data);
  const p = project(bounds);
  for (const { x, y, status } of data.rows) {
    if (status) continue;
    assert.ok(p.x(x) >= 0 && p.x(x) <= width);
    assert.ok(p.y(y) >= 0 && p.y(y) <= height);
    if (data.lag) {
      assert.ok(p.x(y) >= 0 && p.x(y) <= width);
      assert.ok(p.y(x) >= 0 && p.y(x) <= height);
    }
  }
  return bounds;
}

test("lag pairs include the seed, use n+1 and stop one term before the end", () => {
  const {
    series: [x],
  } = fixture([["u(n−1)+1", "3"]], [-3, 0]);
  const data = sequencePairs(x);
  assert.deepEqual(
    data.rows.map((r) => [r.n, r.x, r.y]),
    [
      [-3, 3, 4],
      [-2, 4, 5],
      [-1, 5, 6],
    ],
  );
  assert.equal(data.x, "u(n)");
  assert.equal(data.y, "u(n+1)");
  assert.equal(
    pairCSV(data),
    "n,u(n),u(n+1),Status\r\n-3,3,4,\r\n-2,4,5,\r\n-1,5,6,\r\n",
  );
  const b = verifyFit(data);
  const stepX = (b.xmax - b.xmin) / width,
    stepY = (b.ymax - b.ymin) / height;
  assert.ok(Math.abs(stepX / stepY - 1) < 1e-13);
});

test("phase pairs use matching indices and allow v or w on either axis", () => {
  const {
    series: [u, v, w],
  } = fixture([["n"], ["n²"], ["1-n"]], [-1, 2]);
  const d = sequencePairs(w, v);
  assert.deepEqual(
    d.rows.map((r) => [r.n, r.x, r.y]),
    [
      [-1, 2, 1],
      [0, 1, 0],
      [1, 0, 1],
      [2, -1, 4],
    ],
  );
  assert.ok(pairCSV(d).startsWith("n,w(n),v(n),Status\r\n"));
  assert.equal(sequencePairs(u, w).rows.length, 4);
  verifyFit(d);
});

test("a circle stays circular, unlike units are scaled separately", () => {
  const {
    series: [x, y, z],
  } = fixture([["cos(nπ/16)"], ["sin(nπ/16)"], ["n*1000000"]], [0, 32]);
  const b = verifyFit(sequencePairs(x, y));
  const p = project(b);
  assert.ok(Math.abs(p.x(1) - p.x(0) - (p.y(0) - p.y(1))) < 1e-9);
  assert.equal(verifyFit(sequencePairs(x, z)).independent, true);
});

test("only a verified autonomous recurrence produces a continuous one-step rule", () => {
  const {
    state,
    series: [x],
  } = fixture([["a U(n-1)(1-u(n−1))", "0.2"]], [0, 5], { a: 3.2 });
  const map = transitionMap(x, state, sequencePairs(x).rows);
  assert.equal(map(0.5), 0.8);
  assert.equal(transitionMap(x, state, [{ x: 0.5, y: 0.7 }]), null);
  for (const rules of [
    [["u(n-1)+n", "0"]],
    [["u(n−1)+u(n−2)", "0,1"]],
    [["u(n−1)+v(n−1)", "1"], ["2n"]],
    [["1/(n-1)"]],
    [["u(n-1)+piecewise(0,n<100,1)", "1"]],
  ]) {
    const {
      state,
      series: [s],
    } = fixture(rules, [0, 6], { n: 0, v: 2 });
    assert.equal(transitionMap(s, state, sequencePairs(s).rows), null);
  }
});

test("phase paths break at holes and staircase segments return to the diagonal", () => {
  const {
    series: [x, y],
  } = fixture([["n"], ["1/(n-2)"]], [0, 4]);
  const data = sequencePairs(x, y);
  assert.equal(data.rows[2].status, "Undefined");
  assert.ok(pairCSV(data).includes("2,2,,Undefined"));
  const p = project(verifyFit(data));
  const joined = pairPaths(data.rows, p, false, true);
  assert.equal(joined.lines.match(/M/g).length, 2);
  assert.equal(joined.dots.match(/M/g).length, 4);
  assert.equal(pairPaths(data.rows, p, false, false).lines, "");
  const single = pairPaths(
    [{ x: 3, y: 5 }],
    { x: (n) => 10 * n, y: (n) => 100 - 10 * n },
    true,
    false,
  );
  assert.equal(single.lines, "M30,70V50H50");
  assert.doesNotMatch(joined.lines, /NaN|Infinity/);
});

test("bounded plots retain finite out-of-range values and report undefined CSV cells", () => {
  const {
    series: [s],
  } = fixture([["10^n"]], [10, 999]);
  const data = sequencePairs(s);
  assert.equal(data.rows[1].status, "Outside plot");
  assert.match(pairCSV(data), /11,100000000000,1000000000000,Outside plot/);
  assert.match(pairCSV(data), /998,,,Undefined/);
  assert.equal(sequenceBounds({ ...data, rows: data.rows.slice(1) }), null);
  verifyFit(data);
  assert.throws(() => sequencePairs({ ...s, range: [0, 1000] }));
  assert.throws(() => sequencePairs({ ...s, range: [0, 0] }));
  assert.throws(() => sequencePairs({ ...s, range: [0, 0.5] }));
});

test("constant, extreme, tiny and 1,000-term sequences produce finite SVG paths", () => {
  for (const expression of [
    "0",
    "1e-200",
    "1e11",
    "-1e11",
    "1e10+n/100000",
    "sin(n)+0.5",
  ]) {
    const {
      series: [s],
    } = fixture([[expression]], [0, 999]);
    const data = sequencePairs(s),
      p = project(verifyFit(data));
    const paths = pairPaths(data.rows, p, true, false);
    assert.equal(paths.dots.match(/M/g).length, 999);
    assert.equal(paths.lines.match(/V/g).length, 999);
    assert.doesNotMatch(paths.lines + paths.dots, /undefined|NaN|Infinity/);
  }
});
