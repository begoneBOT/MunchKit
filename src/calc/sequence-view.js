import { el } from "../study/dom.js";
import { buildSeries } from "./equations.js";
import { compile, formatNumber as fmt } from "./math.js";
import { width, height, frame, project } from "./plot-geometry.js";
import { draw, svgNode, exportMarkup } from "./plot-svg.js";

const limit = 1e11;
const finite = Number.isFinite;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const label = (name, lag = false) => name + (lag ? "(n+1)" : "(n)");

// The Y= evaluator owns seeds and recurrence semantics. A lag plot has one
// fewer pair than its source. Keep invalid rows so paths never bridge holes.
export function sequencePairs(x, y = null) {
  const [first, last] = x.range;
  if (
    !Number.isInteger(first) ||
    !Number.isInteger(last) ||
    last <= first ||
    last - first > 999 ||
    Math.max(Math.abs(first), Math.abs(last)) > 1e6
  )
    throw Error(
      "Choose 2 to 1,000 terms in Y= with indices within ±1,000,000.",
    );
  const rows = Array.from({ length: last - first + Number(!!y) }, (_, i) => {
    const n = first + i;
    const a = x.fn(n),
      b = y ? y.fn(n) : x.fn(n + 1);
    const status =
      !finite(a) || !finite(b)
        ? "Undefined"
        : Math.max(Math.abs(a), Math.abs(b)) > limit
          ? "Outside plot"
          : "";
    return { n, x: a, y: b, status };
  });
  return { x: label(x.name), y: label(y?.name || x.name, !y), lag: !y, rows };
}

// Only offer a continuous rule for an autonomous first-order recurrence.
// Remove N from stored variables as well, so a free index cannot pass as
// a constant. Validate every displayed transition against the real terms.
export function transitionMap(series, state, rows) {
  if (!/^[uvw]$/.test(series.name)) return null;
  let matched = false,
    previous;
  const text = series.text.replace(
    /([uvw])\s*\(\s*n\s*[-−]\s*1\s*\)/gi,
    (source, name) => {
      if (name.toLowerCase() !== series.name) return source;
      matched = true;
      return " previousvalue() ";
    },
  );
  if (!matched) return null;
  const variables = { ...state.variables };
  delete variables.n;
  try {
    const f = compile(text, {
      variable: false,
      comparison: true,
      variables,
      degrees: state.degrees,
      ans: state.ans,
      functions: { previousvalue: [0, () => previous] },
    });
    const fn = (value) => {
      previous = value;
      return f();
    };
    let tested = false;
    for (const row of rows)
      if (!row.status) {
        tested = true;
        if (fn(row.x) !== row.y) return null;
      }
    return tested ? fn : null;
  } catch {
    return null;
  }
}

export function sequenceBounds({ rows, lag }) {
  const points = rows.filter((p) => !p.status);
  if (!points.length) return null;
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  function fit(values) {
    const a = Math.min(...values),
      b = Math.max(...values);
    const middle = (a + b) / 2;
    const span = b - a;
    const radius = span
      ? Math.max(span * 0.61, Math.abs(middle) * 1e-10, 1e-10)
      : Math.max(Math.abs(middle) * 0.2 || 1, 1e-10);
    return [middle - radius, middle + radius];
  }
  if (!lag) {
    const [left, right] = fit(xs),
      [bottom, top] = fit(ys);
    const dx = (right - left) / width,
      dy = (top - bottom) / height;
    // Preserve angles and circular orbits at comparable scales. For unlike
    // units, keep the smaller dimension legible with separate axis scales.
    if (Math.max(dx, dy) > 3 * Math.min(dx, dy))
      return { ...frame(left, right, bottom, top), independent: true };
    const step = Math.max(dx, dy);
    const ax = (left + right) / 2,
      ay = (bottom + top) / 2;
    return frame(
      ax - (width * step) / 2,
      ax + (width * step) / 2,
      ay - (height * step) / 2,
      ay + (height * step) / 2,
    );
  }
  // One shared scale keeps the y = x reference at 45 degrees.
  const [lo, hi] = fit([...xs, ...ys]);
  const border = ((hi - lo) * (width / height - 1)) / 2;
  return frame(lo - border, hi + border, lo, hi);
}

