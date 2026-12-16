// Positive-argument log gamma, via Lanczos with g = 7.
const lanczos = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028,
  771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];
function lg(z) {
  if (z < 0.5) return lg(z + 1) - Math.log(z);
  let a = lanczos[0];
  for (let i = 1; i < lanczos.length; i++) a += lanczos[i] / (z + i - 1);
  return (
    0.5 * Math.log(2 * Math.PI) +
    (z - 0.5) * Math.log(z + 6.5) -
    (z + 6.5) +
    Math.log(a)
  );
}
const clamp = (v) => Math.min(1, Math.max(0, v));
const safe = (x) => (Math.abs(x) < 1e-290 ? 1e-290 : x);
const tolerance = 4e-15;
function failure() {
  throw Error("Could not resolve this probability. Try less extreme values.");
}

// Compute P(a,x) on the lower side and Q(a,x) above the transition.
// Keeping the small tail directly avoids subtracting nearly equal values.
function gamma(a, x, upper = false) {
  if (x <= 0) return upper ? 1 : 0;
  if (!Number.isFinite(x) || x > 1e9) return upper ? 0 : 1;
  const factor = Math.exp(a * Math.log(x) - x - lg(a));
  if (x < a + 1) {
    let term = 1 / a,
      total = term;
    for (let i = 1; i <= 20000; i++) {
      term *= x / (a + i);
      total += term;
      if (term < total * tolerance)
        return clamp(upper ? 1 - factor * total : factor * total);
    }
  } else {
    let b = x - a + 1,
      c = 1e290,
      d = 1 / b,
      f = d;
    for (let i = 1; i <= 20000; i++) {
      const k = i * (a - i);
      b += 2;
      c = safe(b + k / c);
      d = 1 / safe(b + k * d);
      const change = c * d;
      f *= change;
      if (Math.abs(change - 1) < tolerance)
        return clamp(upper ? factor * f : 1 - factor * f);
    }
  }
  failure();
}
function beta(x, a, b) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x > (a + 1) / (a + b + 2)) return 1 - betaFraction(1 - x, b, a);
  return betaFraction(x, a, b);
}
function betaFraction(x, a, b) {
  const factor =
    Math.exp(lg(a + b) - lg(a) - lg(b) + a * Math.log(x) + b * Math.log1p(-x)) /
    a;
  let c = 1,
    d = 1 / safe(1 - (x * (a + b)) / (a + 1)),
    f = d;
  const step = (k) => {
    c = safe(1 + k / c);
    d = 1 / safe(1 + k * d);
    f *= c * d;
  };
  for (let j = 1; j <= 20000; j++) {
    const w = a + 2 * j;
    step((j * (b - j) * x) / ((w - 1) * w));
    step((-(a + j) * (a + b + j) * x) / (w * (w + 1)));
    if (Math.abs(c * d - 1) < tolerance) return clamp(factor * f);
  }
  failure();
}
function valid(ok, message) {
  if (!ok) throw Error(message);
}
function count(x, min = 1) {
  valid(
    Number.isInteger(x) && x >= min && x <= 1e6,
    "Use whole counts from " + min + " to 1,000,000.",
  );
}
function dfCheck(df) {
  valid(df >= 0.01 && df <= 1e6, "Use 0.01 to 1,000,000 degrees of freedom.");
}
function probability(x, closed = false) {
  valid(
    closed ? x >= 0 && x <= 1 : x > 0 && x < 1,
    "Enter a probability " +
      (closed ? "from 0 to 1." : "strictly between 0 and 1."),
  );
}
function deviation(sd) {
  valid(sd > 0, "Enter a positive standard deviation.");
}
function interval(lo, hi, cdf, mid = 0) {
  valid(lo <= hi, "The upper bound must be at least the lower bound.");
  return clamp(
    lo >= mid ? cdf(lo, true) - cdf(hi, true) : cdf(hi, false) - cdf(lo, false),
  );
}
function symmetricCDF(x, upper, tail) {
  return x < 0 !== upper ? tail : 1 - tail;
}
export const normalCDF = (x, upper = false) =>
  symmetricCDF(x, upper, 0.5 * gamma(0.5, (x * x) / 2, true));
export function tCDF(t, df, upper = false) {
  const ratio = (t * t) / df;
  if (ratio < 0.25 && Math.abs(t) < 1) {
    const part = 0.5 * beta(ratio / (1 + ratio), 0.5, df / 2);
    return 0.5 + (t < 0 !== upper ? -part : part);
  }
  return symmetricCDF(t, upper, 0.5 * beta(1 / (1 + ratio), df / 2, 0.5));
}
function inverse(p, df) {
  probability(p);
  if (p === 0.5) return 0;
  const q = Math.min(p, 1 - p),
    tail = (x) => (df ? tCDF(x, df, true) : normalCDF(x, true));
  let lo = 0,
    hi = 1;
  while (tail(hi) > q) {
    lo = hi;
    hi *= 2;
    if (hi > 1e150) failure();
  }
  for (let i = 0; i < 100 && hi - lo > Number.EPSILON * Math.max(hi, 1); i++) {
    const m = (lo + hi) / 2;
    if (tail(m) > q) lo = m;
    else hi = m;
  }
  return ((p < 0.5 ? -1 : 1) * (lo + hi)) / 2;
}
function fCDF(x, a, b, upper) {
  if (x <= 0) return upper ? 1 : 0;
  const z = x * (a / b);
  return upper
    ? beta(1 / (1 + z), b / 2, a / 2)
    : beta(1 / (1 + 1 / z), a / 2, b / 2);
}

