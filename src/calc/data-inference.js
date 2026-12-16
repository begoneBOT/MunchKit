import { readMatrix } from "./data-matrix.js";
import { distribution, tCDF } from "./data-prob.js";
import { rowsFor, summary, paired, sum } from "./data-stats.js";

export const procedures = [
  "χ²GOF-Test",
  "χ²-Test",
  "ANOVA",
  "2-SampFTest",
  "LinRegTTest",
  "LinRegTInt",
];

function requireTrue(condition, message) {
  if (!condition) throw Error(message);
}
function finite(values) {
  requireTrue(
    values.every(Number.isFinite),
    "Rescale the values to stay within numeric range.",
  );
}
function observations(data) {
  requireTrue(
    data.every((n) => Number.isInteger(n) && n >= 0),
    "Observed counts must be nonnegative whole numbers.",
  );
  const n = data.reduce((a, b) => a + b, 0);
  requireTrue(
    n > 0 && n <= 1e9,
    "Use a positive observation total up to one billion.",
  );
  return n;
}
const chiTail = (value, df) => distribution("χ²cdf", [value, Infinity, df]);
const smallExpected = (expected) =>
  expected.some((x) => x < 5)
    ? "Some expected counts are below 5. The χ² approximation may be unreliable."
    : "";

export function goodnessOfFit(observed, expected, df = observed.length - 1) {
  requireTrue(
    observed.length >= 2 && observed.length === expected.length,
    "Choose lists with the same number of categories, at least two.",
  );
  const n = observations(observed);
  requireTrue(
    expected.every((v) => v > 0 && Number.isFinite(v)),
    "All expected counts must be positive.",
  );
  const total = expected.reduce((a, b) => a + b, 0);
  requireTrue(
    Math.abs(total - n) <= n * 1e-10,
    "Observed and expected counts must have the same total.",
  );
  requireTrue(
    Number.isInteger(df) && df >= 1 && df < observed.length,
    "Use whole degrees of freedom from 1 up to the number of categories minus 1.",
  );
  const contributions = observed.map(
    (o, i) => (o - expected[i]) ** 2 / expected[i],
  );
  const stat = contributions.reduce((a, b) => a + b, 0);
  finite([stat]);
  return {
    values: { "χ²": stat, df, "p-value": chiTail(stat, df), n },
    warning: smallExpected(expected),
    headers: ["Category", "Observed", "Expected", "Contribution"],
    rows: observed.map((value, i) => [
      i + 1,
      value,
      expected[i],
      contributions[i],
    ]),
  };
}

export function independence(data) {
  const counts = readMatrix(data),
    m = counts.length,
    k = counts[0].length;
  requireTrue(
    m >= 2 && k >= 2,
    "Use a table with at least two rows and two columns.",
  );
  const n = observations(counts.flat());
  const cols = Array(k).fill(0),
    rowTotals = counts.map((row) =>
      row.reduce((a, b, j) => {
        cols[j] += b;
        return a + b;
      }, 0),
    );
  requireTrue(
    [...cols, ...rowTotals].every((v) => v > 0),
    "Remove empty rows and columns before testing independence.",
  );
  const expected = rowTotals.map((total) => cols.map((c) => (total * c) / n));
  let stat = 0;
  counts.forEach((row, i) =>
    row.forEach((value, j) => {
      const e = expected[i][j];
      stat += (value - e) ** 2 / e;
    }),
  );
  const df = (m - 1) * (k - 1);
  return {
    values: { "χ²": stat, df, "p-value": chiTail(stat, df), n },
    expected,
    warning: smallExpected(expected.flat()),
    headers: ["Row", ...cols.map((_, i) => "Col " + (i + 1))],
    rows: expected.map((row, i) => [i + 1, ...row]),
  };
}

