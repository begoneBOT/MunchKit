import { el, field, row } from "../study/dom.js";
import { argsOf, optionsOf } from "./formula.js";
import { compile } from "./math.js";

// Reopen templates containing nested calls without splitting inner commas.
export function pieceFields(text, example = false) {
  const matched = /^piecewise\s*\((.*)\)$/i.exec(text.trim());
  if (matched) {
    try {
      const parts = argsOf(matched[1]);
      if (parts.length >= 2 && parts.length <= 21) {
        const fallback = parts.length % 2 ? parts.pop() : "";
        const rows = [];
        for (let i = 0; i < parts.length; i += 2)
          rows.push([parts[i], parts[i + 1]]);
        return { rows, fallback };
      }
    } catch {
      /* Keep malformed text editable. */
    }
  }
  if (text.trim() && !example) return { rows: [[text, ""]], fallback: "" };
  return {
    rows: [
      ["−x", "x<0"],
      ["x²", "x≥0"],
    ],
    fallback: "",
  };
}

export function buildPieces(s, index, { rows, fallback }) {
  if (!rows.length || rows.length > 10) throw Error("Use 1 to 10 pieces.");
  const args = [];
  rows.forEach(([value, test], i) => {
    if (!value.trim() || !test.trim())
      throw Error("Enter a value and a condition for piece " + (i + 1) + ".");
    // A comma at the top level would silently change the pair order.
    for (const text of [value, test]) {
      if (argsOf(text).length !== 1)
        throw Error("Use one expression per field.");
      args.push(text.trim());
    }
  });
  if (fallback.trim()) {
    if (argsOf(fallback).length !== 1)
      throw Error("Use one fallback expression.");
    args.push(fallback.trim());
  }
  const expression = "piecewise(" + args.join(",") + ")";
  const g = s.graphs.Func;
  if (!g.entries[index]) throw Error("Choose Y1 to Y10.");
  const entries = g.entries.slice();
  entries[index] = { ...entries[index], a: expression };
  const check = { ...s, graphs: { ...s.graphs, Func: { ...g, entries } } };
  compile(expression, optionsOf(check, "x", expression));
  return expression;
}

export function mountPieces(host, ctx) {
  const { state: s, button, open, focus } = ctx;
  const g = s.graphs.Func,
    index = s.editingCurve ?? 0,
    entry = g.entries[index];
  const name = "Y" + (index + 1);
  const draft = pieceFields(entry.a, index === 0 && g.example);
  const head = row(host, "calc-equation-tools");
  el(head, "strong", name + " " + (entry.relation || "=") + " {");
  button(head, "Cancel", () => open("Y="));
  button(head, "Save to " + name, () => save(false));
  button(head, "Graph pieces", () => save(true), "calc-action");
  const note = el(
    host,
    "p",
    "First matching condition wins. Leave Otherwise blank for a gap.",
  );
  const keys = row(host, "calc-piece-ops");
  for (const op of ["x", "<", "≤", "=", "≠", "≥", ">"])
    button(keys, op, () => ctx.insert(op));
  const table = el(host, "div", "", "calc-pieces");
  const actions = row(host, "calc-equation-tools");
  const add = button(actions, "+ Add piece", () => {
    if (draft.rows.length >= 10) return;
    draft.rows.push(["", ""]);
    draw(draft.rows.length - 1);
  });
  const count = el(actions, "small");
  const otherwise = field(
    host,
    "Otherwise (optional)",
    "text",
    draft.fallback,
    256,
  );
  otherwise.placeholder = "Example: 0";
  otherwise.dataset.variable = "x";
  otherwise.oninput = () => {
    draft.fallback = otherwise.value;
  };
  function draw(at) {
    table.replaceChildren();
    const left = [];
    draft.rows.forEach((pair, i) => {
      const line = el(table, "div", "", "calc-piece");
      pair.forEach((value, k) => {
        const box = field(
          line,
          (k ? "When " : "Value ") + (i + 1),
          "text",
          value,
          256,
        );
        if (!k) left.push(box);
        box.dataset.variable = "x";
        box.spellcheck = false;
        box.placeholder = k ? "0≤x<3" : "x²";
        box.oninput = () => {
          pair[k] = box.value;
        };
      });
      const remove = button(
        line,
        "×",
        () => {
          if (draft.rows.length === 1) return;
          draft.rows.splice(i, 1);
          draw(Math.min(i, draft.rows.length - 1));
        },
        "calc-piece-remove",
      );
      remove.setAttribute("aria-label", "Remove piece " + (i + 1));
      remove.disabled = draft.rows.length === 1;
    });
    count.textContent = draft.rows.length + " of 10";
    add.disabled = draft.rows.length === 10;
    focus(left[at], true);
  }
  function save(graph) {
    try {
      const expression = buildPieces(s, index, draft);
      ctx.setCurve(expression, index, entry.relation);
      open(graph ? "Graph" : "Y=");
    } catch (error) {
      note.textContent = error.message;
      note.classList.add("calc-error");
      ctx.message(error.message, true);
    }
  }
  draw(0);
  return {
    press(key) {
      if (key === "Enter") {
        save(true);
        return true;
      }
      if (!["Up", "Down"].includes(key)) return false;
      const fields = [...host.querySelectorAll("input")];
      const current = fields.indexOf(document.activeElement);
      const offset = key === "Up" ? -2 : 2;
      focus(
        fields[Math.max(0, Math.min(fields.length - 1, current + offset))],
        true,
      );
      return true;
    },
  };
}
