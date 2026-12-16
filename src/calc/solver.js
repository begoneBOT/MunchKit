import { el, field, row } from "../study/dom.js";
import {
  numberOf,
  equation,
  equationSides,
  variableKey as symbol,
} from "./formula.js";
import { display } from "./numbers.js";
import { zeros } from "./plot-numeric.js";

// Treat a symbol as a single letter only if it is an entire token. This
// avoids changing exponents, ln, atan2 or the Y1(x) function name.
const token =
  /(?:\d+(?:\.\d*)?|\.\d+)(?:e[+\-−]?\d+)?|atan2|y(?:10|[1-9])(?=\s*\()|[a-z]+|θ/gi;
const label = (v) => (v === "theta" ? "θ" : v.toUpperCase());
const translate = (text, fn) =>
  text.replace(token, (raw) => {
    const k = symbol(raw);
    return /^[a-z]$/.test(k) || k === "theta" ? fn(k, raw) : raw;
  });
export function solverLetters(text) {
  const seen = new Set();
  translate(text, (k, raw) => {
    seen.add(k);
    return raw;
  });
  return [...seen];
}
export function solveContext(s, text, unknown, provided) {
  const symbols = solverLetters(text);
  if (!symbols.includes(unknown))
    throw Error("Include " + label(unknown) + " or change Solve for.");
  const variables = { ...s.variables };
  for (const k of symbols) {
    if (k === unknown) continue;
    const raw = provided[k]?.trim();
    if (raw) variables[k] = numberOf(raw, s);
    else if (k === "e" && variables.e === undefined) continue;
    else if (!Number.isFinite(variables[k]))
      throw Error("Enter a number for " + label(k) + ".");
  }
  const state = { ...s, variables };
  const fn = equation(text, state, unknown);
  const difference = () => {
    const sides = equationSides(text).map((part) =>
      translate(part, (k, raw) => {
        if (k === unknown) return "x";
        const value = variables[k];
        return value === undefined ? raw : "(" + value + ")";
      }),
    );
    return sides.length === 1
      ? sides[0]
      : "(" + sides[0] + ")−(" + sides[1] + ")";
  };
  return { fn, difference };
}
export function mountSolver(host, ctx) {
  const { state: s, button, focus, message, setAnswer } = ctx;
  const initial = /\bx\b/i.test(s.input) ? s.input : "x² = 9";
  const draft = (s.solver ??= {
    eq: initial,
    name: "x",
    lo: "-10",
    hi: "10",
    values: {},
  });
  const eq = field(host, "Equation", "text", draft.eq, 256);
  const fields = row(host, "calc-range");
  const selector = el(el(fields, "label", "Solve for"), "select");
  selector.setAttribute("aria-label", "Solve for");
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZθ")
    el(selector, "option", c).value = symbol(c);
  selector.value = draft.name;
  const lo = field(fields, "Lower bound", "text", draft.lo, 64),
    hi = field(fields, "Upper bound", "text", draft.hi, 64);
  const known = row(host, "calc-range");
  const actions = row(host);
  const results = el(host, "div", "", "cm-roots");
  results.setAttribute("aria-live", "polite");
  function refresh() {
    results.replaceChildren();
    known.replaceChildren();
    const keys = solverLetters(eq.value).filter(
      (k) => k !== draft.name && !(k === "e" && s.variables.e === undefined),
    );
    for (const k of keys) {
      const previous = s.variables[k];
      const input = field(
        known,
        label(k) + " value",
        "text",
        draft.values[k] ?? (Number.isFinite(previous) ? String(previous) : ""),
        64,
      );
      input.oninput = () => {
        draft.values[k] = input.value;
        results.replaceChildren();
      };
    }
    known.hidden = !keys.length;
  }
  function parameters() {
    const k = draft.name;
    return { ...solveContext(s, eq.value, k, draft.values), k };
  }
  function solve() {
    results.replaceChildren();
    const { fn, k } = parameters();
    const values = zeros(fn, numberOf(lo.value, s), numberOf(hi.value, s));
    for (const n of values) {
      const store = button(results, label(k) + " = " + display(n, s), () => {
        s.variables[k] = n;
        draft.values[k] = String(n);
        setAnswer(n);
        message("Stored in " + label(k) + " and Ans.");
      });
      store.title = label(k) + " = " + n + " · residual " + fn(n);
    }
    message("Select a solution to store it in " + label(k) + " and Ans.");
    results.scrollIntoView?.({ block: "nearest" });
  }
  eq.oninput = () => {
    draft.eq = eq.value;
    refresh();
  };
  selector.onchange = () => {
    draft.name = selector.value;
    refresh();
  };
  lo.oninput = hi.oninput = () => {
    draft.lo = lo.value;
    draft.hi = hi.value;
    results.replaceChildren();
  };
  button(actions, "Solve equation", solve, "calc-action");
  button(actions, "Plot difference", () => {
    const { difference, k } = parameters();
    ctx.plotFunctions([difference()]);
    message("The horizontal axis represents " + label(k) + ".");
  });
  el(
    host,
    "p",
    "Use × between letters, as in V = I × R. Enter the other values below the equation. Narrow the bounds to separate nearby real roots.",
  );
  refresh();
  focus(eq, true);
  return {
    press(key) {
      if (key !== "Enter") return false;
      solve();
      return true;
    },
  };
}
