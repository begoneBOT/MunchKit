import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { mountData } from "../src/calc/data.js";
import {
  goodnessOfFit,
  independence,
  anova,
  varianceTest,
  slopeInference,
} from "../src/calc/data-inference.js";

const close = (v, expected, eps = 1e-11) =>
  assert.ok(
    Number.isFinite(v) &&
      Math.abs(v - expected) < eps * Math.max(1, Math.abs(expected)),
    String(v) + " expected " + expected,
  );
const observed = [16, 18, 16, 14, 12, 12],
  expected = [15, 20, 15, 15, 13, 10];
const counts = [
  [20, 30, 10],
  [30, 10, 20],
];
const groups = [
  [4, 7, 6],
  [8, 5, 9, 7],
  [10, 9, 13, 8, 12],
];
const x = [1, 2, 3, 4, 5, 6],
  y = [3, 4, 7, 6, 9, 10];

test("χ² goodness of fit checks totals, adjusted df and contributions", () => {
  const result = goodnessOfFit(observed, expected);
  // Python math.erfc + gamma recurrence for five degrees of freedom.
  close(result.values["χ²"], 0.8769230769230769);
  close(result.values["p-value"], 0.9718697741805912);
  close(
    result.rows.reduce((s, row) => s + row[3], 0),
    result.values["χ²"],
  );
  close(
    goodnessOfFit(observed, expected, 4).values["p-value"],
    0.9278479820483736,
  );
  const exact = goodnessOfFit([1, 2, 3], [1, 2, 3]);
  assert.equal(exact.values["p-value"], 1);
  assert.match(exact.warning, /below 5/);
  for (const args of [
    [[4], [4]],
    [
      [1, 2],
      [1, 2, 3],
    ],
    [
      [1, 2],
      [1, 3],
    ],
    [
      [1.5, 1.5],
      [1, 2],
    ],
    [
      [3, 0],
      [3, 0],
    ],
    [[2, 3], [2, 3], 2],
    [[2, 3], [2, 3], 0],
  ])
    assert.throws(() => goodnessOfFit(...args));
});
test("Pearson's contingency test emits exact expected cells and leaves observations unchanged", () => {
  const source = structuredClone(counts),
    r = independence(source);
  assert.deepEqual(source, counts);
  assert.deepEqual(r.expected, [
    [25, 20, 15],
    [25, 20, 15],
  ]);
  assert.equal(r.values.df, 2);
  close(r.values["χ²"], 46 / 3);
  // The right tail of chi-square with 2 df is exp(-x/2).
  close(r.values["p-value"], Math.exp(-23 / 3));
  close(
    independence([
      [5, 10],
      [10, 20],
    ]).values["p-value"],
    1,
  );
  assert.match(
    independence([
      [1, 2],
      [3, 1],
    ]).warning,
    /below 5/,
  );
  for (const table of [
    [[1, 2]],
    [[1], [2]],
    [
      [0, 1],
      [0, 3],
    ],
    [
      [0, 0],
      [2, 1],
    ],
    [
      [1.2, 2],
      [3, 4],
    ],
    [
      [1, -1],
      [3, 2],
    ],
  ])
    assert.throws(() => independence(table));
});
test("One-way ANOVA has correct pooled sums and degrees for unequal samples", () => {
  const { values, rows } = anova(groups);
  // Independently pooled variances in NumPy. F(2,9) has closed-form survival.
  close(values.F, 6.915351115949919);
  close(rows[0][2], 47.05);
  close(rows[1][2], 30.616666666666667);
  close(rows[2][2], rows[0][2] + rows[1][2]);
  close(values["p-value"], (1 + (2 * values.F) / 9) ** (-9 / 2));
  assert.equal(values["df between"], 2);
  assert.equal(values["df within"], 9);
  close(anova(groups.map((a) => a.map((v) => v + 1e14))).values.F, values.F);
  assert.equal(
    anova([
      [0, 1],
      [0, 1],
    ]).values["p-value"],
    1,
  );
  assert.throws(() => anova([[1, 2], []]));
  assert.throws(() => anova([[2], [3]]));
  assert.throws(() =>
    anova([
      [1, 1],
      [2, 2],
    ]),
  );
});
test("F variance ratio preserves sample order, directional tails and exact two-sided p", () => {
  // Samples [2,4,6,8,10] and [3,2,5,5,6,4,7]. F(4,6) maps to
  // Beta(2,3), whose CDF is 6z² − 8z³ + 3z⁴.
  const a = Math.sqrt(10),
    b = Math.sqrt(62 / 21);
  const result = varianceTest(a, 5, b, 7).values;
  close(result.F, 105 / 31);
  const z = (4 * result.F) / (6 + 4 * result.F),
    p = 6 * z ** 2 - 8 * z ** 3 + 3 * z ** 4;
  close(result["p-value"], 0.17806967705227228);
  close(varianceTest(a, 5, b, 7, "<").values["p-value"], p);
  close(varianceTest(a, 5, b, 7, ">").values["p-value"], 1 - p);
  close(varianceTest(b, 7, a, 5, "<").values["p-value"], 1 - p);
  assert.throws(() => varianceTest(0, 10, 3, 10));
  assert.throws(() => varianceTest(2, 1, 3, 10));
});
test("Slope t test and confidence interval agree with NumPy least squares and t₄ closed form", () => {
  const test = slopeInference(x, y),
    v = test.values;
  close(v["Slope b"], 1.4);
  close(v["Intercept a"], 1.6);
  close(v["SE(b)"], 0.21380899352993943);
  close(v.t, 6.5479004268544045);
  close(v["p-value"], 0.0028122934602161642);
  const z = v.t / Math.sqrt(v.t * v.t + 4);
  close(v["p-value"], 1 - (3 * z - z ** 3) / 2);
  close(
    test.rows.reduce((s, row) => s + row[5] ** 2, 0),
    3.2,
  );
  close(
    slopeInference(x, y, null, { alternative: ">" }).values["p-value"],
    v["p-value"] / 2,
  );
  close(slopeInference(x, y, null, { nullSlope: 1.4 }).values["p-value"], 1);
  const ci = slopeInference(x, y, null, { confidence: 0.95 }).values;
  close(ci["t*"], 2.7764451051977943);
  close(ci.Lower, 0.8063710664665338);
  close(ci.Upper, 1.9936289335334683);
  const weights = [1, 2, 3, 2, 1, 0],
    expand = (a) => a.flatMap((v, i) => Array(weights[i]).fill(v));
  const weighted = slopeInference(x, y, weights),
    unweighted = slopeInference(expand(x), expand(y));
  for (const key of Object.keys(weighted.values))
    close(weighted.values[key], unweighted.values[key]);
  assert.equal(weighted.rows.length, 5);
  for (const args of [
    [
      [1, 1, 1],
      [2, 4, 5],
    ],
    [
      [1, 2],
      [1, 2],
    ],
    [x, x],
    [x, y, null, { confidence: 1 }],
    [x, y, [1, 2, 3]],
  ])
    assert.throws(() => slopeInference(...args));
});

