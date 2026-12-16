import { templates, mountTemplate } from "./templates.js";
import { validateData } from "./data.js";
import { el, field, row } from "../study/dom.js";
import { equation, numberOf } from "./formula.js";
import { display } from "./numbers.js";
import { zeros } from "./plot-numeric.js";
import { setDegrees, graphNames } from "./equations.js";
import { newSession, exportMemory, readMemory } from "./session.js";

const entries = {
  Math: [
    ["►Frac", "#Fraction", "Show as a fraction"],
    ["►Dec", "#Normal", "Show as decimal"],
    ["³", "³", "Cube"],
    ["³√(", "cbrt(", "Cube root"],
    ["ˣ√(", "root(", "Index, number"],
    ["fMin(", "fMin(", "Expression, x, lower, upper"],
    ["fMax(", "fMax(", "Expression, x, lower, upper"],
    ["nDeriv(", "nDeriv(", "Expression, x, point"],
    ["fnInt(", "fnInt(", "Expression, x, lower, upper"],
    ["Σ(", "sum(", "Expression, n, first, last"],
    ["logBASE(", "logBase(", "Number, base"],
    ["Solver", "@Solver", "Find real solutions"],
    ["Numbers", "@Numbers", "Absolute value, GCD, rounding"],
    ["Probability", "@Probability", "Combinations, permutations"],
    ["Complex", "@Complex", "Components and conjugates"],
    ["Lists", "@ListMath", "Aggregates and sequences"],
  ],
  Numbers: [
    ["abs("],
    ["round(", "round(", "Number, decimal places"],
    ["iPart(", "iPart(", "Integer part"],
    ["fPart(", "fPart(", "Fractional part"],
    ["int(", "int(", "Floor"],
    ["ceil("],
    ["min("],
    ["max("],
    ["gcd("],
    ["lcm("],
    ["mod("],
    ["remainder("],
    ["sign("],
    ["%", "%", "Divide by 100"],
  ],
  Probability: [
    ["rand()", "rand()", "Random number, 0 ≤ x < 1"],
    ["nPr(", "nPr(", "Items, selections"],
    ["nCr(", "nCr(", "Items, selections"],
    ["!", "!", "Factorial"],
    ["randInt(", "randInt(", "Inclusive lower, upper"],
    ["Distributions", "@Distr"],
    ["Tests & intervals", "@Tests"],
  ],
  Complex: [
    ["conj(", "conj(", "Conjugate"],
    ["real("],
    ["imag("],
    ["angle("],
    ["abs(", "abs(", "Magnitude"],
    ["polar(", "polar(", "Radius, angle"],
    ["a+bi", "$a+bi", "Complex mode"],
    ["r ∠ θ", "$Polar", "Polar display"],
    ["Real", "$Real", "Real mode"],
  ],
  Angle: [
    ["°", "°", "Degree input"],
    ["ʳ", "ʳ", "Radian input"],
    ["►DMS", "#DMS", "Decimal degrees to DMS"],
    ["rad(", "rad(", "Degrees to radians"],
    ["deg(", "deg(", "Radians to degrees"],
    ["R►Pr(", "pr(", "x, y to radius"],
    ["R►Pθ(", "pt(", "x, y to angle"],
    ["P►Rx(", "rx(", "Radius, angle to x"],
    ["P►Ry(", "ry(", "Radius, angle to y"],
    ["atan2(", "atan2(", "y, x"],
  ],
  Test: [
    ["="],
    ["≠"],
    [">"],
    ["≥"],
    ["<"],
    ["≤"],
    ["and("],
    ["or("],
    ["xor("],
    ["not("],
  ],
  Fractions: [
    ["n/d", "~frac", "Numerator and denominator"],
    ["U n/d", "~mixed", "Mixed number"],
    ["►Mixed", "#Mixed", "Whole and fractional parts"],
    ["►Frac", "#Fraction"],
    ["►Dec", "#Normal"],
  ],
  Functions: Object.entries(templates)
    .slice(2)
    .map(([key, [label]]) => [
      label,
      "~" + key,
      key === "factorial" ? "n!" : key + "(",
    ]),
  ListMath: [
    ["sum("],
    ["prod("],
    ["mean("],
    ["median("],
    ["stdDev("],
    ["variance("],
    ["dim("],
    ["seq(", "seq(", "Expression, n, start, end, step"],
    ["List editor", "@List"],
    ["1-Var & 2-Var", "@Stat"],
  ],
  Trig: [
    ["sin("],
    ["cos("],
    ["tan("],
    ["asin("],
    ["acos("],
    ["atan("],
    ["sinh("],
    ["cosh("],
    ["tanh("],
    ["asinh("],
    ["acosh("],
    ["atanh("],
  ],
};
const catalog = [
  ...new Map(
    [
      ...Object.values(entries).flat(),
      ["√(", "sqrt("],
      ["ln("],
      ["log("],
      ["exp("],
      ["π"],
      ["e", "ℯ"],
      ["Ans"],
      ["normalcdf(", "normalcdf(", "Lower, upper, μ, σ"],
      ["normalpdf(", "normalpdf(", "Value, μ, σ"],
      ["invNorm(", "invNorm(", "Left area, μ, σ"],
      ["tcdf(", "tcdf(", "Lower, upper, df"],
      ["invT(", "invT(", "Left area, df"],
      ["binompdf(", "binompdf(", "Trials, p, x"],
      ["binomcdf(", "binomcdf(", "Trials, p, x"],
      ["det(", "det(", "Matrix, e.g. [A]"],
      ["rref("],
      ["transpose("],
      ["Functions", "@Y="],
      ["Finance", "@Finance"],
      ["Y variables", "@YVars"],
      ["Programs", "@Prgm"],
      ["Polynomial", "@Polynomial"],
      ["Systems", "@Systems"],
      ["Statistics", "@Stat"],
      ["Matrix", "@Matrix"],
      ["Stat plots", "@StatPlot"],
      ["Draw", "@Draw"],
    ].map((item) => [item[0], item]),
  ).values(),
].sort((a, b) => a[0].localeCompare(b[0], "en"));