export function pairCSV({ x, y, rows }) {
  const number = (v) => (finite(v) ? String(v) : "");
  return (
    [
      ["n", x, y, "Status"],
      ...rows.map((p) => [p.n, number(p.x), number(p.y), p.status]),
    ]
      .map((r) => r.join(","))
      .join("\r\n") + "\r\n"
  );
}

const xy = (x, y) => +x.toFixed(2) + "," + +y.toFixed(2);
export function pairPaths(rows, p, web, join) {
  let lines = "",
    dots = "",
    last = null;
  for (const row of rows) {
    if (row.status) {
      last = null;
      continue;
    }
    const x = p.x(row.x),
      y = p.y(row.y),
      tip = xy(x, y);
    dots += "M" + tip + "h0.01";
    if (web)
      lines +=
        "M" +
        xy(x, p.y(row.x)) +
        "V" +
        +y.toFixed(2) +
        "H" +
        +p.x(row.y).toFixed(2);
    else if (last && join) lines += "M" + last + "L" + tip;
    last = tip;
  }
  return { lines, dots };
}

const active = "var(--curve2)";
function marker(parent, p, row, web) {
  parent.replaceChildren();
  if (row.status) return;
  const x = p.x(row.x),
    y = p.y(row.y);
  if (web) {
    const { lines } = pairPaths([row], p, true, false);
    svgNode(parent, "path", {
      d: lines,
      stroke: active,
      "stroke-width": 6,
      fill: "none",
    });
    const dx = p.x(row.y) - x,
      dy = y - p.y(row.x);
    // Emphasize the direction of each half-step without covering short steps.
    if (Math.abs(dx) > 36)
      for (const [cx, cy, angle] of [
        [x, y - dy / 2, dy > 0 ? 90 : -90],
        [x + dx / 2, y, dx > 0 ? 0 : 180],
      ])
        svgNode(parent, "path", {
          d: "M-8,-8 L9,0 L-8,8 Z",
          transform: "translate(" + xy(cx, cy) + ") rotate(" + angle + ")",
          fill: active,
        });
  }
  svgNode(parent, "circle", {
    cx: x,
    cy: y,
    r: 11,
    fill: active,
    stroke: "var(--paper)",
    "stroke-width": 4,
  });
}

function paint(svg, data, web, join, map, ink) {
  const bounds = sequenceBounds(data);
  if (!bounds) {
    svg.replaceChildren();
    svgNode(
      svg,
      "text",
      {
        x: width / 2,
        y: height / 2,
        "text-anchor": "middle",
        "font-size": 25,
        fill: "var(--hint)",
      },
      "No finite pairs within ±10¹¹ in this window.",
    );
    return null;
  }
  const p = project(bounds);
  const settings = {
    view: {
      bounds,
      plotFormat: { axes: true, style: "Line", numbers: true, grid: "Lines" },
    },
    series: map
      ? [
          {
            fn: map,
            name: "f(x)",
            text: "next term",
            ink: ink === "var(--curve1)" ? "var(--curve0)" : "var(--curve1)",
          },
        ]
      : [],
    points: [],
  };
  const { marks, cursor } = draw(svg, settings);
  if (data.lag)
    svgNode(marks, "line", {
      x1: p.x(bounds.ymin),
      x2: p.x(bounds.ymax),
      y1: height,
      y2: 0,
      stroke: "var(--hint)",
      "stroke-dasharray": "10 7",
      "stroke-width": 2.5,
    });
  const paths = pairPaths(data.rows, p, web, join);
  for (const [name, d] of Object.entries(paths))
    if (d)
      svgNode(marks, "path", {
        d,
        "data-pairs": name,
        stroke: ink,
        "stroke-width": name === "dots" ? 7 : 3,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
        fill: "none",
        opacity: name === "dots" ? 1 : data.rows.length > 75 ? 0.33 : 0.72,
      });
  return { p, cursor, independent: !!bounds.independent };
}

function select(parent, name, choices, value) {
  const field = el(parent, "select");
  field.setAttribute("aria-label", name);
  for (const [id, caption] of choices) el(field, "option", caption).value = id;
  field.value = value;
  return field;
}
function windowRows(rows, n) {
  const first = clamp(n - rows[0].n - 12, 0, Math.max(0, rows.length - 25));
  return rows.slice(first, first + 25);
}

