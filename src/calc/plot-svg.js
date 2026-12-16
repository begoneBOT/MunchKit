import { formatNumber as fmt } from "./math.js";
import { curveInk, pointStyles, strokeSpec } from "./graph-style.js";
import { regionPaths } from "./plot-region.js";
import {
  width,
  height,
  project,
  samples,
  curvePath,
  boundary,
  relation,
  strict,
  seriesLabel,
} from "./plot-geometry.js";

export function svgNode(parent, tag, attrs = {}, text) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}
const compact = (value) => {
  const display = fmt(value);
  return display.length > 8 ? value.toExponential(2) : display;
};
export function gridLines(lo, hi, scale) {
  if (scale === 0) return [];
  // Thin a dense scale to a multiple of its spacing, keeping zero aligned.
  const desired = (hi - lo) / scale / 36;
  const step =
    desired <= 1
      ? scale
      : Number.isFinite(desired)
        ? scale * Math.ceil(desired)
        : (hi - lo) / 36;
  const first = Math.ceil(lo / step - 1e-9);
  const values = [];
  for (let i = 0; i < 40; i++) {
    const n = first + i,
      value = n * step;
    if (!Number.isFinite(value) || value > hi + step * 1e-8) break;
    if (value >= lo - step * 1e-8) values.push({ value, index: n, step });
  }
  return values;
}

function axes(svg, b, format) {
  const p = project(b);
  const gridInk = Number.isInteger(format.gridColor)
    ? curveInk(format.gridColor)
    : null;
  const axisInk = Number.isInteger(format.axesColor)
    ? curveInk(format.axesColor)
    : "var(--hint)";
  const grid = svgNode(svg, "g", {
    "aria-hidden": "true",
    "data-grid": format.grid,
  });
  const axis = svgNode(svg, "g", { "aria-hidden": "true", "data-axes": "" });
  const labels = svgNode(svg, "g", {
    "font-family": "system-ui, sans-serif",
    "font-size": 15,
    fill: axisInk,
  });
  const xs = gridLines(b.xmin, b.xmax, b.xscl),
    ys = gridLines(b.ymin, b.ymax, b.yscl);
  if (format.grid === "Dots")
    for (const a of xs)
      for (const d of ys)
        svgNode(grid, "circle", {
          cx: p.x(a.value),
          cy: p.y(d.value),
          r: 1.5,
          fill: gridInk ?? "var(--hint)",
          opacity: 0.6,
        });
  for (const horizontal of [true, false]) {
    const values = horizontal ? ys : xs;
    const span = horizontal ? b.ymax - b.ymin : b.xmax - b.xmin;
    const pixels = horizontal ? height : width;
    const showAxis = horizontal
      ? b.ymin <= 0 && b.ymax >= 0
      : b.xmin <= 0 && b.xmax >= 0;
    const pos = horizontal ? p.y : p.x;
    const coord = (q) =>
      horizontal
        ? { x1: 0, x2: width, y1: q, y2: q }
        : { x1: q, x2: q, y1: 0, y2: height };
    if (showAxis && format.axes)
      svgNode(axis, "line", {
        ...coord(pos(0)),
        stroke: axisInk,
        "stroke-width": 1.7,
      });
    for (const { value, index, step } of values) {
      const q = pos(value);
      if (format.grid === "Lines")
        svgNode(grid, "line", {
          ...coord(q),
          stroke: gridInk ?? "var(--line)",
          ...(gridInk ? { opacity: 0.28 } : {}),
        });
      const other = horizontal ? p.x(0) : p.y(0);
      if (format.axes && other >= 0 && other <= (horizontal ? width : height)) {
        const tick = horizontal
          ? { x1: other - 4, x2: other + 4, y1: q, y2: q }
          : { x1: q, x2: q, y1: other - 4, y2: other + 4 };
        svgNode(axis, "line", { ...tick, stroke: axisInk });
      }
      if (
        !format.numbers ||
        q < (horizontal ? 17 : 42) ||
        q > pixels - (horizontal ? 28 : 42)
      )
        continue;
      const label = compact(value);
      const unit = horizontal ? 36 : 80;
      if (index % Math.max(1, Math.ceil(((unit / pixels) * span) / step)) !== 0)
        continue;
      svgNode(
        labels,
        "text",
        {
          x: horizontal ? 8 : q,
          y: horizontal ? q - 5 : height - 8,
          "text-anchor": horizontal ? "start" : "middle",
          stroke: "var(--paper)",
          "stroke-width": 4,
          "paint-order": "stroke",
        },
        label,
      );
    }
  }
}
export function draw(svg, options) {
  const { view, series, points } = options;
  const b = view.bounds,
    format = view.plotFormat,
    p = project(b);
  svg.replaceChildren();
  svgNode(svg, "rect", { width, height, fill: "var(--paper)" });
  const lists = series.map((s) => samples(s, b));
  const regions = regionPaths(series, lists, b, format.shading);
  if (regions.length) {
    const group = svgNode(svg, "g", {
      "data-shading":
        regions.length === 1 && series.filter(boundary).length > 1
          ? regions[0].name
          : "Individual",
    });
    for (const { name, d, ink, alpha } of regions)
      svgNode(group, "path", {
        d,
        fill: ink,
        "fill-opacity": alpha,
        "data-region": name,
      });
  }
  axes(svg, b, format);
  const shade = svgNode(svg, "g");
  series.forEach((s, i) => {
    const spec = strokeSpec(
      s.style ?? format.style,
      s.sequence,
      boundary(s),
      strict(s),
    );
    const path = svgNode(svg, "path", {
      d: curvePath(s, b, spec["data-style"], lists[i]),
      stroke: s.ink,
      ...spec,
      "stroke-linejoin": "round",
      fill: "none",
      "data-function": s.name,
      "data-relation": relation(s),
    });
    svgNode(path, "title", {}, seriesLabel(s));
  });
  for (const { x, y } of points)
    if (x >= b.xmin && x <= b.xmax && y >= b.ymin && y <= b.ymax)
      svgNode(svg, "circle", {
        cx: p.x(x),
        cy: p.y(y),
        r: 4.5,
        fill: "var(--strong)",
        stroke: "var(--paper)",
        "stroke-width": 1,
      });
  const marks = svgNode(svg, "g", { "data-plot-marks": "" });
  const extras = svgNode(svg, "g");
  const cursor = svgNode(svg, "g");
  return { shade, lists, marks, extras, cursor };
}

