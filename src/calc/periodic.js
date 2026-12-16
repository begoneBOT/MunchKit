import { el, row } from "../study/dom.js";
import { elements, findElements, formulaMass } from "./elements.js";

const format = (value) => String(+value.toPrecision(10));
export function mountPeriodic(host, ctx) {
  const { state, button, open, focus } = ctx;
  const s = (state.periodicUI ??= {
    z: 6,
    query: "",
    formula: "H₂O",
    mass: false,
  });
  const root = el(host, "div", "", "cp-panel");
  const top = row(root, "cp-head");
  button(top, "‹ Apps", () => open("Apps"));
  const lookup = button(top, "Elements", () => switchView(false));
  const mass = button(top, "Molar mass", () => switchView(true));
  const browse = el(root, "div");
  const search = row(browse, "cp-search");
  const query = el(search, "input");
  query.setAttribute("aria-label", "Find an element");
  query.type = "text";
  query.placeholder = "Name, symbol or atomic number";
  query.maxLength = 40;
  query.autocomplete = "off";
  query.spellcheck = false;
  query.value = s.query;
  button(search, "Clear", () => {
    query.value = "";
    query.oninput();
    focus(query);
  });
  const details = el(browse, "div", "", "cp-details");
  details.setAttribute("aria-live", "polite");
  const results = el(browse, "div", "", "cp-results");
  const scroll = el(browse, "div", "", "cp-scroll");
  const grid = el(scroll, "div", "", "cp-grid");
  const inputPanel = el(root, "div");
  const formulaRow = row(inputPanel, "cp-search");
  const formula = el(formulaRow, "input");
  formula.setAttribute("aria-label", "Chemical formula");
  formula.maxLength = 120;
  formula.type = "text";
  formula.spellcheck = false;
  formula.autocomplete = "off";
  formula.placeholder = "Ca(OH)2";
  formula.value = s.formula;
  button(formulaRow, "Calculate mass", calculate, "calc-action");
  const extras = row(inputPanel, "cp-extras");
  for (const text of ["H₂O", "Ca(OH)₂", "CuSO₄·5H₂O"])
    button(extras, text, () => {
      s.formula = formula.value = text;
      calculate();
      focus(formula, true);
    });
  button(extras, "·", () => {
    focus(formula);
    ctx.insert("·");
  });
  const summary = el(inputPanel, "div", "", "cp-summary");
  summary.setAttribute("role", "status");
  el(
    inputPanel,
    "p",
    "Use element symbols with exact capitalization, whole counts and optional parentheses. Separate a hydrate with ·. Only neutral formulas with standard weights are supported.",
  );
  el(
    root,
    "small",
    "Source · CIAAW 2024 abridged standard atomic weights. Molar masses are approximate.",
  );
  let filtered = [];
  const cells = elements.map((e) => {
    const b = button(grid, e.symbol, () => choose(e), "cp-cell");
    b.setAttribute("aria-label", e.z + " " + e.name);
    b.title = e.z + " · " + e.symbol + " · " + e.name;
    b.style.gridArea = e.row + " / " + e.column;
    b.dataset.family = !e.group
      ? "series"
      : e.group === 18
        ? "noble"
        : e.group <= 2 && e.z > 1
          ? "left"
          : e.group <= 12 && e.z > 1
            ? "middle"
            : "right";
    return b;
  });
  el(grid, "small", "57–71", "cp-la");
  el(grid, "small", "89–103", "cp-ac");
  function choose(e) {
    if (!e) return;
    s.z = e.z;
    details.replaceChildren();
    const tile = el(details, "div", "", "cp-tile");
    el(tile, "small", String(e.z));
    el(tile, "strong", e.symbol);
    const note = el(details, "div");
    el(note, "strong", e.name);
    el(
      note,
      "small",
      "Period " +
        e.period +
        " · " +
        (e.group
          ? "Group " + e.group
          : e.period === 6
            ? "Lanthanoid"
            : "Actinoid"),
    );
    el(
      note,
      "span",
      e.weight ? e.weight + " ± " + e.uncertainty : "No standard atomic weight",
    );
    const actions = row(details);
    if (e.weight) button(actions, "Weight → Ans", () => put(+e.weight, e.name));
    button(actions, "Use " + e.symbol, () => {
      s.formula = formula.value = e.symbol;
      switchView(true);
      formula.setSelectionRange(formula.value.length, formula.value.length);
    });
    cells.forEach((b, i) => {
      const selected = i + 1 === e.z;
      b.setAttribute("aria-pressed", String(selected));
      b.tabIndex = selected ? 0 : -1;
    });
    const b = cells[e.z - 1];
    if (
      b.offsetLeft < scroll.scrollLeft ||
      b.offsetLeft + b.offsetWidth > scroll.scrollLeft + scroll.clientWidth
    )
      scroll.scrollLeft =
        b.offsetLeft - (scroll.clientWidth - b.offsetWidth) / 2;
  }
  query.oninput = () => {
    s.query = query.value;
    filtered = findElements(s.query);
    results.replaceChildren();
    const search = s.query.trim();
    scroll.hidden = !!search;
    if (!search) choose(elements[s.z - 1]);
    else if (filtered.length) {
      choose(filtered[0]);
      for (const e of filtered) {
        const b = button(results, e.symbol + " · " + e.name, () => choose(e));
        b.title = String(e.z);
      }
    } else {
      details.replaceChildren();
      el(details, "p", "No element found. Try Fe, iron or 26.");
    }
  };
  function put(value, label) {
    ctx.setAnswer(value);
    ctx.message(label + " saved in Ans.");
  }
  function calculate() {
    summary.replaceChildren();
    if (!formula.value.trim()) return;
    try {
      const { parts, total } = formulaMass(formula.value);
      const strip = row(summary);
      el(strip, "strong", format(total) + " g/mol");
      button(strip, "Mass → Ans", () => put(total, "Molar mass"));
      button(strip, "Composition CSV", () => {
        const rows = [
          ["Element", "Count", "Mass (g/mol)", "Mass (%)"],
          ...parts.map((p) => [
            p.element.symbol,
            p.count,
            format(p.mass),
            format(p.percent),
          ]),
          [
            "Total",
            parts.reduce((sum, p) => sum + p.count, 0),
            format(total),
            100,
          ],
        ];
        const csv = rows.map((line) => line.join(",")).join("\r\n") + "\r\n";
        ctx.download(
          "MunchCalc-composition.csv",
          new Blob([csv], { type: "text/csv;charset=utf-8" }),
        );
      });
      const table = el(summary, "table");
      const head = el(table, "tr");
      for (const text of ["Element", "Atoms", "g/mol", "Mass %"])
        el(head, "th", text);
      for (const p of parts) {
        const line = el(table, "tr");
        for (const text of [
          p.element.symbol,
          p.count,
          format(p.mass),
          format(+p.percent.toPrecision(5)),
        ])
          el(line, "td", String(text));
      }
    } catch (error) {
      el(summary, "p", error.message, "calc-error");
    }
  }
  formula.oninput = () => {
    s.formula = formula.value;
    calculate();
  };
  function switchView(on) {
    s.mass = on;
    inputPanel.hidden = !on;
    browse.hidden = on;
    mass.setAttribute("aria-pressed", String(on));
    lookup.setAttribute("aria-pressed", String(!on));
    if (on) calculate();
    else query.oninput();
    focus(on ? formula : query, true);
  }
  switchView(s.mass);
  return {
    press(key) {
      if (key === "Enter") {
        if (s.mass) calculate();
        else if (filtered.length)
          choose(filtered.find((e) => e.z === s.z) || filtered[0]);
        return true;
      }
      if (
        s.mass ||
        !filtered.length ||
        !["Left", "Right", "Up", "Down"].includes(key)
      )
        return false;
      const index = filtered.findIndex((e) => e.z === s.z);
      const step = key === "Left" || key === "Up" ? -1 : 1;
      const current = filtered[index];
      let next = filtered[(index + step + filtered.length) % filtered.length];
      if (!s.query && current && (key === "Up" || key === "Down")) {
        const column = elements
          .filter((e) => e.column === current.column)
          .sort((a, b) => a.row - b.row);
        next =
          column[
            (column.indexOf(current) + step + column.length) % column.length
          ];
      }
      choose(next);
      if (!s.query) focus(cells[next.z - 1]);
      return true;
    },
  };
}
