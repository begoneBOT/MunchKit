import { el } from "../study/dom.js";

// The two legends are part of the same button as the primary key. This keeps
// shifted keys and the edges of each cap clickable at any desktop zoom.
export const rows = [
  [
    ["Y=", "Stat Plot", "F1"],
    ["Window", "TblSet", "F2"],
    ["Zoom", "Format", "F3"],
    ["Trace", "Calc", "F4"],
    ["Graph", "Table", "F5"],
  ],
  [["2nd"], ["Mode", "Quit"], ["DEL", "Ins"]],
  [
    ["Alpha", "A-lock"],
    ["X,T,θ,n", "Link"],
    ["Stat", "List"],
  ],
  [
    ["Math", "Test", "A"],
    ["Apps", "Angle", "B"],
    ["Prgm", "Draw", "C"],
    ["Vars", "Distr"],
    ["Clear"],
  ],
  [
    ["x⁻¹", "Matrix", "D"],
    ["sin", "sin⁻¹", "E"],
    ["cos", "cos⁻¹", "F"],
    ["tan", "tan⁻¹", "G"],
    ["^", "π", "H"],
  ],
  [
    ["x²", "√", "I"],
    [",", "EE", "J"],
    ["(", "{", "K"],
    [")", "}", "L"],
    ["÷", "e", "M"],
  ],
  [
    ["log", "10ˣ", "N"],
    ["7", "u", "O"],
    ["8", "v", "P"],
    ["9", "w", "Q"],
    ["×", "[", "R"],
  ],
  [
    ["ln", "eˣ", "S"],
    ["4", "L4", "T"],
    ["5", "L5", "U"],
    ["6", "L6", "V"],
    ["−", "]", "W"],
  ],
  [
    ["STO→", "RCL", "X"],
    ["1", "L1", "Y"],
    ["2", "L2", "Z"],
    ["3", "L3", "θ"],
    ["+", "Mem", '"'],
  ],
  [
    ["ON", "Off"],
    ["0", "Catalog", "Space"],
    [".", "i", ":"],
    ["(−)", "Ans", "?"],
    ["Enter", "Entry", "Solve"],
  ],
];
export const arrows = { Left: "◀", Up: "▲", Down: "▼", Right: "▶" };
export const fkeys = ["Y=", "Window", "Zoom", "Trace", "Graph", "2nd", "Alpha"];
export const scientific = {
  "x⁻¹": "⁻¹",
  sin: "sin(",
  cos: "cos(",
  tan: "tan(",
  log: "log(",
  ln: "ln(",
  "x²": "²",
  "(−)": "-",
  "STO→": "→",
  "sin⁻¹": "asin(",
  "cos⁻¹": "acos(",
  "tan⁻¹": "atan(",
  "√": "√(",
  EE: "E",
  "10ˣ": "10^(",
  eˣ: "exp(",
  Ans: "Ans",
  Space: " ",
  e: "ℯ",
  i: "ⅈ",
};
export const secondaryRoutes = {
  "Stat Plot": "StatPlot",
  TblSet: "TblSet",
  Format: "Format",
  Calc: "Calc",
  Table: "Table",
  Quit: "Calculate",
  Link: "Link",
  List: "List",
  Test: "Test",
  Angle: "Angle",
  Draw: "Draw",
  Distr: "Distr",
  Matrix: "Matrix",
  RCL: "Recall",
  Mem: "Memory",
  Catalog: "Catalog",
  Off: "Off",
};
export const alphaRoutes = {
  F1: "Fractions",
  F2: "Functions",
  F3: "Matrix",
  F4: "YVars",
  F5: "Special",
  Solve: "Solver",
};

export function keypad(parent, button, invoke) {
  const pad = el(parent, "div", "", "calc-pad");
  pad.setAttribute("role", "group");
  pad.setAttribute("aria-label", "Calculator keypad");
  const keys = new Map();
  function add(host, def, css) {
    const [primary, second = "", alpha = ""] = def;
    const key = button(host, "", () => invoke(primary), "ck " + css);
    const cap = el(key, "span", arrows[primary] || primary);
    key.dataset.key = primary;
    key.dataset.second = second;
    key.dataset.alpha = alpha;
    key.onmousedown = (e) => {
      if (e.button === 0) e.preventDefault();
    };
    keys.set(primary, { key, cap, second, alpha });
  }
  rows.forEach((row, i) => {
    row.forEach((def) => {
      const primary = def[0];
      const style =
        i === 0
          ? "ck-top"
          : primary === "2nd"
            ? "ck-second"
            : primary === "Alpha"
              ? "ck-alpha"
              : primary === "Enter"
                ? "ck-enter"
                : primary === "ON"
                  ? "ck-on"
                  : /^[0-9.]$|^\(−\)$/.test(primary)
                    ? "ck-digit"
                    : /^[+−×÷^]$/.test(primary)
                      ? "ck-operator"
                      : i < 4
                        ? "ck-control"
                        : "ck-fn";
      add(pad, def, style);
    });
    if (i === 1) {
      const cluster = el(pad, "div", "", "calc-dpad");
      for (const [dir] of Object.entries(arrows))
        add(cluster, [dir], "ck-arrow ck-" + dir.toLowerCase());
    }
  });
  function update(shift, mode) {
    const secondActive = shift === "2nd",
      alphaActive = shift === "Alpha" || shift === "Locked";
    pad.dataset.shift = shift;
    for (const [name, { key, cap, second, alpha }] of keys) {
      let label = name;
      if (secondActive && second) label = second;
      if (alphaActive && alpha && !(shift === "Locked" && name === "Enter"))
        label = alpha;
      key.dataset.face = label;
      cap.textContent = arrows[name] || label;
      key.setAttribute("aria-label", label);
      key.title =
        name +
        (second ? "  ·  2nd + " + name + " = " + second : "") +
        (alpha ? "  ·  Alpha + " + name + " = " + alpha : "");
      if (name === "2nd" || name === "Alpha")
        key.setAttribute(
          "aria-pressed",
          String(name === "2nd" ? secondActive : alphaActive),
        );
      key.classList.toggle("ck-used", label !== name);
      key.classList.toggle("ck-current", name === mode && label === name);
    }
  }
  return { pad, keys, update };
}
