import { templates, mountTemplate } from "./templates.js";
import { validateData } from "./data.js";
import { el, field, row } from "../study/dom.js";
import { mountSolver } from "./solver.js";
import { display } from "./numbers.js";
import { variableKey } from "./formula.js";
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
    ["Piecewise", "@Pieces", "Build a function by interval"],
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
      ["Conics", "@Conics"],
      ["Transform graphs", "@Transform"],
      ["Probability simulation", "@Experiments"],
      ["Spreadsheet", "@Sheet"],
      ["Periodic table", "@Periodic"],
      ["Geometry", "@Geometry"],
      ["Science tools", "@Science"],
      ["Cobweb and phase plots", "@SequenceView"],
      ["piecewise(", "piecewise(", "Value, condition, …, optional fallback"],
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
    "Save values, lists, matrices, equations, plot settings and modes as JSON. Export history and programs separately. App work, drawings and unfinished input stay in this tab until reload.",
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
          " matrices. Replaces saved values and curves. Programs, sheet, experiments and history stay in this tab.",
      );
      button(
        review,
        "Load this memory",
        () => {
          loaded.history = s.history;
          for (const key of [
            "appUI",
            "sheetUI",
            "experimentUI",
            "periodicUI",
            "curveUI",
            "scienceUI",
            "geometryUI",
          ])
            if (s[key]) loaded[key] = s[key];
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
      delete s.result;
      // Refresh the underlying screen too. Apps capture Ans and the variable
      // map when opened, and the home screen keeps a displayed answer.
      open(ctx.page);
      open("Memory");
      message("Variables and Ans cleared.");
    });
    button(clear, "Reset calculator", () => {
      review.replaceChildren();
      el(
        review,
        "p",
        "Clear all values, programs, sheets, experiments, history, graphs and settings in this tab?",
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
    const rows = [];
    function setting(label, values, read, write) {
      const group = el(host, "div", "", "cm-setting");
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", label);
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
      rows.push(keys);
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
    rows.push([button(host, "Done", back, "calc-action")]);
    // The vertical arrows change rows even when the decimals wrap. Move to
    // the current setting, then choose a different value with left or right.
    const chosen = (list) =>
      list.find((key) => key.getAttribute("aria-pressed") === "true") ||
      list[0];
    let cursor;
    return {
      press: (key) => {
        if (key === "Enter") {
          if (cursor && cursor === document.activeElement) {
            cursor.click();
            cursor = undefined;
          } else back();
          return true;
        }
        if (["Up", "Down", "Left", "Right"].includes(key)) {
          const current = document.activeElement;
          const i = Math.max(
            0,
            rows.findIndex((list) => list.includes(current)),
          );
          const step = key === "Up" || key === "Left" ? -1 : 1;
          if (key === "Up" || key === "Down") {
            cursor = chosen(rows[(i + step + rows.length) % rows.length]);
          } else {
            const keys = rows[i];
            const at = keys.indexOf(
              keys.includes(current) ? current : chosen(keys),
            );
            cursor = keys[(at + step + keys.length) % keys.length];
          }
          focus(cursor);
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
    const variables = new Map();
    for (const name of ["Ans", ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZθ")]) {
      const key = variableKey(name);
      const value = name === "Ans" ? s.ans : s.variables[key];
      if (literal && value === undefined) continue;
      const shown =
        value === undefined
          ? ""
          : Array.isArray(value)
            ? Array.isArray(value[0])
              ? value.length + " × " + value[0].length
              : value.length + " values"
            : display(value, s);
      const raw = Array.isArray(value)
        ? "Ans"
        : typeof value === "number"
          ? value < 0
            ? "(" + value + ")"
            : String(value)
          : value
            ? "(" + value.re + "+" + value.im + "ⅈ)"
            : "";
      const item = button(group, name, () => insert(literal ? raw : name));
      variables.set(key, item);
      if (shown) {
        el(item, "small", shown);
        item.title = shown;
      }
    }
    const list = row(host);
    for (let i = 0; i < 6; i++) {
      const label = s.listNames?.[i];
      const value = label ? "∟" + label : "L" + (i + 1);
      button(list, "L" + (i + 1) + (label ? " · " + label : ""), () =>
        insert(value),
      );
    }
    const matrices = row(host);
    for (const name of "ABCDEFGHIJ")
      button(matrices, "[" + name + "]", () => insert("[" + name + "]"));
    const nav = row(host);
    button(nav, "Y variables", () => open("YVars"));
    button(nav, "Memory", () => open("Memory"));
    button(nav, "Lists", () => open("List"));
    button(nav, "Matrices", () => open("Matrix"));
    return {
      variable(name) {
        const item = variables.get(variableKey(name));
        if (item) item.click();
        else
          message("Store a value in " + name.toUpperCase() + " first.", true);
      },
    };
  } else if (mode === "Solver") {
    return mountSolver(host, ctx);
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
        "Equations and shading",
        "In Y=, choose a function, then Piecewise to enter conditions. Change = to an inequality for shading. In Sequence, open Cobweb and phase plots.",
      ],
      [
        "Apps",
        "Choose Apps, then 1–9, 0, A or B. Type A or B, or use Alpha then Math or Apps. Expand display makes more room for the spreadsheet, graphs and geometry.",
      ],
      [
        "Keyboard",
        "F1–F5 open the graph keys. F6 selects 2nd and F7 selects Alpha. Escape steps back. Use ^ for powers, ! for factorials and % for percentages.",
      ],
      [
        "Memory",
        "5 → A stores a value. Vars recalls names. Press 2nd, then +, then Save memory. Save programs, history and app work separately before reloading.",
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