test("Procedure selector, expected-cell storage, matrix protection and complete CSV export", async (t) => {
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
    lists: [observed, expected, [], [], [], []],
    matrices: { A: structuredClone(counts) },
  };
  let download;
  const panel = mountData(doc.querySelector("main"), {
    mode: "Tests",
    state,
    button(parent, label, fn, cls = "") {
      const b = doc.createElement("button");
      b.textContent = label;
      b.className = cls;
      b.onclick = fn;
      parent.append(b);
      return b;
    },
    download: (name, blob) => (download = { name, blob }),
  });
  t.after(() => panel.dispose());
  const field = (label) => doc.querySelector('[aria-label="' + label + '"]');
  const button = (label) =>
    [...doc.querySelectorAll("button")].find((b) => b.textContent === label);
  const choose = (label, v) => {
    const select = field(label);
    select.value = v;
    select.dispatchEvent(new window.Event("change"));
  };
  choose("Procedure", "χ²GOF-Test");
  panel.press("Enter");
  assert.match(doc.querySelector(".cd-formula").textContent, /0\.971869774/);
  button("Export CSV").click();
  assert.match(
    await download.blob.text(),
    /Category,Observed,Expected,Contribution/,
  );
  choose("Procedure", "χ²-Test");
  panel.press("Enter");
  assert.equal(
    field("Save expected counts as").querySelector("option[value=A]"),
    null,
  );
  button("Store → [B]").click();
  assert.deepEqual(state.matrices.A, counts);
  assert.deepEqual(state.matrices.B, [
    [25, 20, 15],
    [25, 20, 15],
  ]);
  button("Export CSV").click();
  assert.match(await download.blob.text(), /1,25,20,15/);
  choose("Procedure", "ANOVA");
  choose("Groups", "2");
  choose("Group 2", "L1");
  panel.press("Enter");
  assert.match(doc.querySelector(".cd-error").textContent, /different list/);
  choose("Group 2", "L2");
  panel.press("Enter");
  assert.equal(doc.querySelector(".cd-error"), null);
  choose("Procedure", "2-SampFTest");
  choose("Alternative", ">");
  choose("Procedure", "LinRegTTest");
  assert.equal(field("Alternative").value, "≠");
  choose("Procedure", "2-SampFTest");
  assert.equal(field("Alternative").value, ">");
  choose("Procedure", "T-Test");
  choose("Alternative", "<");
  choose("Procedure", "2-PropZTest");
  assert.equal(field("Alternative").value, "≠");
  choose("Procedure", "LinRegTTest");
  state.dataUI.drafts[0] = Array.from({ length: 40 }, (_, i) => String(i));
  state.dataUI.drafts[1] = Array.from({ length: 40 }, (_, i) =>
    String(i * 2 + (i % 2)),
  );
  panel.press("Enter");
  assert.equal(doc.querySelectorAll(".cd-matrix tbody tr").length, 20);
  button("Export CSV").click();
  assert.match(await download.blob.text(), /40,39,79,1,/);
});
