import { el, field } from "../study/dom.js";
import { readMatrix, matrixNames, maxDim } from "./data-matrix.js";
import { fmt, listNames, numeric, readList } from "./data-stats.js";

const modes = [
  "Swap rows",
  "Multiply row",
  "Add rows",
  "Add scaled row",
  "Column → list",
  "Lists → matrix",
];

function position(text, length, name) {
  const k = numeric(text);
  if (!Number.isInteger(k) || k < 1 || k > length)
    throw Error("Choose a " + name + " from 1 to " + length + ".");
  return k - 1;
}
// Always construct and validate a separate result before replacing a draft.
export function rowOperation(matrix, mode, from, to, scale) {
  const rows = readMatrix(matrix);
  if (!modes.slice(0, 4).includes(mode)) throw Error("Choose a row operation.");
  const a = position(from, rows.length, "row");
  const b = mode === "Multiply row" ? a : position(to, rows.length, "row");
  if (mode !== "Multiply row" && a === b)
    throw Error("Choose two different rows.");
  if (mode === "Swap rows") [rows[a], rows[b]] = [rows[b], rows[a]];
  else {
    const k = mode === "Add rows" ? 1 : numeric(scale);
    rows[b] = rows[a].map((v, i) => k * v + (a === b ? 0 : rows[b][i]));
  }
  return readMatrix(rows);
}
export function columnsToMatrix(columns) {
  if (!Array.isArray(columns) || !columns.length || columns.length > 6)
    throw Error("Select one to six lists.");
  const data = columns.map((col) => readList(col));
  const n = data[0].length;
  if (!n || n > maxDim || data.some((col) => col.length !== n))
    throw Error("Use lists with equal lengths of 1 to 20 values.");
  return readMatrix(
    Array.from({ length: n }, (_, i) => data.map((col) => col[i])),
  );
}
export function matrixColumn(rows, index) {
  const data = readMatrix(rows);
  const j = position(index, data[0].length, "column");
  return data.map((row) => row[j]);
}

export function mountRowTools(host, ctx, enterHandlers) {
  const { state, button, open, setList, message } = ctx;
  const ui = state.dataUI,
    current = ui.first;
  const root = el(host, "details", "", "cmx-tools");
  el(root, "summary", "Row operations and list transfers");
  const controls = el(root, "div", "", "cd-fields");
  const pick = (owner, label, choices, selected) => {
    const change = el(el(owner, "label", label), "select");
    change.setAttribute("aria-label", label);
    for (const text of choices) el(change, "option", text).value = text;
    change.value = selected;
    return change;
  };
  const operation = pick(controls, "Row or transfer", modes, modes[0]);
  const options = el(root, "div", "", "cd-fields");
  const preview = el(root, "div", "", "cmx-review");
  preview.setAttribute("role", "status");
  const matrix = () => ui.matrixDrafts[current] ?? state.matrices[current];
  const listLabel = (label, i) =>
    label + (state.listNames?.[i] ? " · " + state.listNames[i] : "");
  const labels = listNames.map(listLabel);
  const clear = () => preview.replaceChildren();
  function render() {
    options.replaceChildren();
    clear();
    const mode = operation.value;
    let a, b, k, col, lists;
    if (mode === "Lists → matrix") {
      lists = listNames.map((label, i) =>
        field(options, labels[i], "checkbox", i < 2),
      );
    } else if (mode === "Column → list")
      col = field(options, "Column", "text", "1", 2);
    else {
      a = field(
        options,
        mode === "Multiply row" ? "Row" : "Source row",
        "text",
        "1",
        2,
      );
      if (mode !== "Multiply row")
        b = field(
          options,
          mode === "Swap rows" ? "Other row" : "Add to row",
          "text",
          "2",
          2,
        );
      if (mode === "Multiply row" || mode === "Add scaled row")
        k = field(options, "Multiplier", "text", "2", 30);
    }
    const dest = col
      ? pick(options, "Target list", labels, labels[0])
      : pick(options, "Target matrix", matrixNames, ui.store || "C");
    function load() {
      if (col) return matrixColumn(matrix(), col.value);
      if (lists)
        return columnsToMatrix(ui.drafts.filter((_, i) => lists[i].checked));
      return rowOperation(matrix(), mode, a.value, b?.value, k?.value);
    }
    function check() {
      clear();
      try {
        const values = load();
        const j = dest.selectedIndex,
          key = dest.value;
        const line = el(preview, "div", "", "cd-fields");
        const name = col ? key : "[" + key + "]";
        const old = col
          ? ui.drafts[j]
          : (ui.matrixDrafts[key] ?? state.matrices[key]);
        const occupied = old?.flat().some((v) => String(v).trim());
        el(
          line,
          "strong",
          col
            ? values.length + " values"
            : values.length + " × " + values[0].length,
        );
        button(
          line,
          (occupied ? "Replace " : "Store in ") + name,
          () => {
            // A source grid can still change after previewing.
            if (JSON.stringify(values) !== JSON.stringify(load())) {
              check();
              message("Values changed. Check the new preview.", true);
              return;
            }
            if (col) {
              setList(j, values);
              open("List");
            } else {
              state.matrices[key] = values;
              ui.matrixDrafts[key] = values.map((row) => row.map(String));
              ui.first = key;
              ui.mRow = ui.mCol = 0;
              open("Matrix");
            }
            message("Saved in " + name + ".");
          },
          "calc-action",
        );
        const table = el(el(preview, "div", "", "cd-grid cd-matrix"), "table");
        for (const row of col ? values.map((v) => [v]) : values) {
          const tr = el(table, "tr");
          for (const value of row) el(tr, "td", fmt(value));
        }
      } catch (error) {
        el(preview, "p", error.message, "cd-error");
      }
    }
    button(options, "Preview result", check);
    for (const box of [a, b, k, col]) if (box) enterHandlers?.set(box, check);
    options.oninput = clear;
    dest.onchange = clear;
  }
  operation.onchange = render;
  render();
}