export const menuModes = [
  ...Object.keys(entries),
  "Template",
  "Special",
  "YVars",
  "Vars",
  "Recall",
  "Catalog",
  "Mode",
  "Memory",
  "Link",
  "Solver",
  "Help",
];
function memory(host, ctx) {
  const {
    state: s,
    button,
    open,
    download,
    replace,
    mode,
    message,
    back,
  } = ctx;
  const note = (t) => el(host, "p", t);
  note(
    "Values stay in this tab until reload. Save numbers, lists, matrices, modes and equations as JSON. Programs and history have separate exports.",
  );
  const actions = row(host);
  button(
    actions,
    "Save memory",
    () => {
      validateData(s);
      download(
        "MunchCalc-memory.json",
        new Blob([exportMemory(s)], { type: "application/json" }),
      );
    },
    "calc-action",
  );
  button(actions, "Variables", () => open("Vars"));
  const counts = el(host, "div", "", "cm-counts");
  for (const [n, label] of [
    [Object.keys(s.variables).length, "variables"],
    [s.lists.reduce((a, b) => a + b.length, 0), "list values"],
    [Object.keys(s.matrices).length, "matrices"],
  ]) {
    const box = el(counts, "div");
    el(box, "b", String(n));
    el(box, "span", label);
  }
  const file = el(el(host, "label", "Open saved memory"), "input");
  file.type = "file";
  file.accept = ".json,application/json";
  const review = el(host, "div", "", "cm-review");
  file.onchange = async () => {
    review.replaceChildren();
    const f = file.files?.[0];
    if (!f) return;
    try {
      if (f.size > 1_000_000)
        throw Error("Choose a MunchCalc JSON file under 1 MB.");
      const loaded = readMemory(await f.text());
      if (!file.isConnected || f !== file.files?.[0]) return;
      el(
        review,
        "p",
        f.name +
          " · " +
          Object.keys(loaded.variables).length +
          " variables · " +
          Object.keys(loaded.matrices).length +
          " matrices. Replaces saved values and curves. Programs and history stay in this tab.",
      );
      button(
        review,
        "Load this memory",
        () => {
          loaded.history = s.history;
          loaded.appUI = s.appUI;
          replace(loaded);
          message("Memory loaded.");
        },
        "calc-action",
      );
    } catch (error) {
      if (file.isConnected) message(error.message, true);
    }
  };
  if (mode === "Memory") {
    const clear = row(host);
    button(clear, "Clear variables", () => {
      s.variables = {};
      s.ans = 0;
      open("Memory");
      message("Variables and Ans cleared.");
    });
    button(clear, "Reset calculator", () => {
      review.replaceChildren();
      el(
        review,
        "p",
        "Clear all values, programs, history, graphs and settings in this tab?",
      );
      const line = row(review);
      button(line, "Cancel", back);
      button(
        line,
        "Clear everything",
        () => replace(newSession()),
        "calc-action",
      );
    });
  }
}
export function mountMenu(host, ctx) {
  const {
    state: s,
    mode,
    button,
    open,
    back,
    insert,
    focus,
    message,
    convert,
    update,
    setAnswer,
  } = ctx;
  const choices = [];
  let index = 0;
  const note = (t) => el(host, "p", t);
  function pick(k, scroll = false) {
    if (!choices.length) return;
    index = (k + choices.length) % choices.length;
    choices.forEach((key, i) => key.classList.toggle("cm-picked", i === index));
    if (scroll) choices[index].scrollIntoView?.({ block: "nearest" });
  }
  function option(parent, text, action, hint = "", number = true) {
    const k = choices.length;
    const key = button(parent, "", action, "cm-item");
    if (number && k < 9) el(key, "small", String(k + 1), "cm-number");
    const box = el(key, "span");
    el(box, "b", text);
    if (hint) el(box, "small", hint);
    key.onfocus = () => pick(k);
    choices.push(key);
    return key;
  }
  function grid() {
    return el(host, "div", "", "cm-grid");
  }
  function menu(list, area = grid(), numbers = true) {
    for (const [label, action = label, hint] of list) {
      option(
        area,
        label,
        () => {
          if (action.startsWith("@")) open(action.slice(1));
          else if (action.startsWith("~")) {
            s.template = action.slice(1);
            open("Template");
          } else if (action.startsWith("#")) convert(action.slice(1));
          else if (action.startsWith("$")) {
            s.complex = action.slice(1);
            back();
            update();
            message("Complex format · " + s.complex);
          } else insert(action);
        },
        hint,
        numbers,
      );
    }
  }
  if (mode === "Memory" || mode === "Link") {
    memory(host, ctx);
  } else if (mode === "Template") {
    return mountTemplate(host, ctx);
  } else if (mode === "YVars") {
    note(
      "Insert a saved function, then enter its argument. For example, Y1(3) evaluates Y1 at x = 3.",
    );
    const area = grid();
    for (const [i, item] of s.graphs.Func.entries.entries()) {
      const label = "Y" + (i + 1);
      option(
        area,
        label,
        () => (item.a.trim() ? insert(label + "(") : open("Y=")),
        item.a.trim() || "Add in Y=",
      );
    }
  } else if (mode === "Special") {
    if (ctx.page === "Prgm")
      menu([
        ["Display", "Disp "],
        ["Input", "Input "],
        ["Prompt", "Prompt "],
        ["If", "If "],
        ["For", "For("],
        ["While", "While "],
        ["Repeat", "Repeat "],
        ["End", "End"],
        ["Clear screen", "ClrHome"],
      ]);
    else
      menu([
        ["Draw", "@Draw"],
        ["Graph and table", "@Split"],
        ["Stat plots", "@StatPlot"],
        ["Graph calculations", "@Calc"],
        ["Format graph", "@Format"],
        ["Apps", "@Apps"],
        ["Programs", "@Prgm"],
        ["Y variables", "@YVars"],
      ]);
  } else if (mode === "Mode") {
    function setting(label, values, read, write) {
      const group = el(host, "div", "", "cm-setting");
      el(group, "strong", label);
      const line = row(group);
      const keys = values.map(([v, name]) =>
        button(line, name, () => {
          write(v);
          render();
          update();
        }),
      );
      function render() {
        keys.forEach((item, i) =>
          item.setAttribute("aria-pressed", String(read() === values[i][0])),
        );
      }
      render();
    }
    const strings = (values) => values.map((v) => [v, v]);
    setting(
      "Display",
      strings(["Normal", "Sci", "Eng", "Fraction"]),
      () => s.style,
      (v) => (s.style = v),
    );
    setting(
      "Decimals",
      [[-1, "Float"], ...Array.from({ length: 10 }, (_, i) => [i, String(i)])],
      () => s.places,
      (v) => (s.places = v),
    );
    setting(
      "Angles",
      [
        [false, "Radian"],
        [true, "Degree"],
      ],
      () => s.degrees,
      (v) => setDegrees(s, v),
    );
    setting(
      "Graph type",
      Object.entries(graphNames),
      () => s.type,
      (v) => (s.type = v),
    );
    setting(
      "Numbers",
      strings(["Real", "a+bi", "Polar"]),
      () => s.complex,
      (v) => (s.complex = v),
    );
    setting(
      "Notation",
      strings(["Textbook", "Classic"]),
      () => s.notation,
      (v) => (s.notation = v),
    );
    button(host, "Done", back, "calc-action");
    return {
      press: (key) => {
        if (key === "Enter") {
          back();
          return true;
        }
        return false;
      },
    };
  } else if (mode === "Vars" || mode === "Recall") {
    const literal = mode === "Recall";
    note(
      literal
        ? "Select a saved value to paste its number."
        : "Use 5 → A to store 5. Select a name to insert it in an expression.",
    );
    const group = row(host, "cm-vars");
    for (const name of ["Ans", ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZθ")]) {
      const key = name === "θ" ? "theta" : name.toLowerCase();
      const value = name === "Ans" ? s.ans : s.variables[key];
      if (literal && value === undefined) continue;
      const shown = value === undefined ? "" : display(value, s);
      const raw =
        typeof value === "number"
          ? value < 0
            ? "(" + value + ")"
            : String(value)
          : value
            ? "(" + value.re + "+" + value.im + "ⅈ)"
            : "";
      const item = button(group, name, () => insert(literal ? raw : name));
      if (shown) {
        el(item, "small", shown);
        item.title = shown;
      }
    }
    const list = row(host);
    for (let i = 0; i < 6; i++)
      button(list, "L" + (i + 1), () => insert("L" + (i + 1)));
    const matrices = row(host);
    for (const name of "ABCDEFGHIJ")
      button(matrices, "[" + name + "]", () => insert("[" + name + "]"));
    const nav = row(host);
    button(nav, "Y variables", () => open("YVars"));
    button(nav, "Memory", () => open("Memory"));
    button(nav, "Lists", () => open("List"));
    button(nav, "Matrices", () => open("Matrix"));
  } else if (mode === "Solver") {
    const eq = field(
      host,
      "Equation in x",
      "text",
      s.solver?.eq ?? (/\bx\b/i.test(s.input) ? s.input : "x² = 9"),
      256,
    );
    const range = row(host, "calc-range");
    const lo = field(range, "Lower bound", "text", s.solver?.lo ?? "-10", 64),
      hi = field(range, "Upper bound", "text", s.solver?.hi ?? "10", 64);
    const results = el(host, "div", "", "cm-roots");
    function solve() {
      results.replaceChildren();
      s.solver = { eq: eq.value, lo: lo.value, hi: hi.value };
      const fn = equation(eq.value, s);
      const solutions = zeros(fn, numberOf(lo.value, s), numberOf(hi.value, s));
      for (const n of solutions) {
        button(results, "x = " + display(n, s), () => {
          s.variables.x = n;
          setAnswer(n);
          message("Stored in X and Ans.");
        });
      }
      message("Select a solution to store it in X and Ans.");
    }
    const actions = row(host);
    button(actions, "Solve equation", solve, "calc-action");
    button(actions, "Plot difference", () => {
      equation(eq.value, s);
      const [a, b] = eq.value.split("=");
      ctx.setCurve(b ? "(" + a + ")−(" + b + ")" : a);
      open("Graph");
    });
    note(
      "Finds isolated real roots numerically. Narrow the bounds to separate nearby roots.",
    );
    focus(eq, true);
    return {
      press: (key) => {
        if (key === "Enter") {
          solve();
          return true;
        }
        return false;
      },
    };
  } else if (mode === "Catalog") {
    const query = field(host, "Find a function", "text", "", 48);
    query.placeholder = "Try derivative, matrix, or sin";
    const list = grid();
    const render = () => {
      list.replaceChildren();
      choices.length = 0;
      const term = query.value.trim().toLowerCase();
      menu(
        catalog.filter(
          (a) =>
            a.join(" ").toLowerCase().includes(term) ||
            (term === "derivative" && a[0] === "nDeriv("),
        ),
        list,
        false,
      );
      if (!choices.length) el(list, "p", "No matches. Try a shorter name.");
      pick(0);
    };
    query.oninput = render;
    render();
    focus(query);
  } else if (mode === "Help") {
    for (const [name, body] of [
      [
        "Enter a calculation",
        "Type directly or click keys. Enter evaluates. Use (−) for a negative sign. ↑ and ↓ recall entries. Clear empties the current field.",
      ],
      [
        "Use the blue and green labels",
        "2nd selects the blue action. Alpha selects a green letter. Use 2nd then Alpha to lock letters, and Alpha again to unlock.",
      ],
      [
        "Graph",
        "Choose Y=, enter a formula, then Graph. Trace with ← and →. Use 2nd + Trace for roots, intersections, extrema, tangents and integrals.",
      ],
      [
        "Keyboard",
        "F1–F5 open the graph keys. F6 selects 2nd and F7 selects Alpha. Escape steps back. Use ^ for powers, ! for factorials and % for percentages.",
      ],
      [
        "Memory",
        "5 → A stores a value. Vars recalls names. Use 2nd + + to save numbers and equations. Keep a copy before reloading.",
      ],
      [
        "Privacy",
        "Calculations stay in this tab. Closing the tool keeps its memory until reload or reset. No external calculator service is used.",
      ],
    ]) {
      el(host, "strong", name);
      note(body);
    }
  } else if (entries[mode]) menu(entries[mode]);
  pick(0);
  return {
    press: (key) => {
      if (!choices.length) return false;
      if (mode !== "Catalog" && /^[1-9]$/.test(key) && choices[+key - 1]) {
        choices[+key - 1].click();
        return true;
      }
      if (key === "Enter") {
        choices[index].click();
        return true;
      }
      if (["Up", "Down", "Left", "Right"].includes(key)) {
        if (mode === "Catalog" && ["Left", "Right"].includes(key)) return false;
        const jump = choices[1]?.offsetTop === choices[0].offsetTop ? 2 : 1;
        pick(index + { Up: -jump, Down: jump, Left: -1, Right: 1 }[key], true);
        return true;
      }
      return false;
    },
  };
}
