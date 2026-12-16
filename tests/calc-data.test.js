import test from "node:test";
import assert from "node:assert/strict";
import {
  numeric,
  readList,
  parseTable,
  rowsFor,
  summary,
  paired,
  fit,
  regressions,
} from "../src/calc/data-stats.js";
import {
  matrixOperation as mat,
  parseMatrix,
  identity,
} from "../src/calc/data-matrix.js";
import { histogram, boxStats } from "../src/calc/data-plot.js";
import { distribution as dist, inference } from "../src/calc/data-prob.js";
import { compile } from "../src/calc/math.js";

function near(value, expected, tolerance = 1e-10) {
  assert.ok(
    Number.isFinite(value) &&
      Math.abs(value - expected) <= tolerance * Math.max(Math.abs(expected), 1),
    String(value) + " expected " + expected,
  );
}
function sameGrid(values, expected) {
  assert.equal(values.length, expected.length);
  values.forEach((row, i) => {
    assert.equal(row.length, expected[i].length);
    row.forEach((v, j) => near(v, expected[i][j]));
  });
}
const x = [1, 2, 3, 4, 5, 6],
  y = [3, 4, 7, 6, 9, 10],
  f = [1, 2, 1, 3, 1, 2],
  rows = rowsFor(x, y, f);
test("Input validation keeps unequal lists, gaps, scientific notation and clipboard columns distinct", () => {
  assert.equal(numeric("−1.53E+3"), -1530);
  assert.deepEqual(readList([".2", "+3.", "1e-6", "", ""]), [0.2, 3, 1e-6]);
  for (const v of [
    "",
    "2+1",
    "1e-400",
    "Infinity",
    "0xff",
    "NaN",
    "3 2",
    "=SUM()",
  ])
    assert.throws(() => numeric(v));
  assert.throws(() => readList(["", 2], "L1"), /L1 row 1/);
  assert.throws(() => readList(Array(1000).fill(1)), /999/);
  assert.deepEqual(parseTable("L1,L2,L3\r\n2,3,\r\n4,5,6\r\n"), [
    ["2", "3", ""],
    ["4", "5", "6"],
  ]);
  assert.deepEqual(parseTable("\t2\t\n3\t4\t5"), [
    ["", "2", ""],
    ["3", "4", "5"],
  ]);
  assert.deepEqual(parseTable("{1,2,3}"), [["1", "2", "3"]]);
  assert.throws(() => parseTable("1[2,3]"));
  assert.throws(() => rowsFor([1], [2, 3]));
  assert.throws(() => rowsFor([1], null, [2, 3]));
  for (const w of [0, 1.2, -1, 1e9 + 1])
    assert.throws(() => rowsFor([1], null, [w]));
});
test("Weighted summaries match expanded NumPy samples without expanding frequencies", () => {
  const p = paired(rows);
  assert.equal(p.x.n, 10);
  assert.equal(p.xy, 277);
  near(p.x.mean, 3.7);
  near(p.x.sample, 1.7029386365926402);
  near(p.x.population, 1.6155494421403513);
  near(p.covariance, 4.055555555555555);
  near(p.r ** 2, 0.9034347133218052);
  assert.deepEqual(
    [p.x.min, p.x.q1, p.x.median, p.x.q3, p.x.max],
    [1, 2, 4, 5, 6],
  );
  const large = summary(rowsFor([0, 2, 7], null, [1, 999999999, 0]));
  assert.equal(large.median, 2);
  assert.equal(large.n, 1e9);
  assert.equal(large.max, 2);
  const single = summary(rowsFor([9]));
  assert.equal(single.sample, null);
  assert.equal(single.population, 0);
  const odd = summary(rowsFor([7, 2, 4, 3, 8]));
  assert.deepEqual([odd.q1, odd.median, odd.q3], [2.5, 4, 7.5]);
  assert.equal(paired(rowsFor([1, 1], [2, 3])).r, null);
});
// NumPy polyfit on np.repeat(x, f) and np.repeat(y, f), with natural logs
// of x, y or both for logarithmic, exponential and power models.
const fits = [
  [[1.3984674329501916, 1.3256704980842928], 0.9034347133218052],
  [
    [0.09817351598173513, 0.6841704718417042, 2.3683409436834113],
    0.9137403860400588,
  ],
  [
    [
      0.053502694380291836, -0.48229407236334687, 2.5196304849884164,
      0.7959969207082681,
    ],
    0.918548645316002,
  ],
  [
    [
      -0.02143778207608083, 0.34719535783366706, -1.8470341715023084,
      5.000967117988492, -0.6421663442940532,
    ],
    0.9194810085414492,
  ],
  [[1.8315052046457734, 3.9440692273076086], 0.8076643858048923],
  [[2.5759012936352765, 1.2593754589951645], 0.9139952600362796],
  [[2.6989932584379717, 0.681436905941768], 0.8969463178911355],
];
test("Polynomial and transformed regressions produce checked coefficients and executable Y1 expressions", () => {
  regressions.slice(0, fits.length).forEach((name, i) => {
    const result = fit(rows, name);
    sameGrid([result.values], [fits[i][0]]);
    near(result.r2, fits[i][1]);
    const graph = compile(result.curve);
    for (const v of x) near(graph(v), result.predict(v));
  });
});
test("Regression handles offsets, repeated x, undefined correlation and invalid log domains", () => {
  const shifted = x.map((v) => 1e15 + v);
  for (const model of regressions.slice(0, 4)) {
    const ref = fit(rows, model),
      offset = fit(rowsFor(shifted, y, f), model);
    const graph = compile(offset.curve);
    for (const v of x) {
      near(offset.predict(1e15 + v), ref.predict(v));
      near(graph(1e15 + v), ref.predict(v));
    }
  }
  assert.throws(
    () => fit(rowsFor([1, 1, 2], [1, 4, 5]), "QuadReg"),
    /distinct/,
  );
  assert.throws(() => fit(rowsFor([0, 1], [2, 3]), "LnReg"), /positive x/);
  assert.throws(() => fit(rowsFor([1, 2], [0, 3]), "ExpReg"), /positive y/);
  assert.equal(fit(rowsFor([1, 2], [3, 3]), regressions[0]).r2, null);
});
test("Frequency histogram includes its maximum and modified box excludes Tukey outliers", () => {
  assert.deepEqual(
    histogram(rows, 5).map((bin) => bin.w),
    [1, 2, 1, 3, 3],
  );
  assert.equal(
    histogram(rowsFor([4, 4]), 7).reduce((sum, r) => sum + r.w, 0),
    2,
  );
  assert.throws(() => histogram(rows, 100));
  const s = boxStats(rowsFor([1, 2, 3, 4, 5, 6, 100]), true);
  assert.equal(s.left, 1);
  assert.equal(s.right, 6);
  assert.deepEqual(
    s.outside.map((r) => r.x),
    [100],
  );
});
test("Matrix arithmetic, inverse and solve match independently checked exact fractions", () => {
  const A = parseMatrix("[[3,2,-1][2,-2,4][-1,0.5,-1]]"),
    B = parseMatrix("1\n-2\n0");
  near(mat("det", A), -3);
  const inv = mat("inverse", A);
  sameGrid(inv, [
    [0, -0.5, -2],
    [2 / 3, 4 / 3, 14 / 3],
    [1 / 3, 7 / 6, 10 / 3],
  ]);
  sameGrid(mat("multiply", A, inv), identity(3));
  sameGrid(mat("solve", A, B), [[1], [-2], [-2]]);
  sameGrid(mat("rref", mat("augment", A, B)), [
    [1, 0, 0, 1],
    [0, 1, 0, -2],
    [0, 0, 1, -2],
  ]);
  sameGrid(
    mat("ref", [
      [0, 1],
      [2, 3],
    ]),
    [
      [1, 1.5],
      [0, 1],
    ],
  );
  sameGrid(mat("transpose", B), [[1, -2, 0]]);
  sameGrid(mat("add", A, A), mat("scale", A, null, "2"));
  sameGrid(mat("subtract", A, A), mat("scale", A, null, "0"));
  sameGrid(mat("power", A, null, 0), identity(3));
  sameGrid(mat("power", A, null, -2), mat("multiply", inv, inv));
  sameGrid(
    mat(
      "power",
      [
        [1, 1],
        [1, 0],
      ],
      null,
      10,
    ),
    [
      [89, 55],
      [55, 34],
    ],
  );
});
test("Matrix pivoting and bounds avoid misleading answers", () => {
  const singular = [
    [2, 4],
    [3, 6],
  ];
  assert.equal(mat("det", singular), 0);
  sameGrid(mat("rref", singular), [
    [1, 2],
    [0, 0],
  ]);
  sameGrid(
    mat("inverse", [
      [1e-23, 0],
      [0, 1e23],
    ]),
    [
      [1e23, 0],
      [0, 1e-23],
    ],
  );
  assert.throws(() => mat("inverse", singular), /singular/);
  assert.throws(
    () =>
      mat("inverse", [
        [1, 1],
        [1, 1 + Number.EPSILON],
      ]),
    /singular/,
  );
  assert.throws(() => mat("multiply", [[1, 2]], [[1]]));
  assert.throws(() => mat("inverse", [[1, 2]]));
  assert.throws(() => mat("add", [[1]], [[1], [2]]));
  assert.throws(() => mat("augment", identity(20), identity(20)));
  assert.throws(() => mat("power", [[1]], null, 101));
  assert.throws(() => parseMatrix("1,2\n3"));
  assert.throws(() => parseMatrix("1,=2*3"));
});
function relative(value, expected) {
  near(value / expected, 1, 2e-9);
}
test("Normal PDF, inverse and tiny tails match Python math.erfc and NormalDist", () => {
  near(dist("normalpdf", [0, 0, 1]), 1 / Math.sqrt(2 * Math.PI));
  near(dist("normalcdf", [-1, 1, 0, 1]), 0.6826894921370859);
  near(dist("invNorm", [0.975, 10, 2]), 10 + 2 * 1.959963984540054);
  near(dist("invNorm", [0.5, 2, 4]), 2);
  relative(dist("normalcdf", [8, 9, 0, 1]), 6.219831985865867e-16);
  relative(dist("normalcdf", [-10, -9, 0, 1]), 1.1285122074236008e-19);
  near(dist("normalcdf", [-1e99, 1e99, 0, 1]), 1);
});
// Reference Student / F values from independent composite Simpson integration
// of the densities using Python math.gamma. The χ² values use even-df sums.
test("Continuous distributions and inverse t retain the small tail", () => {
  near(dist("tpdf", [1, 10]), 0.23036198922913853);
  near(dist("invT", [0.975, 10]), 2.2281388519866607);
  near(dist("tcdf", [-1, 1, 1]), 0.5);
  near(dist("tcdf", [-1e99, 2.2281388519866607, 10]), 0.975);
  const critical = dist("invT", [1e-26, 1000]);
  relative(dist("tcdf", [-1e99, critical, 1000]), 1e-26);
  near(dist("χ²cdf", [0, 6, 2]), 1 - Math.exp(-3));
  near(dist("χ²pdf", [0, 2]), 0.5);
  near(dist("χ²pdf", [8, 10]), (4 ** 4 / 48) * Math.exp(-4));
  near(dist("Fcdf", [0, 3.3258345304130112, 5, 10]), 0.95);
  near(dist("Fcdf", [0, 1, 20, 20]), 0.5);
});
test("Binomial probabilities match exact combination sums including rare outcomes", () => {
  near(dist("binompdf", [10, 0.5, 5]), 252 / 1024);
  near(dist("binomcdf", [10, 0.5, 5]), 638 / 1024);
  relative(dist("binomcdf", [50, 0.7, 6]), 1.9513412472465738e-17);
  relative(dist("binomcdf", [500, 0.2, 5]), 9.106953146591883e-41);
  relative(dist("binomcdf", [1000, 0.43, 346]), 3.5569654346284124e-8);
  assert.equal(dist("binomcdf", [4, 1, 3]), 0);
  assert.equal(dist("binompdf", [4, 1, 4]), 1);
  assert.equal(dist("binompdf", [0, 0.4, 0]), 1);
  assert.equal(dist("binomcdf", [4, 0.75, 5]), 1);
});
test("Poisson and geometric functions follow discrete supports", () => {
  near(dist("poissonpdf", [4, 3]), (4 ** 3 / 6) * Math.exp(-4));
  near(dist("poissoncdf", [4, 3]), (1 + 4 + 8 + 4 ** 3 / 6) * Math.exp(-4));
  near(dist("poissonpdf", [0, 0]), 1);
  near(dist("geometpdf", [0.2, 4]), 0.2 * 0.8 ** 3);
  near(dist("geometcdf", [0.2, 4]), 1 - 0.8 ** 4);
  near(dist("geometpdf", [1, 1]), 1);
  assert.throws(() => dist("geometpdf", [0.1, 0]));
});
test("Mean tests, one-sided alternatives and Welch intervals agree with independent integration", () => {
  const a = inference("T-Test", [52, 6, 25, 50]);
  near(a.t, 5 / 3);
  near(a["p-value"], 0.10858012302472309);
  near(inference("T-Test", [52, 6, 25, 50], ">")["p-value"], a["p-value"] / 2);
  near(
    inference("T-Test", [52, 6, 25, 50], "<")["p-value"],
    1 - a["p-value"] / 2,
  );
  near(inference("Z-Test", [52, 6, 25, 50])["p-value"], 0.09558070454562895);
  near(
    inference("ZInterval", [52, 6, 25, 0.95]).Lower,
    52 - 1.959963984540054 * 1.2,
  );
  near(
    inference("TInterval", [52, 6, 25, 0.95]).Upper,
    52 + 2.063898561628268 * 1.2,
  );
  const b = inference("2-SampTTest", [52, 6, 25, 50, 5, 30]);
  near(b.df, 46.834752295107016);
  near(b.t, 1.3264730648561456);
  near(b["p-value"], 0.19111515901327947);
  near(
    inference("2-SampTInt", [52, 6, 25, 50, 5, 30, 0.95]).Margin,
    2.011927899857475 * Math.sqrt(36 / 25 + 25 / 30),
  );
});
test("Proportion tests pool only under the null hypothesis", () => {
  near(inference("1-PropZTest", [32, 50, 0.5]).z, 0.14 / Math.sqrt(0.25 / 50));
  near(
    inference("1-PropZInt", [32, 50, 0.95]).SE,
    Math.sqrt((0.64 * 0.36) / 50),
  );
  const p = 59 / 110;
  near(
    inference("2-PropZTest", [32, 50, 27, 60]).SE,
    Math.sqrt(p * (1 - p) * (1 / 50 + 1 / 60)),
  );
  near(
    inference("2-PropZInt", [32, 50, 27, 60, 0.95]).SE,
    Math.sqrt((0.64 * 0.36) / 50 + (0.45 * 0.55) / 60),
  );
});
test("Invalid inputs are surfaced rather than converted into valid-looking probabilities", () => {
  for (const [key, args] of [
    ["tcdf", [1, -2, 2]],
    ["normalcdf", [0, 1, 0, 0]],
    ["invNorm", [1, 0, 1]],
    ["invT", [0, 5]],
    ["tpdf", [1, 0]],
    ["geometcdf", [0, 10]],
    ["binomcdf", [1.5, 0.2, 1]],
    ["poissonpdf", [-1, 1]],
    ["Fcdf", [1, 2, 2, -1]],
  ])
    assert.throws(() => dist(key, args));
  for (const [key, args] of [
    ["1-PropZInt", [5, 4, 0.95]],
    ["TInterval", [0, 1, 1, 0.95]],
    ["ZInterval", [0, 1, 1, 95]],
    ["2-SampTTest", [1, 2, 3, 4, -5, 6]],
  ])
    assert.throws(() => inference(key, args));
});
test("List transforms preserve sources and compute model residuals", async () => {
  const { transformList } = await import("../src/calc/data-stats.js");
  const source = [3, 1, 2];
  assert.deepEqual(transformList("ascending", source), [1, 2, 3]);
  assert.deepEqual(transformList("descending", source), [3, 2, 1]);
  assert.deepEqual(transformList("cumulative", source), [3, 4, 6]);
  assert.deepEqual(transformList("difference", source), [-2, 1]);
  assert.deepEqual(transformList("square", source), [9, 1, 4]);
  assert.deepEqual(transformList("standardize", source), [1, -1, 0]);
  const residual = transformList("residual", source, "LinReg(ax+b)", [7, 3, 5]);
  residual.forEach((v) => near(v, 0));
  assert.deepEqual(source, [3, 1, 2]);
  assert.throws(() => transformList("standardize", [2, 2]));
});
test("Open tails can use infinity even for extremely heavy-tailed t distributions", () => {
  near(dist("tcdf", [-Infinity, 0, 0.01]), 0.5);
  near(dist("tcdf", [-Infinity, dist("invT", [0.975, 0.01]), 0.01]), 0.975);
  near(dist("normalcdf", [-Infinity, Infinity, 0, 1]), 1);
  near(dist("Fcdf", [0, Infinity, 1, 1]), 1);
  near(dist("χ²cdf", [0, Infinity, 1]), 1);
  assert.throws(() => dist("binomcdf", [2, 0.5, Infinity]));
  relative(
    mat("det", [
      [1e-20, 1],
      [0, 1],
    ]),
    1e-20,
  );
});
test("Memory validation skips untouched drafts and rejects partial or invalid edits", async () => {
  const { validateData } = await import("../src/calc/data.js");
  const lists = Array.from({ length: 6 }, () => []),
    matrices = {};
  const state = { lists, matrices };
  assert.doesNotThrow(() => validateData(state));
  const drafts = lists.map(() => []),
    matrixDrafts = {
      A: [
        ["", ""],
        ["", ""],
      ],
      B: [["1", "2"]],
    };
  state.dataUI = {
    sourceLists: lists,
    sourceMatrices: matrices,
    drafts,
    matrixDrafts,
  };
  drafts[3] = ["", "  "];
  assert.doesNotThrow(() => validateData(state));
  drafts[3] = ["1", "", "2"];
  assert.throws(() => validateData(state), /L4 row 2/);
  drafts[3] = ["-", ""];
  assert.throws(() => validateData(state), /L4 row 1/);
  drafts[3] = ["2", ""];
  assert.doesNotThrow(() => validateData(state));
  matrixDrafts.A[0][0] = "3";
  assert.throws(() => validateData(state), /Matrix \[A\].*column 2/);
  matrixDrafts.A = [["NaN"]];
  assert.throws(() => validateData(state), /Matrix \[A\]/);
  // Imported sessions replace the lists and matrices, invalidating prior drafts.
  state.lists = lists.map(() => []);
  state.matrices = {};
  assert.doesNotThrow(() => validateData(state));
});
test("Integer determinants resolve exact cancellation and row swaps", () => {
  assert.equal(
    mat("det", [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
    ]),
    0,
  );
  assert.equal(
    mat("det", [
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 10],
    ]),
    -3,
  );
  assert.equal(
    mat("det", [
      [0, 4, 5],
      [1, 2, 3],
      [7, 8, 9],
    ]),
    18,
  );
  assert.equal(
    mat("det", [
      [123456789, 123456788],
      [123456790, 123456789],
    ]),
    1,
  );
  assert.equal(mat("det", identity(20)), 1);
});

