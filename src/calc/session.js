import { newGraphs, graphTypes } from "./equations.js";
import { pair, valid } from "./numbers.js";
import { frame, updateFrame } from "./plot-geometry.js";
import Papa from "papaparse";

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
      return [key, { entries, domain, bounds: view.bounds }];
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
  s.ans = scalar(doc.ans);
  check(
    object(doc.variables) &&
      object(doc.matrices) &&
      vector(doc.lists, 6) &&
      object(doc.graphs),
  );
  for (const [k, v] of Object.entries(doc.variables)) {
    check(/^(?:[a-z]|theta)$/.test(k));
    s.variables[k] = scalar(v);
  }
  for (const [key, v] of Object.entries(doc.matrices)) {
    check(
      /^[A-J]$/.test(key) && Array.isArray(v) && v.length && v.length <= 20,
    );
    check(
      v.every(
        (row) =>
          numbers(row, 20) && row.length > 0 && row.length === v[0].length,
      ),
    );
    s.matrices[key] = v;
  }
  for (const [i, list] of doc.lists.entries()) {
    check(numbers(list, 999));
    s.lists[i] = list;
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
      return { a: e.a, b: e.b, on: e.on };
    });
    g.example = false;
    if (v.bounds !== undefined) {
      check(object(v.bounds));
      const { xmin, xmax, ymin, ymax, xscl, yscl, traceStep } = v.bounds;
      check(
        [xmin, xmax, ymin, ymax, xscl, yscl, traceStep].every(Number.isFinite),
      );
      updateFrame(g.view, frame(xmin, xmax, ymin, ymax, xscl, yscl, traceStep));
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
