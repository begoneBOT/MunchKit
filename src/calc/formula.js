import { withYVars } from "./yvars.js";
import { compile } from "./math.js";
import { aggregate, display, valid } from "./numbers.js";
import { derivative, integral, zeros, extremum } from "./plot-numeric.js";
import { summary } from "./data-stats.js";
import { distribution, distributionFields } from "./data-prob.js";
import { matrixOperation } from "./data-matrix.js";

const check = (ok, message) => {
  if (!ok) throw Error(message);
};
export const variableKey = (name) => name.toLowerCase().replace(/^θ$/, "theta");
export function argsOf(text) {
  const fields = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ("({[".includes(c)) depth++;
    if (")}]".includes(c)) depth--;
    if (depth === 0 && c === ",") {
      fields.push(text.slice(start, i).trim());
      start = i + 1;
    }
    check(depth >= 0, "Check the parentheses.");
  }
  check(!depth, "Check the parentheses.");
  fields.push(text.slice(start).trim());
  return fields;
}
const functions = Object.fromEntries(
  Object.entries(distributionFields).map(([k, fields]) => {
    const n = fields.length,
      base = k.startsWith("normal") || k === "invNorm" ? n - 2 : n;
    return [
      k.toLowerCase().replace("χ²", "chi"),
      [
        base,
        (...args) =>
          distribution(
            k,
            args.concat(fields.slice(args.length).map((f) => f[1])),
          ),
        n,
      ],
    ];
  }),
);
export function optionsOf(s, variable = false, text = "") {
  return withYVars(text, s, {
    variable,
    variables: s.variables,
    degrees: s.degrees,
    ans: s.ans,
    comparison: true,
    complex: !variable && s.complex !== "Real",
    functions,
  });
}
export function numberOf(input, s) {
  const value = compile(input, optionsOf(s, false, input))();
  check(Number.isFinite(value), "Enter a finite real number.");
  return value;
}
export function equationSides(input) {
  const sides = [];
  let depth = 0,
    start = 0;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "=" && !depth) {
      check(
        !/[!<>]/.test(input[i - 1]),
        "Use = to separate the two sides of the equation.",
      );
      sides.push(input.slice(start, i));
      start = i + 1;
    }
  }
  sides.push(input.slice(start));
  check(
    sides.length < 3 && sides.every((t) => t.trim()),
    "Enter one equation or an expression equal to zero.",
  );
  return sides;
}
export function equation(input, s, name = "x") {
  const sides = equationSides(input);
  const options = optionsOf(s, name, input);
  const a = compile(sides[0], options);
  if (sides.length === 1) return a;
  const b = compile(sides[1], options);
  return (x) => a(x) - b(x);
}
function resolveListNames(text, s) {
  return text.replace(/∟([a-z][a-z0-9]*)/gi, (_, label) => {
    const i = s.listNames?.indexOf(label.toUpperCase());
    check(
      i >= 0,
      "Name a list " + label.toUpperCase() + " in the list editor first.",
    );
    return "L" + (i + 1);
  });
}
function matrixExpression(text, s) {
  const matrix = (key) => {
    if (key.toLowerCase() === "ans") {
      check(Array.isArray(s.ans?.[0]), "Ans is not a matrix.");
      return s.ans;
    }
    const a = s.matrices[key[1].toUpperCase()];
    check(a, "Enter matrix " + key.toUpperCase() + " first.");
    return a;
  };
  const m = text.match(
    /^(?:([a-z]+)\(\s*)?(\[[a-j]\]|ans)\s*(?:(⁻¹|\^[-−]1|\^\([-−]1\))|([+\-−*×])\s*(\[[a-j]\]|ans))?\s*(\))?$/i,
  );
  if (m) {
    const [, op, k, inverse, sign, k2, end] = m,
      mat = matrix(k);
    if (op) {
      check(
        end &&
          !sign &&
          !inverse &&
          /^(?:det|ref|rref|transpose|inverse)$/i.test(op),
        "Try det([A]) or rref([A]).",
      );
      return matrixOperation(op.toLowerCase(), mat);
    }
    check(!end, "Check the parentheses.");
    if (sign)
      return matrixOperation(
        sign === "+" ? "add" : /[*×]/.test(sign) ? "multiply" : "subtract",
        mat,
        matrix(k2),
      );
    return inverse ? matrixOperation("inverse", mat) : mat;
  }
  const power = text.match(/^(\[[a-j]\]|ans)\s*(²|³|\^\s*[-−+]?\d+)$/i);
  if (power)
    return matrixOperation(
      "power",
      matrix(power[1]),
      null,
      power[2] === "²" ? 2 : power[2] === "³" ? 3 : power[2].slice(1).trim(),
    );
  const scaled = text.match(/^(\[[a-j]\]|ans)\s*([*×÷/])\s*(.+)$/i);
  const left = !scaled && text.match(/^(.+?)\s*[*×]\s*(\[[a-j]\]|ans)$/i);
  if (scaled || left) {
    const scalar = (scaled ? scaled[3] : left[1]).trim();
    check(
      /^[-−+]?(?:\d*\.?\d+(?:e[-−+]?\d+)?|[a-zθ]|ans|π|\([^()]+\))$/i.test(
        scalar,
      ),
      "Use a single scale factor or enclose it in parentheses.",
    );
    const n = numberOf(scalar, s);
    return matrixOperation(
      "scale",
      matrix(scaled ? scaled[1] : left[2]),
      null,
      scaled && /[÷/]/.test(scaled[2]) ? 1 / n : n,
    );
  }
  throw Error("Use a matrix operation such as det(Ans), Ans×2 or Ans+[A].");
}
function calculate(text, s) {
  const val = (t) => numberOf(t, s);
  if (
    text.includes("[") ||
    (Array.isArray(s.ans?.[0]) && /\bans\b/i.test(text))
  )
    return matrixExpression(text, s);
  const list = (i) => {
    const values = i === 0 ? s.ans : s.lists[i - 1];
    if (i === 0)
      check(
        Array.isArray(values) && !Array.isArray(values[0]),
        "Ans is not a list.",
      );
    check(values?.length, "Fill L" + i + " in the list editor first.");
    return values;
  };
  if (/^l[1-6]$/i.test(text)) return list(text[1]);
  const listFor = (name) => list(name.length === 3 ? 0 : +name[1]);
  text = text
    .replace(
      /\b(sum|mean|stddev|median|min|max|dim|prod|variance)\(\s*(l[1-6]|ans)\s*\)/gi,
      (_, op, index) => {
        if (index.length === 3 && !Array.isArray(s.ans)) return _;
        const values = listFor(index);
        const stats = summary(values.map((x) => ({ x, w: 1 })));
        const key = op.toLowerCase();
        const result =
          key === "prod"
            ? values.reduce((a, b) => a * b, 1)
            : key === "variance"
              ? (stats.sample ?? NaN) ** 2
              : stats[{ dim: "n", sum: "total", stddev: "sample" }[key] || key];
        check(Number.isFinite(result), "Check the list length and values.");
        return "(" + result + ")";
      },
    )
    .replace(/\b(l[1-6]|ans)\((\d+)\)/gi, (_, i, k) => {
      if (i.length === 3 && !Array.isArray(s.ans)) return _;
      const value = listFor(i)[+k - 1];
      check(Number.isFinite(value), "List index is out of range.");
      return "(" + value + ")";
    });
  const call = text.match(
    /^(nderiv|fnint|solve|fmin|fmax|seq|sum|prod)\((.*)\)$/i,
  );
  if (call) {
    const args = argsOf(call[2]),
      name = call[1].toLowerCase();
    if (
      !["sum", "prod"].includes(name) ||
      (args.length >= 4 && /^[a-zθ]$/i.test(args[1]))
    ) {
      const [body, variable, lower, upper, step] = args;
      const count = name === "nderiv" ? 3 : 4;
      check(
        (args.length === count || (name === "seq" && args.length === 5)) &&
          /^[a-zθ]$/i.test(variable),
        name === "nderiv"
          ? "Try nDeriv(x²,x,3)."
          : "Use an expression, variable and two bounds.",
      );
      const symbol = variableKey(variable);
      const fn =
        name === "solve"
          ? equation(body, s, symbol)
          : compile(body, optionsOf(s, symbol, body));
      const a = val(lower);
      if (name === "nderiv") return derivative(fn, a);
      const b = val(upper);
      if (name === "fnint") return integral(fn, a, b);
      if (name === "solve") return zeros(fn, a, b)[0];
      if (name === "fmin" || name === "fmax")
        return extremum(fn, a, b, name === "fmax").x;
      const increment = step === undefined ? 1 : val(step);
      const length = Math.floor((b - a) / increment + 1e-12) + 1;
      check(
        length >= 1 && length <= 999 && increment !== 0,
        "Choose a step and bounds that yield 1–999 values.",
      );
      const values = Array.from({ length }, (_, i) => fn(a + increment * i));
      check(values.every(Number.isFinite), "A sequence term is undefined.");
      return name === "seq"
        ? values
        : name === "sum"
          ? aggregate(values)
          : values.reduce((a, b) => a * b, 1);
    }
  }
  // Compile once and evaluate each row with the ordinary scalar precedence
  // rules. Lists never silently fall back to a previous numeric answer.
  let count = 0;
  const options = optionsOf(s, false, text);
  options.column = (data) => {
    const rows = Array.isArray(data) ? data : list(data);
    check(!Array.isArray(rows[0]), "Use a matrix operation.");
    check(!count || rows.length === count, "Choose lists of equal length.");
    count = rows.length;
    return (i) => rows[i];
  };
  const fn = compile(text, options);
  return count ? Array.from({ length: count }, (_, i) => fn(i)) : fn();
}
export function evaluate(input, s) {
  check(
    input && input.length <= 256,
    "Enter an expression of up to 256 characters.",
  );
  const parts = resolveListNames(input, s)
    .split(/→|->/)
    .map((v) => v.trim());
  const [text, store] = parts;
  check(
    parts.length <= 2 && parts.every(Boolean),
    "Use value → variable, for example 5→A.",
  );
  const value = calculate(text, s);
  const rows = Array.isArray(value),
    matrix = rows && Array.isArray(value[0]);
  check(
    rows ? value.length && value.flat().every(Number.isFinite) : valid(value),
    "Undefined result. Check the inputs, or choose a+bi for complex numbers.",
  );
  if (store) {
    if (matrix) {
      check(/^\[[a-j]\]$/i.test(store), "Choose a matrix from [A] to [J].");
      const key = store[1].toUpperCase();
      s.matrices[key] = value.map((row) => row.slice());
      if (s.dataUI) delete s.dataUI.matrixDrafts[key];
    } else if (rows) {
      check(/^l[1-6]$/i.test(store), "Choose L1 through L6 to save a list.");
      const index = +store[1] - 1;
      s.lists[index] = value.slice();
      if (s.dataUI) s.dataUI.drafts[index] = value.map(String);
    } else {
      check(/^[a-zθ]$/i.test(store), "Choose a variable from A to Z or θ.");
      s.variables[variableKey(store)] = value;
    }
  }
  s.ans = matrix ? value.map((r) => r.slice()) : rows ? value.slice() : value;
  return value;
}
export function showValue(value, s) {
  if (!Array.isArray(value)) return display(value, s);
  if (Array.isArray(value[0]))
    return value
      .map((row) => "[" + row.map((n) => display(n, s)).join("  ") + "]")
      .join("\n");
  return "{" + value.map((n) => display(n, s)).join(", ") + "}";
}
export function dms(n) {
  check(Number.isFinite(n), "Enter an angle in degrees.");
  const ticks = Math.round(Math.abs(n) * 3600 * 1000);
  check(Number.isSafeInteger(ticks), "Use a smaller angle.");
  return (
    (n < 0 ? "−" : "") +
    Math.floor(ticks / 3600000) +
    "° " +
    (Math.floor(ticks / 60000) % 60) +
    "′ " +
    (ticks % 60000) / 1000 +
    "″"
  );
}
