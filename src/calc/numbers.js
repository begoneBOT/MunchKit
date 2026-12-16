// Scalar math only. A complex result is a plain pair. Real results stay
// numbers so graphs and statistical tools use the fast path.
export const pair = (re, im = 0) =>
  !Number.isFinite(re) || !Number.isFinite(im)
    ? NaN
    : im === 0
      ? re
      : { re, im };
export const real = (z) => (typeof z === "number" ? z : z?.re);
export const imag = (z) => (typeof z === "number" ? 0 : z?.im);
export const valid = (z) =>
  Number.isFinite(real(z)) && Number.isFinite(imag(z));
export const magnitude = (z) =>
  typeof z === "number" ? Math.abs(z) : Math.hypot(z.re, z.im);
export const plus = (a, b) =>
  typeof a === "number" && typeof b === "number"
    ? a + b
    : pair(real(a) + real(b), imag(a) + imag(b));
export const negate = (a) => (typeof a === "number" ? -a : pair(-a.re, -a.im));
export function times(a, b) {
  if (typeof a === "number" && typeof b === "number") return a * b;
  return pair(
    real(a) * real(b) - imag(a) * imag(b),
    real(a) * imag(b) + imag(a) * real(b),
  );
}
export function divide(a, b) {
  if (typeof b === "number")
    return b === 0 || !Number.isFinite(b)
      ? NaN
      : typeof a === "number"
        ? a / b
        : pair(a.re / b, a.im / b);
  // Each Smith division sum can reach twice the largest component. Keep
  // the ratio unchanged when an intermediate would overflow.
  const scale =
    Math.max(
      Math.abs(real(a)),
      Math.abs(imag(a)),
      Math.abs(b.re),
      Math.abs(b.im),
    ) >
    Number.MAX_VALUE / 2
      ? 0.5
      : 1;
  const c = b.re * scale,
    d = b.im * scale,
    u = real(a) * scale,
    v = imag(a) * scale;
  if (Math.abs(c) >= Math.abs(d)) {
    const r = d / c,
      s = c + d * r;
    return pair((u + v * r) / s, (v - u * r) / s);
  }
  const r = c / d,
    s = d + c * r;
  return pair((u * r + v) / s, (v * r - u) / s);
}
export const arg = (z) => Math.atan2(imag(z), real(z));
const sine = [
  0,
  Math.sin(Math.PI / 12),
  0.5,
  Math.SQRT1_2,
  Math.sqrt(3) / 2,
  Math.cos(Math.PI / 12),
  1,
];
// Only snap angles constructed from exact multiples. Near-zero inputs can
// be meaningful, especially after multiplying a phasor by a large radius.
export function trigValue(x, cosine = false, degrees = false) {
  if (degrees) x %= 360;
  const n = Math.round(x / (degrees ? 15 : Math.PI / 12));
  if (
    Math.abs(n) <= 1e9 &&
    (degrees
      ? n * 15 === x
      : n * (Math.PI / 12) === x ||
        (n * Math.PI) / 12 === x ||
        (n / 12) * Math.PI === x)
  ) {
    // A quarter-turn is six steps. Reflect into the first quadrant so
    // complementary angles and diagonal sine/cosine values agree exactly.
    const phase = ((n % 24) + (cosine ? 30 : 24)) % 24;
    const offset = phase % 12;
    const value = sine[Math.min(offset, 12 - offset)];
    return phase > 12 ? -value : value;
  }
  const radians = degrees ? x * (Math.PI / 180) : x;
  return cosine ? Math.cos(radians) : Math.sin(radians);
}
export function polar(r, rad) {
  return pair(r * trigValue(rad, true), r * trigValue(rad));
}
export function logarithm(z) {
  const a = Math.abs(real(z)),
    b = Math.abs(imag(z));
  const big = Math.max(a, b),
    small = Math.min(a, b);
  if (!big) return NaN;
  return pair(Math.log(big) + 0.5 * Math.log1p((small / big) ** 2), arg(z));
}
export const exponential = (z) => polar(Math.exp(real(z)), imag(z));
export function powerOf(a, b, complex) {
  if (!valid(a) || !valid(b)) return NaN;
  if (
    typeof a === "number" &&
    typeof b === "number" &&
    (a >= 0 || Number.isInteger(b) || !complex)
  )
    return a === 0 && b < 0 ? NaN : a ** b;
  if (Number.isInteger(b) && Math.abs(b) <= 1000000) {
    let pow = Math.abs(b),
      n = 1,
      v = a;
    while (pow) {
      if (pow % 2) n = times(n, v);
      pow = Math.floor(pow / 2);
      if (pow) v = times(v, v);
    }
    return b < 0 ? divide(1, n) : n;
  }
  if (a === 0) return NaN;
  return exponential(times(b, logarithm(a)));
}
export function complexSine(z, cos = false) {
  const a = real(z),
    b = imag(z);
  return cos
    ? pair(trigValue(a, true) * Math.cosh(b), -trigValue(a) * Math.sinh(b))
    : pair(trigValue(a) * Math.cosh(b), trigValue(a, true) * Math.sinh(b));
}