export function mountSequenceView(host, ctx) {
  const { state, button, open, download } = ctx;
  const view = state.graphs.Seq.view;
  const ui = (state.sequenceViewUI ??= { web: true, join: true });
  const root = el(host, "section", "", "sq-panel");
  const top = el(root, "div", "", "sq-row");
  button(top, "‹ Y=", () => open("Y="));
  const body = el(root, "div", "", "sq-body");
  let move;
  function refresh() {
    move = null;
    body.replaceChildren();
    while (top.children.length > 1) top.lastChild.remove();
    let series;
    try {
      series = buildSeries({ ...state, type: "Seq" });
      if (!series.length)
        throw Error("Enter and enable a sequence in Y= first.");
    } catch (e) {
      el(body, "p", e.message, "calc-error");
      return;
    }
    const choices = series.map((s) => [s.name, label(s.name)]);
    const x =
      series.find((s) => s.name === (view.plotFunction || ui.x)) || series[0];
    const others = series.filter((s) => s !== x);
    const y =
      ui.web || ui.y === "next"
        ? null
        : others.find((s) => s.name === ui.y) || others[0] || null;
    const data = sequencePairs(x, y);
    const web = ui.web;
    const next = label(x.name, true);
    const title =
      (web ? "Cobweb" : "Phase") + " · x = " + data.x + " · y = " + data.y;
    const curve = web ? transitionMap(x, state, data.rows) : null;
    for (const [mode, name] of [
      [true, "Cobweb"],
      [false, "Phase"],
    ]) {
      const tab = button(top, name, () => {
        ui.web = mode;
        refresh();
      });
      tab.setAttribute("aria-pressed", String(mode === web));
    }
    const axes = el(body, "div", "", "sq-row sq-axes");
    const h = select(
      axes,
      "x axis",
      choices.map(([k, t]) => [k, "x = " + t]),
      x.name,
    );
    h.onchange = () => {
      view.plotFunction = ui.x = h.value;
      if (ui.y === ui.x) ui.y = x.name;
      refresh();
    };
    if (web) el(axes, "strong", "y = " + next);
    else {
      const v = select(
        axes,
        "y axis",
        [
          ...others.map((s) => [s.name, "y = " + label(s.name)]),
          ["next", "y = " + next],
        ],
        y?.name || "next",
      );
      v.onchange = () => {
        ui.y = v.value;
        refresh();
      };
      const join = button(axes, "Join points", () => {
        ui.join = !ui.join;
        refresh();
      });
      join.setAttribute("aria-pressed", String(ui.join));
    }
    const svg = svgNode(body, "svg", {
      class: "sq-plot",
      role: "img",
      viewBox: [0, 0, width, height].join(" "),
      "aria-label": title,
    });
    const readout = el(body, "div", "", "sq-readout");
    readout.setAttribute("aria-live", "polite");
    const nav = el(body, "div", "", "sq-row sq-trace");
    const trace = el(nav, "input");
    trace.type = "text";
    trace.inputMode = "numeric";
    trace.maxLength = 8;
    trace.setAttribute("aria-label", "Trace n");
    const prev = button(nav, "←", () => step(-1));
    prev.setAttribute("aria-label", "Previous term");
    const range = el(nav, "input");
    range.type = "range";
    range.setAttribute("aria-label", "Sequence trace");
    const after = button(nav, "→", () => step(1));
    after.setAttribute("aria-label", "Next term");
    const link = button(nav, "Trace graph", () => open("Trace"));
    const detail = el(body, "small");
    const info = el(body, "small");
    const [first, end] = [data.rows[0].n, data.rows.at(-1).n];
    range.min = String(first);
    range.max = String(end);
    range.disabled = first === end;
    let n = clamp(Math.round(view.traceT ?? first), first, end);
    let display, plot, current;
    const zoom = button(axes, "", () => {
      ui.zoom = !ui.zoom;
      repaint();
    });
    zoom.hidden = data.rows.length <= 25;
    const save = button(top, "SVG", () => {
      const details = [
        {
          ink: "var(--ink)",
          text:
            title + " · n = " + display.rows[0].n + "…" + display.rows.at(-1).n,
        },
      ];
      if (data.lag)
        details.push({
          ink: "var(--hint)",
          text:
            "Dashed y = x" +
            (curve ? " · solid curve shows the one-step rule" : ""),
        });
      if (plot?.independent)
        details.push({ ink: "var(--hint)", text: "Axes scaled independently" });
      for (const item of [x, y])
        if (item)
          details.push({
            ink: "var(--ink)",
            text: label(item.name) + " = " + item.text,
          });
      const { markup } = exportMarkup(svg, details, readout.textContent);
      download(
        "sequence-" + (web ? "cobweb" : "phase") + ".svg",
        new Blob([markup], { type: "image/svg+xml;charset=utf-8" }),
      );
    });
    save.title = "Save visible plot as SVG";
    const csv = button(top, "CSV", () =>
      download(
        "sequence-pairs.csv",
        new Blob([pairCSV(data)], { type: "text/csv;charset=utf-8" }),
      ),
    );
    csv.title = "Save all term pairs as CSV";
    function repaint() {
      display = {
        ...data,
        rows: ui.zoom ? windowRows(data.rows, n) : data.rows,
      };
      plot = paint(svg, display, web, ui.join, curve, x.ink);
      zoom.textContent = ui.zoom ? "Fit all" : "Fit 25";
      const rows = display.rows;
      const gaps = rows.filter((row) => row.status).length;
      detail.textContent =
        "n = " +
        rows[0].n +
        "…" +
        rows.at(-1).n +
        " · CSV includes all " +
        data.rows.length +
        " pairs" +
        (gaps ? " · " + gaps + " gaps (undefined or outside ±10¹¹)" : "");
      info.textContent = web
        ? "Step from (x, x) to (x, y), then to (y, y) on the dashed y = x line. " +
          (curve
            ? "The solid curve shows the one-step rule."
            : "Only sampled transitions are shown.")
        : (data.lag
            ? "Each point pairs a term with its successor. The dashed line is y = x."
            : "Each point pairs two sequences at the same n.") +
          (ui.join ? " Lines follow term order." : "");
      if (plot?.independent) info.textContent += " Axes scaled independently.";
      sample(n);
    }
    function sample(value, editing = false) {
      n = clamp(value, first, end);
      view.traceT = n;
      view.plotFunction = ui.x = x.name;
      if (n < display.rows[0].n || n > display.rows.at(-1).n) return repaint();
      current = data.rows[n - first];
      const { x: a, y: b, status } = current;
      if (!editing) trace.value = String(n);
      trace.removeAttribute("aria-invalid");
      range.value = String(n);
      prev.disabled = n === first;
      after.disabled = n === end;
      link.disabled = !!status;
      save.disabled = !plot;
      readout.textContent =
        "n = " +
        n +
        " · " +
        data.x +
        " = " +
        fmt(a) +
        " · " +
        data.y +
        " = " +
        fmt(b) +
        (status ? " · " + status : "");
      if (plot) marker(plot.cursor, plot.p, current, web);
    }
    function step(delta) {
      sample(n + delta);
    }
    function nearest(event) {
      if (!plot) return;
      const { p } = plot;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(
        svg.getScreenCTM().inverse(),
      );
      let distance = Infinity,
        best = n;
      for (const row of display.rows) {
        if (row.status) continue;
        const d = Math.hypot(p.x(row.x) - point.x, p.y(row.y) - point.y);
        if (
          d < distance ||
          (d === distance && Math.abs(row.n - n) < Math.abs(best - n))
        ) {
          distance = d;
          best = row.n;
        }
      }
      sample(best);
    }
    svg.onpointerdown = (event) => {
      if (event.button !== 0) return;
      svg.setPointerCapture(event.pointerId);
      nearest(event);
    };
    svg.onpointermove = (event) => {
      if (svg.hasPointerCapture(event.pointerId)) nearest(event);
    };
    trace.oninput = () => {
      const text = trace.value.trim().replace("−", "-");
      if (/^[+-]?\d+$/.test(text) && +text >= first && +text <= end)
        return sample(+text, true);
      trace.setAttribute("aria-invalid", "true");
      readout.textContent =
        "Enter an integer n from " + first + " to " + end + ".";
      link.disabled = save.disabled = true;
      plot?.cursor.replaceChildren();
    };
    range.oninput = () => sample(+range.value);
    move = step;
    repaint();
  }
  refresh();
  return {
    refresh,
    press(key) {
      if (!move || !["Left", "Right"].includes(key)) return false;
      move(key === "Left" ? -1 : 1);
      return true;
    },
    dispose() {
      root.remove();
    },
  };
}
