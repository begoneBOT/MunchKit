import { matrixOperation } from "./data-matrix.js";

export function linearSystem(matrix, rhs) {
  const n = matrix.length;
  if (
    n < 2 ||
    n > 6 ||
    matrix.some((row) => row.length !== n) ||
    rhs.length !== n
  )
    throw Error("Use a square system with 2 to 6 equations.");
  const x = matrixOperation(
    "solve",
    matrix,
    rhs.map((a) => [a]),
  ).flat();
  for (let i = 0; i < n; i++) {
    const terms = matrix[i].map((c, j) => c * x[j]);
    const residual = terms.reduce((s, t) => s + t, 0) - rhs[i];
    if (
      !Number.isFinite(residual) ||
      Math.abs(residual) > 1e-9 * Math.max(1, ...terms.map(Math.abs))
    )
      throw Error(
        "This system is too close to singular for a reliable answer.",
      );
  }
  return x;
}

const plus = ([a, b], [c, d]) => [a + c, b + d];
const minus = ([a, b], [c, d]) => [a - c, b - d];
const times = ([a, b], [c, d]) => [a * c - b * d, a * d + b * c];
const divide = ([a, b], [c, d]) => [
  (a * c + b * d) / (c * c + d * d),
  (b * c - a * d) / (c * c + d * d),
];
const norm = ([a, b]) => Math.hypot(a, b);
const value = (p, z) =>
  p.reduce((acc, a) => plus(times(acc, z), [a, 0]), [0, 0]);
const derivative = (p) => p.slice(0, -1).map((a, i) => a * (p.length - 1 - i));
const error = (p, z) =>
  norm(value(p, z)) /
  Math.max(
    Number.MIN_VALUE,
    p.reduce((s, a) => s * norm(z) + Math.abs(a), 0),
  );
function quadratic([a, b, c]) {
  const raw = b * b - 4 * a * c;
  const d =
    Math.abs(raw) <= Number.EPSILON * 8 * (b * b + Math.abs(4 * a * c))
      ? 0
      : raw;
  if (d < 0)
    return [
      [-b / (2 * a), Math.sqrt(-d) / (2 * a)],
      [-b / (2 * a), -Math.sqrt(-d) / (2 * a)],
    ];
  const q = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(d));
  return q
    ? [
        [q / a, 0],
        [c / q, 0],
      ]
    : [
        [0, 0],
        [0, 0],
      ];
}
function quotient(p, q) {
  const poly = p.slice();
  const count = p.length - q.length + 1;
  for (let i = 0; i < count; i++)
    for (let j = 1; j < q.length; j++) poly[i + j] -= q[j] * poly[i];
  const rem = Math.max(...poly.slice(count).map(Math.abs));
  return rem < 4e-12 * Math.max(...p.map(Math.abs))
    ? poly.slice(0, count)
    : null;
}
// Simultaneous Aberth corrections keep nearby roots separate. Try a second
// seed phase if symmetry traps a conjugate pair near the real axis.
function iterate(p) {
  const n = p.length - 1,
    d = derivative(p);
  for (const offset of [0.33, 0.71]) {
    let roots = Array.from({ length: n }, (_, i) => {
      const a = ((i + offset) * 2 * Math.PI) / n;
      return [1.2 * Math.cos(a), 1.2 * Math.sin(a)];
    });
    for (let round = 0; round < 180; round++) {
      let moving = false;
      roots = roots.map((z, i) => {
        let repulse = [0, 0];
        for (let j = 0; j < n; j++)
          if (i !== j)
            repulse = plus(repulse, divide([1, 0], minus(z, roots[j])));
        const f = value(p, z);
        const shift = divide(f, minus(value(d, z), times(f, repulse)));
        if (norm(shift) > 4e-14 * Math.max(norm(z), 1e-12)) moving = true;
        return minus(z, shift);
      });
      if (!moving || roots.some((z) => !Number.isFinite(norm(z)))) break;
    }
    if (roots.every((z) => error(p, z) < 1e-10)) return roots;
  }
  throw Error(
    "Roots did not converge reliably. Try rescaling the coefficients.",
  );
}
function rootsOf(p) {
  const n = p.length - 1;
  if (!n) return [];
  if (p[n] === 0) return [[0, 0], ...rootsOf(p.slice(0, -1))];
  if (n === 1) return [[-p[1] / p[0], 0]];
  if (n === 2) return quadratic(p);
  // A repeated zero is also a zero of the derivative. Deflate it using a
  // real linear or conjugate-pair factor before iterating on simple roots.
  for (const critical of rootsOf(derivative(p))) {
    const z =
      Math.abs(critical[1]) < 1e-12 * Math.abs(critical[0])
        ? [critical[0], 0]
        : critical;
    const [re, im] = z;
    if (im < 0 || error(p, z) > 2e-14) continue;
    const real = im === 0;
    const factor = real ? [1, -re] : [1, -2 * re, re * re + im * im];
    if (n < 2 * (factor.length - 1)) continue;
    const once = quotient(p, factor),
      twice = once && quotient(once, factor);
    if (!twice) continue;
    const pair = real ? [z] : [z, [re, -im]];
    return [...pair, ...pair, ...rootsOf(twice)];
  }
  return iterate(p);
}