// Store non-overlapping partial sums. Each addition keeps its exact low
// residual so nested cancellation can recover more than one lost term.
// Inputs are bounded by the expression length or the sequence term limit.
export function aggregate(values, mean = false) {
  const divisor = mean ? values.length : 1;
  function part(component) {
    function total(scale) {
      const partials = [];
      for (const value of values) {
        let x = component(value) / scale,
          count = 0;
        for (let y of partials) {
          if (Math.abs(x) < Math.abs(y)) [x, y] = [y, x];
          const high = x + y;
          if (!Number.isFinite(high)) return NaN;
          const low = y - (high - x);
          if (low) partials[count++] = low;
          x = high;
        }
        partials.length = count;
        if (x !== 0) partials.push(x);
      }
      return partials.reduce((a, b) => a + b, 0);
    }
    const sum = total(1);
    if (Number.isFinite(sum)) return sum / divisor;
    const scale = 2 ** Math.ceil(Math.log2(values.length));
    return total(scale) * (scale / divisor);
  }
  return pair(
    part(real),
    values.some((v) => typeof v !== "number") ? part(imag) : 0,
  );
}
function shift(n, places) {
  const [m, e = 0] = String(n).split("e");
  return Number(m + "e" + (+e + places));
}
export function decimalRound(n, places = 0) {
  if (!Number.isInteger(places) || Math.abs(places) > 14) return NaN;
  const moved = shift(Math.abs(n), places);
  if (!Number.isFinite(moved)) return n;
  return Math.sign(n) * shift(Math.round(moved), -places);
}
export function formatNumber(n) {
  if (!Number.isFinite(n)) return "—";
  const rounded = +n.toPrecision(12);
  return String(
    Number.isSafeInteger(n) || !Number.isFinite(rounded) ? n : rounded,
  );
}
export function fraction(n, limit = 10000) {
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) return null;
  if (Number.isInteger(n)) return String(n);
  let a = 0,
    b = 1,
    c = 1,
    d = 0,
    x = Math.abs(n);
  for (let i = 0; i < 40; i++) {
    const k = Math.floor(x),
      p = k * c + a,
      q = k * d + b;
    if (q > limit || !Number.isSafeInteger(p)) break;
    if (
      Math.abs(p / q - Math.abs(n)) <=
        Math.min(1e-9, 1e-12 * Math.max(1, Math.abs(n))) &&
      p !== 0
    )
      return (n < 0 ? "-" : "") + p + (q === 1 ? "" : "/" + q);
    [a, b, c, d] = [c, d, p, q];
    if (x === k) break;
    x = 1 / (x - k);
  }
  return null;
}
export function display(
  value,
  { style = "Normal", places = -1, complex = "Real", degrees = false } = {},
) {
  function part(n) {
    if (!Number.isFinite(n)) return "—";
    if (style === "Fraction") return fraction(n) || formatNumber(n);
    if (style === "Sci" || style === "Eng") {
      const group = style === "Sci" ? 1 : 3;
      const order = Number(n.toExponential().split("e")[1]);
      let exponent = Math.floor(order / group) * group;
      const raw = shift(n, -exponent);
      let mantissa =
        places < 0 ? Number(formatNumber(raw)) : decimalRound(raw, places);
      if (Math.abs(mantissa) >= 10 ** group) {
        mantissa = Math.sign(mantissa);
        exponent += group;
      }
      return (
        (places < 0 ? formatNumber(mantissa) : mantissa.toFixed(places)) +
        "E" +
        exponent
      );
    }
    return places < 0
      ? formatNumber(n)
      : decimalRound(n, places).toFixed(places);
  }
  if (!valid(value)) return "—";
  if (typeof value === "number") return part(value);
  if (complex === "Polar")
    return (
      part(magnitude(value)) +
      " ∠ " +
      part(arg(value) * (degrees ? 180 / Math.PI : 1)) +
      (degrees ? "°" : " rad")
    );
  const r = value.re,
    i = value.im;
  const coeff = Math.abs(i) === 1 ? "" : part(Math.abs(i));
  return (
    (r === 0 ? "" : part(r)) +
    (r === 0 ? (i < 0 ? "−" : "") : i < 0 ? " − " : " + ") +
    coeff +
    "i"
  );
}
export function gcd(x, y) {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return NaN;
  x = Math.abs(x);
  y = Math.abs(y);
  while (y) [x, y] = [y, x % y];
  return x;
}
export function arrangements(n, r, order = false) {
  if (!Number.isSafeInteger(n) || !Number.isInteger(r) || r < 0 || n < r)
    return NaN;
  if (!order) r = Math.min(r, n - r);
  if (r > 1024) return NaN;
  let v = 1;
  for (let i = 1; i <= r; i++) {
    if (order) v *= n - i + 1;
    else {
      // Cancel common factors before multiplication to retain safe integers
      // and avoid intermediate overflow for large binomial coefficients.
      const factor = n - r + i,
        common = gcd(factor, i);
      v = (v / (i / common)) * (factor / common);
    }
    if (!Number.isFinite(v)) return NaN;
  }
  return Math.round(v);
}