const point = ["x", 0],
  bounds = [
    ["Lower", -1],
    ["Upper", 1],
  ],
  pr = ["Left area", 0.975],
  norm = [
    ["μ", 0],
    ["σ", 1],
  ],
  df = ["df", 10],
  chi = [["Lower", 0], ["Upper", 18.307], df],
  bin = [
    ["Trials", 10],
    ["p", 0.5],
    ["x", 5],
  ],
  poisson = [
    ["λ", 4],
    ["x", 3],
  ],
  geo = [
    ["p", 0.25],
    ["Trial", 3],
  ];
export const distributionFields = {
  normalcdf: [...bounds, ...norm],
  normalpdf: [point, ...norm],
  invNorm: [pr, ...norm],
  tcdf: [...bounds, df],
  tpdf: [point, df],
  invT: [pr, df],
  "χ²cdf": chi,
  "χ²pdf": [["x", 8], df],
  Fcdf: [
    ["Lower", 0],
    ["Upper", 3.326],
    ["df₁", 5],
    ["df₂", 10],
  ],
  binompdf: bin,
  binomcdf: bin,
  poissonpdf: poisson,
  poissoncdf: poisson,
  geometpdf: geo,
  geometcdf: geo,
};
export const hasBounds = (name) =>
  ["normalcdf", "tcdf", "χ²cdf", "Fcdf"].includes(name);
export function distribution(name, args) {
  valid(
    args.length === distributionFields[name]?.length &&
      args.every(
        (v, i) =>
          Number.isFinite(v) ||
          (hasBounds(name) &&
            ((i === 0 && v === -Infinity) || (i === 1 && v === Infinity))),
      ),
    "Complete the distribution parameters.",
  );
  const [a, b, c, d] = args;
  let out;
  switch (name) {
    case "normalcdf":
      deviation(d);
      out = interval((a - c) / d, (b - c) / d, normalCDF);
      break;
    case "normalpdf":
      deviation(c);
      out = Math.exp(-0.5 * ((a - b) / c) ** 2) / (c * Math.sqrt(2 * Math.PI));
      break;
    case "invNorm":
      deviation(c);
      out = b + c * inverse(a);
      break;
    case "tcdf":
      dfCheck(c);
      out = interval(a, b, (x, u) => tCDF(x, c, u));
      break;
    case "tpdf":
      dfCheck(b);
      out = Math.exp(
        lg((b + 1) / 2) -
          lg(b / 2) -
          0.5 * Math.log(Math.PI * b) -
          ((b + 1) / 2) * Math.log1p((a * a) / b),
      );
      break;
    case "invT":
      dfCheck(b);
      out = inverse(a, b);
      break;
    case "χ²cdf":
      dfCheck(c);
      out = interval(a, b, (x, u) => gamma(c / 2, x / 2, u), c);
      break;
    case "χ²pdf":
      dfCheck(b);
      out =
        a < 0
          ? 0
          : a === 0
            ? b > 2
              ? 0
              : b === 2
                ? 0.5
                : Infinity
            : Math.exp(
                (b / 2 - 1) * Math.log(a) -
                  a / 2 -
                  (b / 2) * Math.log(2) -
                  lg(b / 2),
              );
      break;
    case "Fcdf":
      dfCheck(c);
      dfCheck(d);
      out = interval(a, b, (x, u) => fCDF(x, c, d, u), 1);
      break;
    case "binompdf":
    case "binomcdf":
      count(a, 0);
      probability(b, true);
      count(c, 0);
      if (name === "binomcdf")
        out =
          c >= a || b === 0
            ? 1
            : b === 1
              ? 0
              : b * (a + 2) < c + 2
                ? 1 - beta(b, c + 1, a - c)
                : beta(1 - b, a - c, c + 1);
      else
        out =
          c > a
            ? 0
            : b === 0
              ? +(c === 0)
              : b === 1
                ? +(c === a)
                : clamp(
                    Math.exp(
                      lg(a + 1) -
                        lg(c + 1) -
                        lg(a - c + 1) +
                        c * Math.log(b) +
                        (a - c) * Math.log1p(-b),
                    ),
                  );
      break;
    case "poissonpdf":
    case "poissoncdf":
      valid(a >= 0 && a <= 1e6, "Use a mean from 0 to 1,000,000.");
      count(b, 0);
      out =
        name === "poissoncdf"
          ? gamma(b + 1, a, true)
          : a === 0
            ? +(b === 0)
            : clamp(Math.exp(b * Math.log(a) - a - lg(b + 1)));
      break;
    case "geometpdf":
    case "geometcdf":
      valid(a > 0 && a <= 1, "Enter a probability above 0 and at most 1.");
      count(b);
      out =
        name === "geometcdf"
          ? -Math.expm1(b * Math.log1p(-a))
          : b === 1
            ? a
            : a * Math.exp((b - 1) * Math.log1p(-a));
      break;
  }
  if (!Number.isFinite(out)) failure();
  return out;
}
const level = ["Confidence", 0.95],
  mu = ["μ₀", 50],
  sample = [
    ["x̄", 52],
    ["Sx", 6],
    ["n", 25],
  ],
  known = [sample[0], ["σ", 6], sample[2]],
  proportion = [
    ["Successes", 32],
    ["n", 50],
  ],
  welch = [
    ["x̄₁", 52],
    ["S₁", 6],
    ["n₁", 25],
    ["x̄₂", 50],
    ["S₂", 5],
    ["n₂", 30],
  ],
  twoProp = [
    ["x₁", 32],
    ["n₁", 50],
    ["x₂", 27],
    ["n₂", 60],
  ];
