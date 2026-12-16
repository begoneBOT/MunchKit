import { el, field, row } from "../study/dom.js";
import { compile } from "./math.js";
import { curveInk } from "./graph-style.js";
import { frame, updateFrame } from "./plot-geometry.js";
import { optionsOf, numberOf } from "./formula.js";

export const relations = ["=", "<", "≤", ">", "≥"];

export const graphTypes = { Func: "x", Param: "t", Polar: "θ", Seq: "n" };
export const graphNames = {
  Func: "Function",
  Param: "Parametric",
  Polar: "Polar",
  Seq: "Sequence",
};
export const newView = (type) => ({
  cx: 0,
  cy: 0,
  radius: 10,
  start: type === "Seq" ? 0 : -4,
  step: 1,
});
export function newGraphs() {
  const initial = {
    Func: [10, "x² − 4"],
    Param: [6, "4cos(t)", "3sin(t)"],
    Polar: [6, "4sin(2θ)"],
    Seq: [3, "u(n−1) + n", "0"],
  };
  return Object.fromEntries(
    Object.entries(initial).map(([type, [count, first, other]]) => [
      type,
      {
        entries: Array.from({ length: count }, (_, i) => ({
          a: i ? "" : first,
          b: i ? "" : other || "",
          on: true,
        })),
        domain:
          type === "Func"
            ? []
            : type === "Seq"
              ? ["0", "99"]
              : ["0", "2π", "π/48"],
        view: newView(type),
        example: true,
      },
    ]),
  );
}
export function setDegrees(s, degrees) {
  if (s.degrees === degrees) return;
  for (const type of ["Param", "Polar"]) {
    const g = s.graphs[type];
    if (g.domain.join(",") === (degrees ? "0,2π,π/48" : "0,360,3.75")) {
      g.domain = degrees ? ["0", "360", "3.75"] : ["0", "2π", "π/48"];
      delete g.view.paramTable;
      delete g.view.traceT;
    }
  }
  s.degrees = degrees;
}
export const ink = curveInk;
const seqNames = ["u", "v", "w"];
function nameFor(type, i) {
  const k = i + 1;
  return type === "Seq"
    ? seqNames[i]
    : type === "Polar"
      ? "r" + k
      : type === "Param"
        ? "P" + k
        : "Y" + k;
}
function sequences(s, entries, [start, end]) {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start >= end ||
    end - start > 999 ||
    Math.max(Math.abs(start), Math.abs(end)) > 1e6
  )
    throw Error("Use integer bounds with 1–1,000 terms, within ±1,000,000.");
  const arrays = [[], [], []],
    active = entries.map((e) => !!e.a.trim() && e.on);
  const rules = entries.map(({ a, b }, i) => {
    if (!active[i]) return null;
    let offset = 0,
      depth = 0;
    const functions = {};
    const body = a.replace(
      /([uvw])\s*\(\s*n\s*[-−]\s*([12])\s*\)/gi,
      (_, letter, step) => {
        const k = seqNames.indexOf(letter.toLowerCase());
        if (!active[k])
          throw Error("Enter and enable " + seqNames[k] + "(n) first.");
        const name = "prev" + seqNames[k] + (step === "1" ? "one" : "two");
        depth = Math.max(depth, +step);
        functions[name] = [0, () => arrays[k][offset - step] ?? NaN];
        return " " + name + "()";
      },
    );
    const seeds = depth ? b.split(",").map((v) => numberOf(v, s)) : [];
    if (depth && seeds.length !== depth)
      throw Error(
        "Enter " +
          depth +
          " initial value" +
          (depth === 2 ? "s separated by a comma" : "") +
          " for " +
          seqNames[i] +
          ".",
      );
    const opts = optionsOf(s, "n", body);
    const fn = compile(body, {
      ...opts,
      functions: { ...opts.functions, ...functions },
    });
    return (j) => {
      offset = j;
      return j < depth ? seeds[j] : fn(start + j);
    };
  });
  for (let j = 0; j <= end - start; j++) {
    for (let k = 0; k < 3; k++) if (rules[k]) arrays[k].push(rules[k](j));
  }
  return arrays.map(
    (values) => (n) => (Number.isInteger(n) ? (values[n - start] ?? NaN) : NaN),
  );
}
export function buildSeries(s) {
  const type = s.type,
    { entries, domain } = s.graphs[type];
  const range = domain.map((t) => numberOf(t, s));
  if (type === "Seq") range.push(1);
  if (
    range.length &&
    (!(range[1] > range[0]) ||
      range[2] <= 0 ||
      !Number.isFinite(range[1] - range[0]) ||
      range[0] + range[2] === range[0] ||
      range[1] - range[2] === range[1])
  )
    throw Error("Use an increasing range and a positive, representable step.");
  const seq = type === "Seq" ? sequences(s, entries, range) : null;
  return entries.flatMap(({ on, a, b, relation = "=" }, i) => {
    if (!on || (!a.trim() && !(type === "Param" && b.trim()))) return [];
    const name = nameFor(type, i),
      entry = entries[i],
      color = entry.color ?? i,
      base = {
        name,
        ink: ink(color),
        text: a,
        entry,
        color,
        style: entry.style,
      };
    try {
      if (type === "Func") {
        const fn = compile(a, optionsOf(s, "x", a));
        return [
          {
            ...base,
            fn,
            relation,
            piecewise: /\bpiecewise\s*\(/i.test(a),
            branch: fn.branch,
          },
        ];
      }
      if (type === "Seq")
        return [{ ...base, fn: seq[i], sequence: true, range }];
      if (type === "Polar") {
        const radius = compile(a, optionsOf(s, "theta", a)),
          angle = s.degrees ? Math.PI / 180 : 1;
        return [
          {
            ...base,
            range,
            radius,
            polar: true,
            param(t) {
              const r = radius(t);
              return { x: r * Math.cos(t * angle), y: r * Math.sin(t * angle) };
            },
          },
        ];
      }
      const x = compile(a, optionsOf(s, "t", a)),
        y = compile(b, optionsOf(s, "t", b));
      return [
        {
          ...base,
          range,
          text: "(" + a + ", " + b + ")",
          param: (t) => ({ x: x(t), y: y(t) }),
        },
      ];
    } catch (error) {
      throw Error(name + " · " + error.message);
    }
  });
}
// Plot an app's result atomically. Keep the last bank and its window
// reachable even after the user tries several transformations in a row.
export function installPlots(s, type, expressions, range, bounds) {
  if (!["Func", "Param"].includes(type)) throw Error("Choose a graph type.");
  const g = newGraphs()[type];
  const param = type === "Param";
  const formula = (t) => typeof t === "string" && t.trim() && t.length <= 256;
  if (
    !Array.isArray(expressions) ||
    !expressions.length ||
    expressions.length > g.entries.length
  )
    throw Error("Check the number of equations.");
  expressions.forEach((pair, i) => {
    const parts = param ? pair : [pair];
    if (
      !Array.isArray(parts) ||
      parts.length !== (param ? 2 : 1) ||
      !parts.every(formula)
    )
      throw Error("Use equations of up to 256 characters.");
    g.entries[i] = { a: parts[0], b: parts[1] || "", on: true };
  });
  if (param) {
    if (
      !Array.isArray(range) ||
      range.length !== 3 ||
      !range.every(Number.isFinite)
    )
      throw Error("Enter a finite parameter range.");
    g.domain = range.map(String);
  }
  if (bounds) {
    if (
      !Array.isArray(bounds) ||
      bounds.length !== 4 ||
      !bounds.every(Number.isFinite)
    )
      throw Error("Check the graph window.");
    updateFrame(g.view, frame(...bounds));
  }
  g.example = false;
  buildSeries({ ...s, type, graphs: { ...s.graphs, [type]: g } });
  (s.previousGraphs ??= {})[type] ??= s.graphs[type];
  s.graphs[type] = g;
  s.type = type;
  s.editingCurve = 0;
}
export function mountEquations(host, ctx) {
  const { state: s, button, open, focus } = ctx;
  const g = s.graphs[s.type],
    type = s.type;
  const group = row(host, "calc-type");
  for (const [key, title] of Object.entries(graphNames)) {
    const option = button(group, title, () => {
      s.type = key;
      open("Y=");
    });
    option.setAttribute("aria-pressed", String(key === type));
  }
  if (type === "Seq")
    button(row(host, "calc-equation-tools"), "Cobweb and phase plots", () =>
      open("SequenceView"),
    );
  if (type === "Func" || s.previousGraphs?.[type]) {
    const tools = row(host, "calc-equation-tools");
    if (type === "Func") {
      button(tools, "Piecewise", () => open("Pieces"));
      el(tools, "small", "Choose <, ≤, > or ≥ to shade a region.");
    }
    if (s.previousGraphs?.[type])
      button(tools, "Restore previous equations", () => {
        s.graphs[type] = s.previousGraphs[type];
        delete s.previousGraphs[type];
        s.editingCurve = 0;
        open("Y=");
      });
  }
  if (g.domain.length) {
    const fields = el(host, "div", "", "calc-range");
    const symbol = graphTypes[type];
    g.domain.forEach((value, i) => {
      const input = field(
        fields,
        symbol + [" min", " max", " step"][i],
        "text",
        value,
        50,
      );
      input.oninput = () => {
        g.domain[i] = input.value;
        delete g.view.paramTable;
        delete g.view.traceT;
        if (type === "Seq" && i === 0 && Number.isInteger(+input.value))
          g.view.start = +input.value;
      };
    });
  }
  if (type === "Seq")
    el(
      host,
      "p",
      "Use n or previous terms such as u(n−1). For a two-term recurrence, enter two initial values separated by a comma.",
    );
  const plots = el(host, "div", "", "calc-plots"),
    boxes = [];
  g.entries.forEach((entry, i) => {
    const name = nameFor(type, i);
    const line = el(plots, "div", "", "calc-curve");
    line.style.setProperty("--plot", ink(entry.color ?? i));
    const toggle = button(
      line,
      name,
      () => {
        entry.on = !entry.on;
        paint();
      },
      "calc-enable",
    );
    function paint() {
      toggle.setAttribute("aria-pressed", String(entry.on));
      toggle.title = (entry.on ? "Hide " : "Show ") + name;
      line.classList.toggle("calc-muted", !entry.on);
    }
    paint();
    if (type === "Func") {
      const relation = el(line, "select");
      relation.setAttribute("aria-label", name + " relation");
      for (const op of relations) el(relation, "option", op).value = op;
      relation.value = entry.relation ?? "=";
      relation.onchange = () => {
        entry.relation = relation.value;
        s.editingCurve = i;
        entry.on = true;
        paint();
      };
    }
    function input(key, label, placeholder) {
      const box = el(line, "input");
      box.type = "text";
      box.dataset.variable = graphTypes[type];
      box.autocomplete = "off";
      box.spellcheck = false;
      box.maxLength = 256;
      box.setAttribute("aria-label", label);
      box.placeholder = placeholder;
      box.value = entry[key];
      if (type === "Func")
        box.onfocus = () => {
          s.editingCurve = i;
        };
      box.oninput = () => {
        entry[key] = box.value;
        if (!i) g.example = false;
        if (!entry.on && box.value) {
          entry.on = true;
          paint();
        }
      };
      boxes.push(box);
      return box;
    }
    const x = input(
      "a",
      type === "Param" ? "X" + (i + 1) + "(t)" : name,
      type === "Param"
        ? "X" + (i + 1) + "(t)"
        : name + "(" + graphTypes[type] + ")",
    );
    if (type === "Param")
      input("b", "Y" + (i + 1) + "(t)", "Y" + (i + 1) + "(t)");
    if (type === "Seq")
      input("b", "Initial values of " + name, "Initial values");
    button(
      line,
      "×",
      () => {
        entry.a = entry.b = "";
        delete entry.relation;
        delete entry.color;
        delete entry.style;
        g.example = false;
        open("Y=");
        focus(host.querySelectorAll(".calc-curve")[i].querySelector("input"));
      },
      "calc-delete",
    ).setAttribute("aria-label", "Clear " + name);
    if (i === (type === "Func" ? (s.editingCurve ?? 0) : 0))
      focus(x, g.example && !i);
  });
  const actions = row(host, "calc-eqn-actions");
  button(actions, "Plot equations", () => open("Graph"), "calc-action");
  button(actions, "View table", () => open("Table"));
  el(
    host,
    "p",
    "Select a colored label to hide its curve. Use ↑ and ↓ to switch fields.",
  );
  return {
    press(key) {
      if (key === "Enter") {
        open("Graph");
        return true;
      }
      if (["Up", "Down"].includes(key)) {
        const fields = [...host.querySelectorAll("input")],
          index = fields.indexOf(document.activeElement);
        focus(
          fields[
            (index + fields.length + (key === "Up" ? -1 : 1)) % fields.length
          ],
          true,
        );
        return true;
      }
      return false;
    },
  };
}
