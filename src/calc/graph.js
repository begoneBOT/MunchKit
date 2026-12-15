import { formatNumber as fmt, plotPath } from "./math.js";
import { el, row } from "../study/dom.js";

function svgNode(parent, tag, attrs, value) {
  const item = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) item.setAttribute(k, v);
  if (value !== undefined) item.textContent = value;
  parent.append(item);
  return item;
}
function niceStep(radius) {
  const base = 10 ** Math.floor(Math.log10(radius / 4));
  return [1, 2, 5, 10].find((n) => n * base >= radius / 5) * base;
}
export function drawGraph(host, series, view, button) {
  const svg = svgNode(host, "svg", {
    viewBox: "0 0 720 420",
    role: "img",
    "aria-label":
      "Graph of " + series.map((s) => s.name + " = " + s.text).join(", "),
  });
  const readout = el(host, "output", "", "calc-trace");
  const controls = row(host);
  const trace = el(el(controls, "label", "Trace x"), "input");
  trace.type = "number";
  trace.step = "any";
  trace.setAttribute("aria-label", "Trace x");
  const marker = svgNode(svg, "g", {});
  function sample(x) {
    marker.replaceChildren();
    readout.textContent = "";
    if (!Number.isFinite(x)) return;
    const px = 360 + ((x - view.cx) * 360) / view.radius;
    if (px >= 0 && px <= 720)
      svgNode(marker, "line", {
        x1: px,
        x2: px,
        y1: 0,
        y2: 420,
        stroke: "currentColor",
        "stroke-dasharray": "5 6",
      });
    el(readout, "b", "x = " + fmt(x));
    for (const { fn, name, ink } of series) {
      const y = fn(x),
        py = 210 - ((y - view.cy) * 360) / view.radius;
      if (px >= 0 && px <= 720 && py >= 0 && py <= 420)
        svgNode(marker, "circle", {
          cx: px,
          cy: py,
          r: 6,
          fill: ink,
          stroke: "var(--paper)",
          "stroke-width": 2,
        });
      el(readout, "b", name + " = " + fmt(y)).style.color = ink;
    }
  }
  function render() {
    const { cx, cy, radius } = view;
    const step = niceStep(radius);
    svg.replaceChildren();
    for (const horizontal of [false, true]) {
      const center = horizontal ? cy : cx,
        offset = horizontal ? 210 : 360,
        scale = (horizontal ? -360 : 360) / radius;
      const start = Math.round(center / step);
      for (let n = -6; n <= 6; n++) {
        const value = (n + start) * step;
        const pos = offset + (value - center) * scale;
        if (pos < 0 || pos > offset * 2) continue;
        const coords = horizontal
          ? { x1: 0, x2: 720, y1: pos, y2: pos }
          : { x1: pos, x2: pos, y1: 0, y2: 420 };
        svgNode(svg, "line", {
          ...coords,
          stroke: value === 0 ? "var(--hint)" : "var(--line)",
          "stroke-width": value === 0 ? 2 : 1,
        });
        if (pos > 24 && pos < offset * 2 - 24)
          svgNode(
            svg,
            "text",
            {
              x: horizontal ? 8 : pos,
              y: horizontal ? pos - 5 : 411,
              "text-anchor": horizontal ? "start" : "middle",
              fill: "var(--hint)",
              "font-size": 16,
            },
            fmt(value),
          );
      }
    }
    for (const { fn, ink } of series)
      svgNode(svg, "path", {
        d: plotPath(fn, view),
        stroke: ink,
        "stroke-width": 3,
        fill: "none",
      });
    svg.append(marker);
    trace.value = fmt(cx);
    sample(cx);
  }
  trace.oninput = () => sample(trace.valueAsNumber);
  svg.onpointermove = svg.onpointerdown = (e) => {
    const box = svg.getBoundingClientRect();
    const x =
      view.cx + (((e.clientX - box.left) / box.width) * 2 - 1) * view.radius;
    trace.value = String(+x.toPrecision(6));
    sample(trace.valueAsNumber);
  };
  for (const [title, label, dx, dy, factor] of [
    ["Zoom in", "+", 0, 0, 0.5],
    ["Zoom out", "−", 0, 0, 2],
    ["Pan left", "←", -1, 0, 1],
    ["Pan right", "→", 1, 0, 1],
    ["Pan up", "↑", 0, 1, 1],
    ["Pan down", "↓", 0, -1, 1],
  ]) {
    const key = button(controls, label, () => {
      view.cx += (dx * view.radius) / 3;
      view.cy += (dy * view.radius) / 3;
      view.radius = Math.max(1e-6, Math.min(1e6, view.radius * factor));
      render();
    });
    key.setAttribute("aria-label", title);
    key.title = title;
  }
  button(controls, "Reset", () => {
    Object.assign(view, { cx: 0, cy: 0, radius: 10 });
    render();
  });
  render();
}

export function drawTable(host, series, view, button) {
  const controls = row(host);
  function input(label, value) {
    const item = el(el(controls, "label", label), "input");
    item.type = "number";
    item.step = "any";
    item.value = value;
    item.oninput = render;
    return item;
  }
  const start = input("Start x", view.start),
    step = input("Step", view.step);
  for (const n of [-1, 1])
    button(controls, n < 0 ? "Previous" : "Next", () => {
      if (render()) {
        start.value = fmt(view.start + n * 10 * view.step);
        render();
      }
    });
  const table = el(el(host, "div", "", "calc-table"), "table");
  const message = el(host, "p");
  function render() {
    table.replaceChildren();
    const a = start.valueAsNumber,
      b = step.valueAsNumber;
    if (
      !Number.isFinite(a) ||
      !Number.isFinite(b) ||
      !Number.isFinite(a + 10 * b) ||
      a + b === a
    ) {
      message.textContent = "Enter a finite start and a nonzero step.";
      return false;
    }
    message.textContent = "A dash marks an undefined result.";
    view.start = a;
    view.step = b;
    const heading = el(table, "tr");
    el(heading, "th", "x");
    for (const s of series) el(heading, "th", s.name).style.color = s.ink;
    for (let i = 0; i < 10; i++) {
      const x = +(a + i * b).toPrecision(15);
      const line = el(table, "tr");
      el(line, "th", fmt(x));
      for (const s of series) el(line, "td", fmt(s.fn(x)));
    }
    return true;
  }
  render();
}