export function anova(groups) {
  requireTrue(
    groups.length >= 2 && groups.length <= 6 && groups.every((x) => x.length),
    "Choose two to six nonempty group lists.",
  );
  // One common origin keeps differences in group means accurate on offset data.
  const origin = groups[0][0];
  const s = groups.map((arr) => summary(rowsFor(arr.map((x) => x - origin))));
  const n = s.reduce((v, g) => v + g.n, 0),
    a = s.length - 1,
    b = n - s.length;
  requireTrue(b > 0, "Include more observations than groups.");
  const centered = summary(
    rowsFor(
      s.map((g) => g.mean),
      null,
      s.map((g) => g.n),
    ),
  );
  const between = centered.ss,
    within = s.reduce((v, g) => v + g.ss, 0);
  requireTrue(
    within > 0,
    "At least one group must have a positive sample variance.",
  );
  const statistic = between / a / (within / b);
  finite([between, within, statistic, between + within]);
  return {
    values: {
      F: statistic,
      "p-value": distribution("Fcdf", [statistic, Infinity, a, b]),
      n,
      "df between": a,
      "df within": b,
      "Grand mean": centered.mean + origin,
    },
    headers: ["Source", "df", "SS", "MS"],
    rows: [
      ["Between", a, between, between / a],
      ["Within", b, within, within / b],
      ["Total", n - 1, between + within, ""],
    ],
  };
}

function tails(left, right, alternative) {
  requireTrue(
    ["≠", "<", ">"].includes(alternative),
    "Choose an alternative hypothesis.",
  );
  return alternative === "≠"
    ? Math.min(1, 2 * Math.min(left, right))
    : alternative === "<"
      ? left
      : right;
}
export function varianceTest(sd1, n1, sd2, n2, alternative = "≠") {
  requireTrue(
    [n1, n2].every((n) => Number.isInteger(n) && n >= 2 && n <= 1e6),
    "Use sample sizes from 2 to 1,000,000.",
  );
  requireTrue(
    [sd1, sd2].every((s) => s > 0 && Number.isFinite(s)),
    "Both sample standard deviations must be positive.",
  );
  const a = n1 - 1,
    b = n2 - 1,
    stat = (sd1 / sd2) ** 2;
  requireTrue(
    stat > 0 && Number.isFinite(stat),
    "The variance ratio is outside numeric range.",
  );
  const left = distribution("Fcdf", [0, stat, a, b]),
    right = distribution("Fcdf", [stat, Infinity, a, b]);
  return {
    values: {
      F: stat,
      "p-value": tails(left, right, alternative),
      "df₁": a,
      "df₂": b,
      "S₁": sd1,
      "S₂": sd2,
    },
  };
}

export function slopeInference(
  x,
  y,
  frequency,
  { alternative = "≠", confidence, nullSlope = 0 } = {},
) {
  const data = rowsFor(x, y, frequency);
  const pair = paired(data),
    n = pair.x.n,
    df = n - 2;
  requireTrue(n >= 3 && n <= 1e6, "Use 3 to 1,000,000 total observations.");
  requireTrue(pair.x.ss > 0, "Use at least two distinct x values.");
  const slope =
    sum(data, (r) => pair.x.centered(r) * pair.y.centered(r)) / pair.x.ss;
  const intercept = pair.y.mean - slope * pair.x.mean;
  const residual = (r) => pair.y.centered(r) - slope * pair.x.centered(r);
  const sse = sum(data, (r) => residual(r) ** 2);
  requireTrue(
    sse > 1024 * Number.EPSILON ** 2 * pair.y.ss,
    "The points lie on a line. A positive residual variance is needed for inference.",
  );
  const sd = Math.sqrt(sse / df),
    se = sd / Math.sqrt(pair.x.ss);
  requireTrue(
    se > 0 && Number.isFinite(se),
    "The slope standard error is outside numeric range.",
  );
  const values = {
    "Slope b": slope,
    "Intercept a": intercept,
    "SE(b)": se,
    "Residual s": sd,
    df,
    n,
    r: pair.r,
    "R²": pair.r ** 2,
  };
  if (confidence !== undefined) {
    requireTrue(
      Number.isFinite(confidence) && confidence > 0 && confidence < 1,
      "Enter confidence strictly between 0 and 1.",
    );
    const t = -distribution("invT", [(1 - confidence) / 2, df]);
    Object.assign(values, {
      "t*": t,
      Margin: t * se,
      Lower: slope - t * se,
      Upper: slope + t * se,
    });
  } else {
    const t = (slope - nullSlope) / se;
    Object.assign(values, {
      "Null slope": nullSlope,
      t,
      "p-value": tails(tCDF(t, df), tCDF(t, df, true), alternative),
    });
  }
  finite(Object.values(values));
  return {
    values,
    headers: ["Row", "x", "y", "Count", "Fitted", "Residual"],
    rows: data.map((r) => [
      r.index + 1,
      r.x,
      r.y,
      r.w,
      r.y - residual(r),
      residual(r),
    ]),
  };
}