export function exportMarkup(svg, series, info) {
  const doc = svg.ownerDocument,
    style = doc.defaultView.getComputedStyle(svg);
  const color = (value) => {
    const match = /^var\((--[\w-]+)\)$/.exec(value);
    return match ? style.getPropertyValue(match[1]).trim() || "#777" : value;
  };
  const copy = svg.cloneNode(true);
  copy.removeAttribute("tabindex");
  copy.removeAttribute("class");
  const shading = svg
    .querySelector("[data-shading]")
    ?.getAttribute("data-shading");
  const rows = [
    ...series,
    ...(shading && shading !== "Individual"
      ? [{ name: "", ink: "var(--orange)", text: "Shading · " + shading }]
      : []),
    ...(info ? [{ name: "", ink: "var(--ink)", text: info }] : []),
  ];
  const h = height + 14 + rows.length * 24;
  copy.setAttribute("viewBox", "0 0 " + width + " " + h);
  copy.setAttribute("width", width);
  copy.setAttribute("height", h);
  svgNode(copy, "rect", {
    x: 0,
    y: height,
    width,
    height: h - height,
    fill: "var(--paper)",
  });
  const strokes = svg.querySelectorAll("path[data-function]");
  for (const [i, item] of rows.entries()) {
    const label = item.name ? seriesLabel(item) : item.text;
    const y = height + 23 + i * 24;
    if (item.name) {
      const style = strokes[i]?.getAttribute("data-style") ?? item.style;
      const spec = strokeSpec(
        style,
        item.sequence,
        boundary(item),
        strict(item),
      );
      svgNode(copy, "line", {
        x1: 12,
        x2: 43,
        y1: y - 5,
        y2: y - 5,
        stroke: item.ink,
        ...spec,
        ...(pointStyles.includes(style)
          ? { "stroke-dasharray": "0.1 13" }
          : {}),
      });
    }
    svgNode(
      copy,
      "text",
      {
        x: item.name ? 55 : 40,
        y,
        fill: item.ink,
        "font-size": 15,
        "font-family": "system-ui, sans-serif",
      },
      label.length > 67 ? label.slice(0, 66) + "…" : label,
    );
  }
  for (const el of copy.querySelectorAll("[stroke],[fill]")) {
    for (const attr of ["fill", "stroke"])
      if (el.hasAttribute(attr))
        el.setAttribute(attr, color(el.getAttribute(attr)));
  }
  return {
    markup: new doc.defaultView.XMLSerializer().serializeToString(copy),
    height: h,
  };
}
export async function savePlot(type, svg, options, detail) {
  const { download, urls, series } = options;
  const { markup, height: h } = exportMarkup(svg, series, detail);
  const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
  if (type === "SVG") {
    download("graph.svg", blob);
    return;
  }
  const url = URL.createObjectURL(blob);
  urls.add(url);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(Error("PNG export failed. Try SVG."));
      image.src = url;
    });
    if (!urls.has(url)) return;
    const canvas = document.createElement("canvas");
    canvas.width = width * 2;
    canvas.height = h * 2;
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    const output = await new Promise((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!output) throw Error("PNG export failed. Try SVG.");
    if (urls.has(url)) download("graph.png", output);
  } finally {
    URL.revokeObjectURL(url);
    urls.delete(url);
  }
}
