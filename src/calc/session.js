import { newGraphs, graphTypes, relations } from "./equations.js";
import { validateStatPlots } from "./data-plot.js";
import { pair, valid } from "./numbers.js";
import { frame, updateFrame } from "./plot-geometry.js";
import Papa from "papaparse";
import { curveColors, curveStyles } from "./graph-style.js";

export function newSession() {
  return {
    type: "Func",
    complex: "Real",
    style: "Normal",
    notation: "Textbook",
    places: -1,
    degrees: false,
    ans: 0,
    variables: {},
    lists: Array.from({ length: 6 }, () => []),
    listNames: Array(6).fill(""),
    matrices: {},
    graphs: newGraphs(),
    input: "",
    history: [],
  };
}
export function exportMemory(s) {
  const {
    type,
    complex,
    style,
    places,
    degrees,
    ans,
    variables,
    lists,
    matrices,
  } = s;
  const graphs = Object.fromEntries(
    Object.entries(s.graphs).map(([key, g]) => {
      const { entries, domain, view } = g;
      return [
        key,
        {
          entries,
          domain,
          bounds: view.bounds,
          savedWindow: view.savedWindow,
          plotFormat: view.plotFormat,
        },
      ];
    }),
  );
  return JSON.stringify(
    {
      format: "MunchCalc/1",
      notation: s.notation,
      type,
      complex,
      style,
      places,
      degrees,
      ans,
      variables,
      lists,
      ...(s.listNames?.some(Boolean) ? { listNames: s.listNames } : {}),
      ...(s.statPlots ? { statPlots: validateStatPlots(s.statPlots) } : {}),
      matrices,
      graphs,
    },
    null,
    2,
  );
}
// Build an isolated snapshot. Reject the whole import before assigning a
// single value if a field is unrecognized, out of range or invalid.
export function readMemory(text) {
  const check = (ok) => {
    if (!ok)
      throw Error("Choose a valid MunchCalc memory JSON file under 1 MB.");
  };
  check(typeof text === "string" && text.length <= 1_000_000);
  let doc;
  try {
    doc = JSON.parse(text);
  } catch {
    check(false);
  }
  const object = (o) => o && typeof o === "object" && !Array.isArray(o);
  const vector = (v, k) => Array.isArray(v) && v.length === k;
  const string = (v) => typeof v === "string" && v.length <= 256;
  const scalar = (v) => {
    check(valid(v));
    return typeof v === "number" ? v : pair(v.re, v.im);
  };
  const numbers = (v, max) =>
    Array.isArray(v) && v.length <= max && v.every(Number.isFinite);
  const s = newSession();
  check(
    object(doc) &&
      doc.format === "MunchCalc/1" &&
      Number.isInteger(doc.places) &&
      doc.places >= -1 &&
      doc.places <= 9,
  );
  check(
    ["Normal", "Sci", "Eng", "Fraction"].includes(doc.style) &&
      ["Real", "a+bi", "Polar"].includes(doc.complex) &&
      typeof doc.type === "string" &&
      Object.hasOwn(graphTypes, doc.type) &&
      typeof doc.degrees === "boolean",
  );
  for (const key of ["type", "places", "style", "complex", "degrees"])
    s[key] = doc[key];
  if (doc.notation !== undefined) {
    check(["Classic", "Textbook"].includes(doc.notation));
    s.notation = doc.notation;
  }
  const matrix = (v) =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 20 &&
    v.every(
      (row) => numbers(row, 20) && row.length > 0 && row.length === v[0].length,
    );
  if (Array.isArray(doc.ans)) {
    check((doc.ans.length > 0 && numbers(doc.ans, 999)) || matrix(doc.ans));
    s.ans = doc.ans;
  } else s.ans = scalar(doc.ans);
  check(
    object(doc.variables) &&
      object(doc.matrices) &&
      vector(doc.lists, 6) &&
      object(doc.graphs),
  );
  for (const [k, v] of Object.entries(doc.variables)) {
    // Earlier builds saved an uppercase Θ assignment under a literal θ.
    const name = k === "θ" ? "theta" : k;
    check(/^(?:[a-z]|theta)$/.test(name) && !Object.hasOwn(s.variables, name));
    s.variables[name] = scalar(v);
  }
  for (const [key, v] of Object.entries(doc.matrices)) {
    check(/^[A-J]$/.test(key) && matrix(v));
    s.matrices[key] = v;
  }
  if (doc.statPlots !== undefined)
    s.statPlots = validateStatPlots(doc.statPlots);
  if (doc.listNames !== undefined) {
    check(
      vector(doc.listNames, 6) &&
        doc.listNames.every(
          (n) =>
            typeof n === "string" &&
            (!n || (/^[A-Z][A-Z0-9]{0,7}$/.test(n) && !/^L[1-6]$/.test(n))),
        ),
    );
    const used = doc.listNames.filter(Boolean);
    check(new Set(used).size === used.length);
    s.listNames = doc.listNames.slice();
  }
  for (const [i, list] of doc.lists.entries()) {
    check(numbers(list, 999));
    s.lists[i] = list;
  }
  const color = (i) => Number.isInteger(i) && i >= 0 && i < curveColors.length;
  function bounds(value) {
    check(object(value));
    const { xmin, xmax, ymin, ymax, xscl, yscl, traceStep } = value;
    const values = [xmin, xmax, ymin, ymax, xscl, yscl, traceStep];
    check(values.every(Number.isFinite));
    return frame(...values);
  }
  for (const [key, g] of Object.entries(s.graphs)) {
    const v = doc.graphs[key];
    check(
      object(v) &&
        vector(v.domain, g.domain.length) &&
        v.domain.every((d) => string(d) && d.length <= 50) &&
        vector(v.entries, g.entries.length),
    );
    g.domain = v.domain;
    g.entries = v.entries.map((e) => {
      check(
        object(e) && string(e.a) && string(e.b) && typeof e.on === "boolean",
      );
      const entry = { a: e.a, b: e.b, on: e.on };
      if (e.relation !== undefined) {
        check(key === "Func" && relations.includes(e.relation));
        entry.relation = e.relation;
      }
      if (e.color !== undefined) {
        check(color(e.color));
        entry.color = e.color;
      }
      if (e.style !== undefined) {
        check(curveStyles.includes(e.style));
        entry.style = e.style;
      }
      return entry;
    });
    g.example = false;
    if (v.bounds !== undefined) updateFrame(g.view, bounds(v.bounds));
    if (v.savedWindow !== undefined) g.view.savedWindow = bounds(v.savedWindow);
    if (v.plotFormat !== undefined) {
      check(object(v.plotFormat));
      const { grid, style, axes, numbers, shading } = v.plotFormat;
      check(
        ["Lines", "Dots", "Off"].includes(grid) &&
          curveStyles.includes(style) &&
          typeof axes === "boolean" &&
          typeof numbers === "boolean",
      );
      const format = { grid, style, axes, numbers };
      if (shading !== undefined) {
        check(["Individual", "Union", "Intersection"].includes(shading));
        format.shading = shading;
      }
      for (const name of ["gridColor", "axesColor"]) {
        const value = v.plotFormat[name];
        if (value !== undefined) {
          check(color(value));
          format[name] = value;
        }
      }
      g.view.plotFormat = format;
    }
  }
  return s;
}
export const historyCSV = (history) =>
  Papa.unparse(
    [
      ["Expression", "Result", "Angle"],
      ...history.map(({ input, text, angle }) => [input, text, angle]),
    ],
    { escapeFormulae: true, quotes: true },
  );
