// Bounded arithmetic grammar. No source evaluation or access to names outside
// this list. Compile once, then reuse the same evaluator for each graph point.
export const formatNumber = (n) =>
  Number.isFinite(n) ? String(+n.toPrecision(12)) : "—";
const fail = (message) => {
  throw Error(message);
};
function factorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}
export function compile(
  text,
  { degrees = false, ans = 0, variable = true } = {},
) {
  if (typeof text !== "string" || text.length > 256)
    fail("Use an expression of up to 256 characters.");
  const angle = degrees ? Math.PI / 180 : 1;
  const funcs = new Map(
    Object.entries({
      sin: (x) => Math.sin(x * angle),
      cos: (x) => Math.cos(x * angle),
      tan: (x) =>
        Math.abs(Math.cos(x * angle)) < 1e-14 ? NaN : Math.tan(x * angle),
      asin: (x) => Math.asin(x) / angle,
      acos: (x) => Math.acos(x) / angle,
      atan: (x) => Math.atan(x) / angle,
      sqrt: Math.sqrt,
      cbrt: Math.cbrt,
      ln: Math.log,
      log: Math.log10,
      abs: Math.abs,
      exp: Math.exp,
      floor: Math.floor,
      ceil: Math.ceil,
      round: Math.round,
    }),
  );
  const source = text
    .toLowerCase()
    .replace(/[−–]/g, "-")
    .replace(/×|·/g, "*")
    .replace(/÷/g, "/")
    .replace(/π/g, " pi ")
    .replace(/²/g, "^2")
    .replace(/√/g, "sqrt");
  const tokens =
    source.match(/(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?|[a-z]+|\S/g) || [];
  if (!tokens.length) fail("Enter an expression.");
  let i = 0;
  const eat = (s) => tokens[i] === s && ++i;
  function group() {
    const inside = sum();
    if (!eat(")")) fail("Missing closing parenthesis.");
    return inside;
  }
  function atom() {
    if (eat("(")) return group();
    const t = tokens[i++];
    if (t === "x")
      return variable ? (x) => x : fail("Use Y= to plot an expression with x.");
    if (t === "pi") return () => Math.PI;
    if (t === "e") return () => Math.E;
    if (t === "ans") return () => ans;
    if (funcs.has(t)) {
      if (!eat("(")) fail("Use parentheses after " + t + ".");
      const value = group(),
        fn = funcs.get(t);
      return (x) => fn(value(x));
    }
    if (t && Number.isFinite(Number(t))) {
      const n = Number(t);
      return () => n;
    }
    fail(t ? "Unexpected input: " + t : "Complete the expression.");
  }
  function postfix() {
    let a = atom();
    while (tokens[i] === "!" || tokens[i] === "%") {
      const before = a;
      a = eat("!")
        ? (x) => factorial(before(x))
        : (i++, (x) => before(x) / 100);
    }
    return a;
  }
  function power() {
    if (eat("-")) {
      const a = power();
      return (x) => -a(x);
    }
    if (eat("+")) return power();
    const a = postfix();
    if (!eat("^")) return a;
    const b = power();
    return (x) => {
      const base = a(x),
        exponent = b(x);
      return Number.isFinite(base) && Number.isFinite(exponent)
        ? base ** exponent
        : NaN;
    };
  }
  function product() {
    let value = power();
    while (i < tokens.length) {
      const divide = eat("/");
      if (!divide && !eat("*") && !/^[a-z(]/.test(tokens[i])) break;
      const a = value,
        b = power();
      value = divide
        ? (x) => {
            const d = b(x);
            return d === 0 ? NaN : a(x) / d;
          }
        : (x) => a(x) * b(x);
    }
    return value;
  }
  function sum() {
    let value = product();
    while (tokens[i] === "+" || tokens[i] === "-") {
      const sub = tokens[i++] === "-",
        a = value,
        b = product();
      value = sub ? (x) => a(x) - b(x) : (x) => a(x) + b(x);
    }
    return value;
  }
  const calculate = sum();
  if (i !== tokens.length) fail("Check the operator near " + tokens[i] + ".");
  return (x = 0) => {
    const n = calculate(x);
    return Number.isFinite(n) ? n : NaN;
  };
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
