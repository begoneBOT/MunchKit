import { el, row } from "../study/dom.js";
import { compile, formatNumber as fmt } from "./math.js";
import {
  tableCSV,
  tableRows,
  domain,
  variableName,
  boundary,
  boundaryColumn,
} from "./plot-geometry.js";

const contexts = new WeakMap();
export function setMathContext(root, { degrees, ans, variables }) {
  contexts.set(root, { degrees, ans, variables, variable: false });
}
export function numberBox(parent, label, value) {
  const field = el(el(parent, "label", label), "input");
  field.type = "text";
  field.inputMode = "decimal";
  field.maxLength = 128;
  field.autocomplete = "off";
  field.spellcheck = false;
  field.value = String(value);
  field.setAttribute("aria-label", label);
  field.dataset.plotNumber = label;
  return field;
}
export function value(input) {
  try {
    const text = input.value.trim();
    const n = compile(
      text,
      contexts.get(input.closest(".calc-plot")) ?? { variable: false },
    )();
    if (Number.isFinite(n)) return n;
  } catch {}
  throw Error(
    "Enter a finite number for " + input.getAttribute("aria-label") + ".",
  );
}
export function pick(parent, label, options, initial) {
  const select = el(el(parent, "label", label), "select");
  select.setAttribute("aria-label", label);
  for (const text of options)
    el(select, "option", String(text)).value = String(text);
  if (options.map(String).includes(String(initial)))
    select.value = String(initial);
  return select;
}
export function note(host) {
  const output = el(host, "p", "", "plot-note");
  output.setAttribute("role", "status");
  return (text = "", bad = false) => {
    output.textContent = text;
    output.classList.toggle("plot-error", bad);
  };
}
export function checked(report, fn) {
  return (...args) => {
    report();
    try {
      const result = fn(...args);
      if (result?.catch) result.catch((e) => report(e.message, true));
      return result;
    } catch (e) {
      report(e.message, true);
    }
  };
}
export function tableColumns(s, i, csv = false) {
  if (!s.param) return [boundaryColumn(s, csv === true)];
  const k = s.name.match(/\d+$/)?.[0] ?? String(i + 1);
  return [
    ...(s.polar && typeof s.radius === "function" ? ["R" + k] : []),
    "X" + k,
    "Y" + k,
  ];
}
export function table(host, { view, series, button, download, open, mode }) {
  const symbol = variableName(series[0]);
  const traceKey = symbol === "x" ? "traceX" : "traceT";
  const state =
    symbol === "x"
      ? view
      : (view.paramTable ??= {
          start: domain(series[0])[0],
          step: domain(series[0])[2],
        });
  const header = series.flatMap((s, i) => tableColumns(s, i));
  const csvHeader = series.flatMap((s, i) => tableColumns(s, i, true));
  const inks = series.flatMap((s, i) => tableColumns(s, i).map(() => s.ink));
  const controls = row(host, "plot-table-fields");
  const start = numberBox(controls, "Start " + symbol, state.start ?? -4);
  const step = numberBox(controls, "Step", state.step ?? 1);
  const count = pick(controls, "Rows", [10, 20, 50, 100], state.count ?? 10);
  const actions = row(host, "plot-table-nav");
  const box = el(host, "div", "", "calc-table");
  const grid = el(box, "table");
  grid.setAttribute("aria-label", "Function table");
  const report = note(host);
  let offset = 0,
    position = 0,
    anchor = state.start ?? -4,
    lines = [],
    focus = [];
  function cursor(next) {
    position = next;
    for (const [i, tr] of focus.entries()) {
      if (i === position) tr.setAttribute("aria-current", "true");
      else tr.removeAttribute("aria-current");
    }
    const active = focus[position];
    if (active) {
      if (
        active.offsetTop + active.offsetHeight >
        box.scrollTop + box.clientHeight
      )
        box.scrollTop =
          active.offsetTop + active.offsetHeight - box.clientHeight;
      else if (active.offsetTop < box.scrollTop + grid.tHead.offsetHeight)
        box.scrollTop = active.offsetTop - grid.tHead.offsetHeight;
    }
  }
  function render(direction = 0, index = 0) {
    try {
      const n = +count.value;
      const initial = value(start),
        delta = value(step);
      if (!direction || initial !== state.start || state.step !== delta) {
        anchor = initial;
        offset = 0;
      }
      const goal = offset + direction * n;
      const next = tableRows(series, anchor, delta, n, goal);
      offset = goal;
      lines = next;
      focus = [];
      state.start = lines[0][0];
      state.step = delta;
      state.count = n;
      if (direction) start.value = String(state.start);
      grid.replaceChildren();
      const top = el(el(grid, "thead"), "tr");
      el(top, "th", symbol).scope = "col";
      header.forEach((name, i) => {
        const h = el(top, "th", name);
        h.style.color = inks[i];
        h.scope = "col";
      });
      const body = el(grid, "tbody");
      for (const [i, row] of lines.entries()) {
        const tr = el(body, "tr");
        focus.push(tr);
        tr.onclick = () => cursor(i);
        const x = el(tr, "th", String(row[0]));
        x.scope = "row";
        for (const y of row.slice(1)) el(tr, "td", fmt(y));
      }
      cursor(index);
      report(
        (series.some(boundary)
          ? "Inequality columns show boundary values. "
          : "") +
          "A dash marks an undefined value. CSV saves the displayed rows.",
      );
      return true;
    } catch (e) {
      if (!direction) {
        grid.replaceChildren();
        lines = [];
        focus = [];
      }
      report(e.message, true);
      return false;
    }
  }
  function traceRow() {
    let t = lines[position][0];
    if (symbol !== "x" && series[0].range) {
      const [lo, hi] = domain(series[0]);
      if (t < lo - 1e-14 * Math.abs(lo) || t > hi + 1e-14 * Math.abs(hi)) {
        report("Choose a row inside the range set in Y=.", true);
        return;
      }
      t = Math.max(lo, Math.min(t, hi));
    }
    view[traceKey] = t;
    open("Trace");
  }
  start.oninput = step.oninput = count.onchange = () => render();
  button(actions, "Previous", () => render(-1));
  button(actions, "Next", () => render(1));
  if (open)
    button(actions, mode === "TblSet" ? "Show table" : "Trace row", () => {
      if (!lines.length) return render();
      if (mode === "TblSet") return open("Table");
      traceRow();
    });
  if (download)
    button(actions, "Save CSV", () => {
      if (!lines.length) return render();
      download(
        "table.csv",
        new Blob(
          [tableCSV([symbol === "θ" ? "theta" : symbol, ...csvHeader], lines)],
          {
            type: "text/csv;charset=utf-8",
          },
        ),
      );
    });
  if (mode === "TblSet")
    el(
      host,
      "small",
      "A negative step lists decreasing inputs. Use Previous and Next to move by the selected row count.",
      "plot-hint",
    );
  function press(label) {
    if (label === "Left" || label === "Right") {
      render(label === "Left" ? -1 : 1);
      return true;
    }
    if (label === "Down" || label === "Up") {
      if (!lines.length) return true;
      const target = position + (label === "Down" ? 1 : -1);
      if (target < 0) render(-1, lines.length - 1);
      else if (target === lines.length) render(1);
      else cursor(target);
      return true;
    }
    if (label === "Enter") {
      if (!lines.length || mode === "TblSet") {
        if (render() && open) open("Table");
      } else if (open) {
        traceRow();
      }
      return true;
    }
    if (label === "Clear") {
      cursor(0);
      return true;
    }
    return false;
  }
  render();
  return { press };
}