export function polynomial(coefficients) {
  const n = coefficients.length - 1;
  if (
    n < 1 ||
    n > 8 ||
    !coefficients.every(Number.isFinite) ||
    !coefficients[0]
  )
    throw Error("Use degree 1–8 and a nonzero leading coefficient.");
  const lead = coefficients[0];
  const ratios = coefficients.map((a) => a / lead);
  const scale =
    Math.max(...ratios.slice(1).map((a, i) => Math.abs(a) ** (1 / (i + 1)))) ||
    1;
  const p = ratios.map((a, i) => a / scale ** i);
  if (!p.every(Number.isFinite) || p.some((a, i) => !a && coefficients[i]))
    throw Error("Rescale the coefficients first.");
  const roots = rootsOf(p).map(([x, y]) => [
    x,
    Math.abs(y) < 1e-12 * Math.abs(x) ? 0 : y,
  ]);
  // Verify the entire factorization as well as the individual residuals.
  let factors = [[1, 0]];
  for (const z of roots) {
    factors = Array.from({ length: factors.length + 1 }, (_, i) =>
      minus(factors[i] || [0, 0], times(z, factors[i - 1] || [0, 0])),
    );
  }
  if (
    roots.length !== n ||
    roots.some(
      (z) => !(error(p, z) < 1e-7) || !Number.isFinite(norm(z) * scale),
    ) ||
    factors.some((v, i) => !(norm(minus(v, [p[i], 0])) < 1e-7))
  )
    throw Error(
      "These roots are too close or too far apart to resolve reliably.",
    );
  return roots
    .map(([x, y]) => [x * scale || 0, y * scale || 0])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}

export const units = {
  Length: {
    mm: 0.001,
    cm: 0.01,
    m: 1,
    km: 1000,
    in: 0.0254,
    ft: 0.3048,
    yd: 0.9144,
    mi: 1609.344,
  },
  Area: {
    "cm²": 0.0001,
    "m²": 1,
    "km²": 1e6,
    "ft²": 0.3048 ** 2,
    "in²": 0.0254 ** 2,
    acre: 0.3048 ** 2 * 43560,
  },
  Mass: { mg: 0.000001, g: 0.001, kg: 1, lb: 0.45359237, oz: 0.45359237 / 16 },
  Time: { ms: 0.001, s: 1, min: 60, h: 3600, day: 86400, week: 604800 },
  Speed: {
    "m/s": 1,
    "km/h": 1000 / 3600,
    mph: 1609.344 / 3600,
    "ft/s": 0.3048,
  },
  Angle: { deg: Math.PI / 180, rad: 1, turn: 2 * Math.PI },
  Temperature: { "°C": 1, "°F": 5 / 9, K: 1 },
};
export function convert(value, category, from, to) {
  const factors = units[category],
    offset =
      category === "Temperature" ? { "°C": 0, "°F": -32, K: -273.15 } : {};
  if (
    !Number.isFinite(value) ||
    !factors ||
    !Object.hasOwn(factors, from) ||
    !Object.hasOwn(factors, to)
  )
    throw Error("Choose matching units.");
  const converted =
    ((value + (offset[from] || 0)) * factors[from]) / factors[to] -
    (offset[to] || 0);
  if (!Number.isFinite(converted))
    throw Error("Result outside the numeric range.");
  return converted;
}