async function matrixPanel(t) {
  const { JSDOM } = await import("jsdom");
  const { mountData } = await import("../src/calc/data.js");
  const { window } = new JSDOM("<main></main>");
  const doc = window.document,
    prior = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    window.close();
    if (prior) globalThis.document = prior;
    else delete globalThis.document;
  });
  const state = {
    lists: Array.from({ length: 6 }, () => []),
    matrices: {
      A: [
        [1, 2],
        [3, 4],
      ],
      B: [
        [1, 0],
        [0, 1],
      ],
    },
  };
  const panel = mountData(doc.querySelector("main"), {
    mode: "Matrix",
    state,
    button(parent, label, fn, cls = "") {
      const b = doc.createElement("button");
      b.textContent = label;
      b.className = cls;
      b.onclick = fn;
      parent.append(b);
      return b;
    },
  });
  function choose(label, value) {
    const select = doc.querySelector('select[aria-label="' + label + '"]');
    select.focus();
    select.value = value;
    select.dispatchEvent(new window.Event("change", { bubbles: true }));
  }
  const cells = () => [...doc.querySelectorAll(".cd-grid input")];
  t.after(() => panel.dispose());
  return { panel, doc, cells, choose };
}
test("Keypad Enter calculates after a matrix selector rerenders and advances only inside the grid", async (t) => {
  const { panel, doc, cells, choose } = await matrixPanel(t);
  cells()[0].focus();
  assert.equal(panel.press("Enter"), true);
  assert.equal(doc.activeElement, cells()[1]);
  choose("Operation", "det");
  assert.equal(panel.press("Enter"), true);
  assert.equal(doc.querySelector(".cd-result strong")?.textContent, "-2");
  choose("Operation", "multiply");
  choose("Second", "B");
  panel.press("Enter");
  assert.deepEqual(
    [...doc.querySelectorAll(".cd-matrix td")].map((td) => td.textContent),
    ["1", "2", "3", "4"],
  );
  panel.press("Up");
  assert.ok(cells().includes(doc.activeElement));
});
test("Matrix Enter wraps between rows, then advances to the operation selector after the final cell", async (t) => {
  const { panel, doc, cells } = await matrixPanel(t);
  cells()[1].focus();
  panel.press("Enter");
  assert.equal(doc.activeElement, cells()[2]);
  panel.press("Enter");
  assert.equal(doc.activeElement, cells()[3]);
  panel.press("Enter");
  assert.equal(doc.activeElement.getAttribute("aria-label"), "Operation");
  panel.press("Enter");
  assert.deepEqual(
    [...doc.querySelectorAll(".cd-matrix td")].map((td) => td.textContent),
    ["1", "0", "0", "1"],
  );
});
