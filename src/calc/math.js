// Parse bounded expressions into reusable numeric closures. Never evaluate text
// as JS. Variable bindings and allowed function calls are explicit, including
// the short-lived independent variable used for plotting and calculus.
import {
  pair,
  real,
  imag,
  valid,
  magnitude,
  plus,
  negate,
  times,
  divide,
  arg,
  polar,
  logarithm,
  exponential,
  powerOf,
  complexSine,
  trigValue,
  aggregate,
  decimalRound,
  gcd,
  arrangements,
} from "./numbers.js";
export { formatNumber } from "./numbers.js";
const fail = (message) => {
  throw Error(message);
};
function factorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}
function operations(angle, complex) {
  const trig = (x, cos = false) =>
    typeof x === "number"
      ? trigValue(x, cos, angle !== 1)
      : complexSine(times(x, angle), cos);
  const ln = (x) =>
    x === 0
      ? NaN
      : typeof x === "number" && (x > 0 || !complex)
        ? Math.log(x)
        : logarithm(x);
  const log = (x, base = 10) =>
    typeof x === "number" && x > 0 && base === 10
      ? Math.log10(x)
      : divide(ln(x), ln(base));
  const exact = (a, b) => real(a) === real(b) && imag(a) === imag(b);
  const mod = (a, b) => (b ? a - b * Math.floor(a / b) : NaN);
  const root = (n, x) =>
    !Number.isFinite(n) || n === 0
      ? NaN
      : typeof x === "number" && x < 0 && Math.abs(n % 2) === 1
        ? -((-x) ** (1 / n))
        : powerOf(x, 1 / n, complex);
  return {
    sin: [1, trig],
    cos: [1, (x) => trig(x, true)],
    tan: [
      1,
      (x) => {
        const c = trig(x, true);
        return divide(trig(x), c);
      },
    ],
    asin: [1, (x) => Math.asin(x) / angle],
    acos: [1, (x) => Math.acos(x) / angle],
    atan: [1, (x) => Math.atan(x) / angle],
    atan2: [2, (y, x) => Math.atan2(y, x) / angle],
    sinh: [1, Math.sinh],
    cosh: [1, Math.cosh],
    tanh: [1, Math.tanh],
    asinh: [1, Math.asinh],
    acosh: [1, Math.acosh],
    atanh: [1, Math.atanh],
    sqrt: [
      1,
      (x) =>
        typeof x === "number" && x >= 0
          ? Math.sqrt(x)
          : powerOf(x, 0.5, complex),
    ],
    cbrt: [1, Math.cbrt],
    root: [2, root],
    ln: [1, ln],
    log: [1, log, 2],
    logbase: [2, log],
    abs: [1, magnitude],
    exp: [1, (x) => (typeof x === "number" ? Math.exp(x) : exponential(x))],
    floor: [1, Math.floor],
    int: [1, Math.floor],
    ceil: [1, Math.ceil],
    ipart: [1, Math.trunc],
    fpart: [1, (x) => x - Math.trunc(x)],
    round: [1, decimalRound, 2],
    sign: [1, Math.sign],
    min: [1, Math.min, 64],
    max: [1, Math.max, 64],
    mean: [1, (...v) => aggregate(v, true), 64],
    sum: [1, (...v) => aggregate(v), 64],
    gcd: [2, gcd],
    lcm: [
      2,
      (a, b) =>
        Number.isSafeInteger(a) && Number.isSafeInteger(b)
          ? a && b
            ? Math.abs((a / gcd(a, b)) * b)
            : 0
          : NaN,
    ],
    mod: [2, mod],
    remainder: [2, (a, b) => a % b],
    npr: [2, (n, r) => arrangements(n, r, true)],
    ncr: [2, arrangements],
    rand: [0, Math.random],
    randint: [
      2,
      (a, b) =>
        Number.isSafeInteger(a) && Number.isSafeInteger(b) && b >= a
          ? Math.floor(Math.random() * (b - a + 1)) + a
          : NaN,
    ],
    real: [1, real],
    imag: [1, imag],
    conj: [1, (x) => pair(real(x), -imag(x))],
    angle: [1, (x) => arg(x) / angle],
    polar: [2, (r, t) => (complex ? polar(r, t * angle) : NaN)],
    rx: [2, (r, t) => r * trig(t, true)],
    ry: [2, (r, t) => r * trig(t)],
    pr: [2, Math.hypot],
    pt: [2, (x, y) => Math.atan2(y, x) / angle],
    rad: [1, (x) => (x * Math.PI) / 180],
    deg: [1, (x) => (x * 180) / Math.PI],
    eq: [2, (a, b) => +exact(a, b)],
    ne: [2, (a, b) => +!exact(a, b)],
    not: [1, (x) => +(x === 0)],
    and: [2, (a, b) => +(a !== 0 && b !== 0)],
    or: [2, (a, b) => +(a !== 0 || b !== 0)],
    xor: [2, (a, b) => +((a === 0) !== (b === 0))],
  };
}
const tables = [1, Math.PI / 180].map((angle) => [
  operations(angle, false),
  operations(angle, true),
]);
// Pass pairs only to operations explicitly implemented over complex scalars.
// Real-only Math calls and distribution functions should never coerce them.
const pairInputs = new Set([
  "sin",
  "cos",
  "tan",
  "sqrt",
  "root",
  "ln",
  "log",
  "logbase",
  "abs",
  "exp",
  "sum",
  "mean",
  "real",
  "imag",
  "conj",
  "angle",
  "eq",
  "ne",
  "not",
  "and",
  "or",
  "xor",
]);
export function compile(
  text,
  {
    degrees = false,
    ans = 0,
    variable = true,
    variables = {},
    complex = false,
    comparison = false,
    functions = {},
    column,
  } = {},
) {
  if (typeof text !== "string" || text.length > 256)
    fail("Use an expression of up to 256 characters.");
  const angle = degrees ? Math.PI / 180 : 1;
  const funcs = tables[+!!degrees][+!!complex];
  const symbol = variable === true ? "x" : variable;
  const source = text
    .toLowerCase()
    .replace(/[−–]/g, "-")
    .replace(/[×·]/g, "*")
    .replace(/÷/g, "/")
    .replace(/π/g, " pi ")
    .replace(/θ/g, " theta ")
    .replace(/(sin|cos|tan)⁻¹/g, "a$1")
    .replace(/³√/g, "cbrt")
    .replace(/√/g, "sqrt")
    .replace(/≠/g, "!=")
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=");
  const tokens =
    source.match(
      /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|atan2|y(?:10|[1-9])(?=\s*\()|⁻¹|[a-z]+|[!<>=]=|\S/g,
    ) || [];
  if (!tokens.length) fail("Enter an expression.");
  let i = 0,
    inLiteral = false;
  function vector(data) {
    if (inLiteral) fail("List entries must be single numbers.");
    if (!column)
      fail("Use one number here. Store a list or matrix separately.");
    return column(data);
  }
  const eat = (t) => tokens[i] === t && ++i;
  function group() {
    const expr = compare();
    if (!eat(")")) fail("Missing closing parenthesis.");
    return expr;
  }
  function atom() {
    if (eat("(")) return group();
    const t = tokens[i++];
    if (column && t === "l" && /^[1-6]$/.test(tokens[i]))
      return vector(+tokens[i++]);
    if (column && t === "{") {
      if (inLiteral) fail("Use a single list of numbers.");
      inLiteral = true;
      const items = [];
      do {
        const value = compare()();
        if (!Number.isFinite(value))
          fail("Enter finite real numbers in the list.");
        items.push(value);
      } while (eat(","));
      if (!eat("}")) fail("Missing closing brace.");
      inLiteral = false;
      return vector(items);
    }
    if (t === "ℯ") return () => Math.E;
    if (t === "ⅈ" && complex) return () => pair(0, 1);
    if (t && t === symbol) return (x) => x;
    if (
      t &&
      Object.hasOwn(variables, t) &&
      (/^[a-z]$/.test(t) || t === "theta")
    ) {
      const n = variables[t];
      if (!valid(n)) fail("Store a finite number first.");
      return () => n;
    }
    if (t === "pi") return () => Math.PI;
    if (t === "e") return () => Math.E;
    if (t === "i" && complex) return () => pair(0, 1);
    if (t === "ans") return Array.isArray(ans) ? vector(ans) : () => ans;
    if (t === "piecewise") {
      if (!eat("(")) fail("Use piecewise(value, condition, …).");
      const pieces = [];
      if (!eat(")")) {
        do {
          pieces.push(compare());
        } while (eat(","));
        if (!eat(")")) fail("Missing closing parenthesis.");
      }
      if (pieces.length < 2 || pieces.length > 21)
        fail(
          "Use 1 to 10 value and condition pairs, then an optional fallback.",
        );
      // Choose a branch first. A square root outside the selected interval
      // must never invalidate a different piece or call a nested function.
      const choose = (x) => {
        for (let k = 1; k < pieces.length; k += 2) {
          const test = pieces[k](x);
          if (!Number.isFinite(test)) return -1;
          if (test !== 0) return (k - 1) / 2;
        }
        return pieces.length % 2 ? (pieces.length - 1) / 2 : -1;
      };
      const result = (x) => {
        const index = choose(x);
        return index < 0 ? NaN : pieces[2 * index](x);
      };
      result.branch = choose;
      return result;
    }
    if (t && (Object.hasOwn(funcs, t) || Object.hasOwn(functions, t))) {
      if (!eat("(")) fail("Use parentheses after " + t + ".");
      const custom = Object.hasOwn(functions, t);
      const [min, fn, max = min] = custom ? functions[t] : funcs[t];
      const accepts = !custom && pairInputs.has(t) ? valid : Number.isFinite;
      const args = [];
      if (!eat(")")) {
        do {
          args.push(compare());
        } while (eat(","));
        if (!eat(")")) fail("Missing closing parenthesis.");
      }
      if (args.length < min || args.length > max)
        fail(t + " needs " + min + (max !== min ? "–" + max : "") + " inputs.");
      if (args.length === 1) {
        const f = args[0];
        return (x) => {
          const v = f(x);
          return accepts(v) ? fn(v) : NaN;
        };
      }
      return (x) => {
        const values = args.map((a) => a(x));
        return values.every(accepts) ? fn(...values) : NaN;
      };
    }
    if (t && Number.isFinite(Number(t))) {
      const n = Number(t);
      return () => n;
    }
    if (t === "i" || t === "ⅈ")
      fail("Choose a+bi or Polar in Mode for imaginary numbers.");
    if (t === "x") fail("Use Y= to graph x, or store a value in X first.");
    if (t && /^[a-z]$/.test(t))
      fail("Store a value in " + t.toUpperCase() + " with STO→ first.");
    fail(t ? "Unexpected input: " + t : "Complete the expression.");
  }
  function postfix() {
    let a = atom();
    while (["!", "%", "°", "ʳ", "²", "³", "⁻¹"].includes(tokens[i])) {
      const f = a,
        t = tokens[i++];
      if (t === "!") a = (x) => factorial(f(x));
      else if (t === "%") a = (x) => divide(f(x), 100);
      else if (t === "°" || t === "ʳ")
        a = (x) => times(f(x), (t === "°" ? Math.PI / 180 : 1) / angle);
      else {
        const exponent = t === "²" ? 2 : t === "³" ? 3 : -1;
        a = (x) => powerOf(f(x), exponent, complex);
      }
    }
    return a;
  }
  function power() {
    if (eat("-")) {
      const a = power();
      return (x) => negate(a(x));
    }
    if (eat("+")) return power();
    const a = postfix();
    if (!eat("^")) return a;
    const b = power();
    return (x) => powerOf(a(x), b(x), complex);
  }
  function product() {
    let value = power();
    while (i < tokens.length) {
      const quotient = eat("/");
      if (!quotient && !eat("*") && !/^[a-z(ℯⅈ]/.test(tokens[i])) break;
      const a = value,
        b = power();
      value = quotient ? (x) => divide(a(x), b(x)) : (x) => times(a(x), b(x));
    }
    return value;
  }
  function sum() {
    const first = product();
    if (tokens[i] !== "+" && tokens[i] !== "-") return first;
    const terms = [first];
    while (tokens[i] === "+" || tokens[i] === "-") {
      const sub = tokens[i++] === "-",
        b = product();
      terms.push(sub ? (x) => negate(b(x)) : b);
    }
    if (terms.length === 2) return (x) => plus(first(x), terms[1](x));
    return (x) => aggregate(terms.map((fn) => fn(x)));
  }
  function compare() {
    const first = sum();
    if (!comparison) return first;
    const tests = [];
    while (["=", "==", "!=", "<", ">", ">=", "<="].includes(tokens[i])) {
      tests.push([tokens[i++], sum()]);
    }
    if (!tests.length) return first;
    // A < B < C means both comparisons, with B evaluated only once.
    return (x) => {
      let l = first(x);
      for (const [op, b] of tests) {
        const r = b(x);
        if (!valid(l) || !valid(r)) return NaN;
        if (op === "!=" || op === "=" || op === "==") {
          if (!funcs[op === "!=" ? "ne" : "eq"][1](l, r)) return 0;
        } else {
          if (typeof l !== "number" || typeof r !== "number") return NaN;
          if (
            !(op === "<"
              ? l < r
              : op === ">"
                ? l > r
                : op === "<="
                  ? l <= r
                  : l >= r)
          )
            return 0;
        }
        l = r;
      }
      return 1;
    };
  }
  const calculate = compare();
  if (i !== tokens.length) fail("Check the operator near " + tokens[i] + ".");
  const fn = (x = 0) => {
    const n = calculate(x);
    return valid(n) && (complex || typeof n === "number") ? n : NaN;
  };
  if (calculate.branch) fn.branch = calculate.branch;
  return fn;
}

export function plotPath(fn, { cx, cy, radius }) {
  let path = "",
    last = null;
  for (let u = 0; u <= 720; u++) {
    const y = fn(cx + ((u - 360) * radius) / 360);
    const v = 210 - ((y - cy) * 360) / radius;
    if (!Number.isFinite(v) || v < -500 || v > 920) {
      last = null;
      continue;
    }
    // Check a midpoint on steep jumps to avoid connecting across poles.
    if (last !== null && Math.abs(last - v) > 100) {
      const mid =
        210 - ((fn(cx + ((u - 360.5) * radius) / 360) - cy) * 360) / radius;
      if (!Number.isFinite(mid) || Math.abs(mid - (last + v) / 2) > 25)
        last = null;
    }
    path += (last === null ? "M" : "L") + u + "," + v.toFixed(2);
    last = v;
  }
  return path;
}