export const testFields = {
  TInterval: [...sample, level],
  ZInterval: [...known, level],
  "1-PropZInt": [...proportion, level],
  "2-SampTInt": [...welch, level],
  "2-PropZInt": [...twoProp, level],
  "T-Test": [...sample, mu],
  "Z-Test": [...known, mu],
  "1-PropZTest": [...proportion, ["p₀", 0.5]],
  "2-SampTTest": welch,
  "2-PropZTest": twoProp,
};
// Welch's unpooled two-sample t procedure and standard normal approximations
// for proportions. Only the equality test pools the sample proportions.
export function inference(name, args, alternative = "≠") {
  valid(
    args.length === testFields[name]?.length && args.every(Number.isFinite),
    "Complete the sample statistics.",
  );
  const testing = name.endsWith("Test"),
    paired = name.startsWith("2-"),
    prop = name.includes("Prop"),
    z = prop || name.startsWith("Z");
  const [a, b, c, d, e, f] = args;
  let estimate, error, df, parameter;
  const result = {};
  const hypothesized = paired ? 0 : args.at(-1);
  if (prop) {
    count(a, 0);
    count(b);
    valid(a <= b, "Successes cannot exceed sample size.");
    const p = a / b;
    if (paired) {
      count(c, 0);
      count(d);
      valid(c <= d, "Successes cannot exceed sample size.");
      const q = c / d,
        pool = (a + c) / (b + d);
      estimate = p - q;
      parameter = "p̂₁ − p̂₂";
      error = testing
        ? Math.sqrt(pool * (1 - pool) * (1 / b + 1 / d))
        : Math.sqrt((p * (1 - p)) / b + (q * (1 - q)) / d);
      result["p̂₁"] = p;
      result["p̂₂"] = q;
      if (testing) result["Pooled p̂"] = pool;
    } else {
      if (testing) probability(hypothesized);
      estimate = p;
      parameter = "p̂";
      const base = testing ? hypothesized : p;
      error = Math.sqrt((base * (1 - base)) / b);
    }
  } else {
    count(c, z ? 1 : 2);
    deviation(b);
    if (paired) {
      count(f, 2);
      deviation(e);
      parameter = "x̄₁ − x̄₂";
      estimate = a - d;
      const u = (b * b) / c,
        v = (e * e) / f;
      error = Math.sqrt(u + v);
      df = (u + v) ** 2 / ((u * u) / (c - 1) + (v * v) / (f - 1));
    } else {
      parameter = "x̄";
      estimate = a;
      error = b / Math.sqrt(c);
      if (!z) df = c - 1;
    }
  }
  valid(
    error > 0 && Number.isFinite(error),
    "The standard error must be positive and finite.",
  );
  if (!z) dfCheck(df);
  result[parameter] = estimate;
  result.SE = error;
  if (df) result.df = df;
  if (testing) {
    valid(
      ["≠", "<", ">"].includes(alternative),
      "Choose the alternative hypothesis.",
    );
    const s = (estimate - hypothesized) / error;
    const tail = (x, upper) => (z ? normalCDF(x, upper) : tCDF(x, df, upper));
    result[z ? "z" : "t"] = s;
    result["p-value"] =
      alternative === "≠"
        ? 2 * tail(Math.abs(s), true)
        : tail(s, alternative === ">");
  } else {
    const confidence = args.at(-1);
    probability(confidence);
    const critical = -inverse((1 - confidence) / 2, df),
      margin = critical * error;
    result.Lower = estimate - margin;
    result.Upper = estimate + margin;
    result[z ? "z*" : "t*"] = critical;
    result.Margin = margin;
  }
  valid(
    Object.values(result).every(Number.isFinite),
    "Values exceed the numeric range.",
  );
  return result;
}
