import { el } from "../study/dom.js";
import { formatNumber as fmt } from "./math.js";
import { domain, tableRows, tableCSV, variableName } from "./plot-geometry.js";
import {
  numberBox,
  pick,
  value,
  tableColumns,
  checked,
} from "./plot-controls.js";

// A seven-row band follows the cursor. Keep its original samples in place
// during keyboard navigation and move the band only after leaving it.
export function traceBand(curve, t, step) {
  if (!Number.isFinite(step) || !step)
    throw Error("Enter a finite nonzero step.");
  if (curve.sequence && !Number.isSafeInteger(step))
    throw Error("Use a whole number for sequence step.");
  let first = -3,
    last = 3;
  if (curve.range && (curve.param || curve.sequence)) {
    const [lo, hi] = domain(curve);
    const a = (lo - t) / step,
      b = (hi - t) / step;
    const min = Math.ceil(Math.min(a, b) - 1e-12),
      max = Math.floor(Math.max(a, b) + 1e-12);
    first = Math.max(min, -3);
    last = Math.min(max, first + 6);
    first = Math.max(min, last - 6);
  }
  return tableRows([curve], t, step, last - first + 1, first);
}
export function splitNumber(n, limit = 9) {
  if (!Number.isFinite(n)) return "—";
  if (fmt(n).length <= limit) return fmt(n);
  for (let digits = limit - 1; digits >= 1; digits--) {
    const text = String(+n.toPrecision(digits)).replace("e+", "e");
    if (text.length <= limit) return text;
  }
  return n.toExponential(0).replace("e+", "e");
}
export function splitTable(parent, controls, saves, api) {
  const {
    view,
    series,
    selected,
    choose,
    button,
    download,
    report,
    location,
    move,
  } = api;
  const symbol = variableName(series[0]);
  const state =
    symbol === "x"
      ? view
      : (view.paramTable ??= {
          start: domain(series[0])[0],
          step: domain(series[0])[2],
        });
  const run = (fn) => checked(report, fn);
  const field = numberBox(controls, "Step", state.step ?? 1);
  const selector =
    series.length > 1
      ? pick(
          controls,
          "Function",
          series.map((s) => s.name),
          series[selected()].name,
        )
      : null;
  if (selector) selector.onchange = () => choose(selector.selectedIndex);
  const box = el(parent, "div", "", "calc-table plot-paired-table");
  const grid = el(box, "table");
  grid.setAttribute("aria-label", "Trace values");
  const top = el(el(grid, "thead"), "tr");
  const body = el(grid, "tbody");
  let displayed,
    delta,
    lines = [],
    buttons = [];
  function refresh() {
    const t = location(),
      curve = series[selected()];
    if (selector) selector.selectedIndex = selected();
    const step = value(field);
    let position = lines.findIndex((row) => row[0] === t);
    if (displayed !== curve || step !== delta || position < 0) {
      const rows = traceBand(curve, t, step);
      displayed = curve;
      delta = step;
      state.step = step;
      lines = rows;
      top.replaceChildren();
      const headers = [symbol, ...tableColumns(curve, selected())];
      headers.forEach((name, i) => {
        const cell = el(top, "th", name);
        cell.scope = "col";
        if (i) cell.style.color = curve.ink;
      });
      body.replaceChildren();
      buttons = rows.map((row) => {
        const tr = el(body, "tr");
        tr.onclick = run(() => move(row[0]));
        for (const [i, n] of row.entries()) {
          const cell = el(
            tr,
            i ? "td" : "th",
            splitNumber(n, row.length >= 3 ? 6 : 9),
          );
          cell.title = Number.isFinite(n) ? String(n) : "Undefined";
          if (!i) cell.scope = "row";
        }
        return tr;
      });
      position = rows.findIndex((row) => row[0] === t);
    }
    buttons.forEach((row, i) => {
      if (i === position) row.setAttribute("aria-current", "true");
      else row.removeAttribute("aria-current");
    });
    const active = buttons[position];
    if (active) {
      if (
        active.offsetTop + active.offsetHeight >
        box.scrollTop + box.clientHeight
      )
        box.scrollTop =
          active.offsetTop + active.offsetHeight - box.clientHeight;
      if (active.offsetTop < box.scrollTop + top.offsetHeight)
        box.scrollTop = active.offsetTop - top.offsetHeight;
    }
  }
  function sync() {
    try {
      refresh();
    } catch (e) {
      body.replaceChildren();
      lines = [];
      buttons = [];
      report(e.message, true);
    }
  }
  field.oninput = run(sync);
  if (download) {
    const save = button(
      saves,
      "Save CSV",
      run(() => {
        refresh();
        const header = [
          symbol === "θ" ? "theta" : symbol,
          ...tableColumns(displayed, selected(), true),
        ];
        download(
          "table.csv",
          new Blob([tableCSV(header, lines)], {
            type: "text/csv;charset=utf-8",
          }),
        );
      }),
    );
    save.title = "Save the selected curve and displayed rows";
  }
  return {
    field,
    sync,
    refresh,
    step: () => {
      refresh();
      return delta;
    },
  };
}
