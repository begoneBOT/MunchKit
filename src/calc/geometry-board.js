import { width, height, clipSegment } from "./plot-geometry.js";
import { svgNode, gridLines } from "./plot-svg.js";
import {
  label,
  length,
  sub,
  linePoints,
  polygon,
  resolvePoints,
} from "./geometry-math.js";

export const world = { width, height };
export const precision = (n) =>
  Number.isFinite(n) ? String(+n.toPrecision(8)) : "—";
export function fitDrawing(doc) {
  const points = resolvePoints(doc),
    all = points.filter(Boolean);
  for (const s of doc.shapes) {
    if (s.kind !== "Circle") continue;
    const [a, b] = s.ids.map((i) => points[i]);
    if (a && b) {
      const r = length(a, b);
      all.push({ x: a.x - r, y: a.y - r }, { x: a.x + r, y: a.y + r });
    }
  }
  if (!all.length) return { x: 0, y: 0, scale: 60 };
  const xs = all.map((p) => p.x),
    ys = all.map((p) => p.y);
  const dx = Math.max(...xs) - Math.min(...xs),
    dy = Math.max(...ys) - Math.min(...ys);
  return {
    x: Math.min(...xs) + dx / 2,
    y: Math.min(...ys) + dy / 2,
    scale: Math.min((width - 100) / (dx || 1), (height - 110) / (dy || 1), 1e6),
  };
}
export function coordinates({ x, y, scale }) {
  const project = (p) => ({
    x: width / 2 + (p.x - x) * scale,
    y: height / 2 - (p.y - y) * scale,
  });
  const point = (u, v) => ({
    x: x + (u - width / 2) / scale,
    y: y - (v - height / 2) / scale,
  });
  const mag = 10 ** Math.floor(Math.log10(65 / scale));
  const unit = [1, 2, 5, 10].find((n) => n * mag * scale >= 65) * mag;
  return { project, point, unit };
}
const pt = (p) => p.x + "," + p.y;
const dark = "var(--paper)",
  muted = "var(--hint)",
  ink = "var(--ink)";
const text = {
  "font-family": "system-ui, sans-serif",
  "font-weight": 600,
  stroke: dark,
  "stroke-width": 5,
  "paint-order": "stroke",
};

function grid(svg, coords) {
  const { project, point, unit } = coords;
  svgNode(svg, "rect", { width, height, fill: dark });
  const g = svgNode(svg, "g", {
    "aria-hidden": true,
    fill: muted,
    "font-size": 19,
    "font-family": "system-ui, sans-serif",
  });
  const lo = point(0, height),
    hi = point(width, 0);
  for (const k of ["x", "y"]) {
    const vertical = k === "x";
    for (const { value } of gridLines(lo[k], hi[k], unit)) {
      const at = project({ x: value, y: value })[k];
      svgNode(g, "line", {
        ...(vertical
          ? { x1: at, x2: at, y1: 0, y2: height }
          : { x1: 0, x2: width, y1: at, y2: at }),
        stroke: value === 0 ? muted : "var(--line)",
        "stroke-width": value === 0 ? 2 : 1,
      });
      if (at > 22 && at < (vertical ? width : height) - 35) {
        const valueText = precision(value);
        if (valueText.length < 8)
          svgNode(
            g,
            "text",
            {
              x: vertical ? at : 7,
              y: vertical ? height - 7 : at - 4,
              "text-anchor": vertical ? "middle" : "start",
            },
            valueText,
          );
      }
    }
  }
}
function segment(g, a, b, infinite = false, dotted = false) {
  const v = sub(b, a),
    d = length(a, b);
  if (!d) return;
  const t = infinite ? (Math.hypot(a.x, a.y) + width + height) / d : 0;
  const clipped = clipSegment(
    { u: a.x - t * v.x, v: a.y - t * v.y },
    { u: b.x + t * v.x, v: b.y + t * v.y },
  );
  if (!clipped) return;
  const [p, q] = clipped;
  svgNode(g, "line", {
    x1: p.u,
    y1: p.v,
    x2: q.u,
    y2: q.v,
    ...(dotted ? { "stroke-dasharray": "9 7", opacity: 0.7 } : {}),
  });
}
function angleMark(g, p, a, b, angle) {
  const lenA = length(a, p),
    lenB = length(b, p);
  const r = Math.min(29, 0.21 * lenA, 0.21 * lenB);
  if (r < 5) return;
  const i = {
    x: p.x + ((a.x - p.x) * r) / lenA,
    y: p.y + ((a.y - p.y) * r) / lenA,
  };
  const j = {
    x: p.x + ((b.x - p.x) * r) / lenB,
    y: p.y + ((b.y - p.y) * r) / lenB,
  };
  const big = angle > Math.PI,
    cw = (i.x - p.x) * (j.y - p.y) > (i.y - p.y) * (j.x - p.x);
  const command =
    Math.abs(angle - Math.PI / 2) < 1e-9
      ? "L" + pt({ x: i.x + j.x - p.x, y: i.y + j.y - p.y }) + "L"
      : "A" + r + " " + r + " 0 " + +big + " " + +(big !== cw) + " ";
  svgNode(g, "path", {
    d: "M" + pt(i) + command + pt(j),
    "stroke-width": 2.5,
    fill: "none",
  });
}

export function drawScene(svg, doc, ui, draft = []) {
  const plane = coordinates(ui.camera);
  svg.replaceChildren();
  grid(svg, plane);
  const all = resolvePoints(doc);
  const screen = all.map((p) => p && plane.project(p));
  const pending = draft.map((p) =>
    Number.isInteger(p) ? p : screen.push(plane.project(p)) - 1,
  );
  doc.shapes.forEach(({ kind, ids }, i) => {
    const points = ids.map((id) => screen[id]),
      [a, b, c, d] = points;
    const selected = i === ui.figure,
      stroke = "var(--curve" + (i % 6) + ")";
    const g = svgNode(svg, "g", {
      fill: "none",
      stroke,
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      "stroke-width": selected ? 4.5 : 3,
      opacity: selected ? 1 : 0.75,
      "data-figure": i,
    });
    if (kind === "Intersection") {
      if (a && b) segment(g, a, b, true, true);
      if (c && d) segment(g, c, d, true, true);
      return;
    }
    if (points.some((p) => !p)) return;
    const paint = { fill: stroke, "fill-opacity": selected ? 0.13 : 0.06 };
    if (kind === "Circle") {
      const radius = length(a, b);
      if (radius < 1e7)
        svgNode(g, "circle", { cx: a.x, cy: a.y, r: radius, ...paint });
      if (selected) segment(g, a, b, false, true);
    } else if (kind === "Triangle" || kind === "Polygon") {
      let metrics;
      try {
        metrics = polygon(points);
      } catch {}
      svgNode(g, "polygon", {
        points: points.map(pt).join(" "),
        ...(metrics ? paint : {}),
      });
      if (selected && metrics)
        points.forEach((p, k) =>
          angleMark(
            g,
            p,
            points[(k + points.length - 1) % points.length],
            points[(k + 1) % points.length],
            metrics.angles[k],
          ),
        );
    } else if (kind === "Parallel" || kind === "Perpendicular") {
      segment(g, a, b, true, true);
      segment(g, ...linePoints(kind, points), true);
    } else segment(g, a, b, kind === "Line");
  });
  if (pending.length > 1)
    svgNode(svg, "polyline", {
      points: pending.map((i) => pt(screen[i])).join(" "),
      stroke: "var(--strong)",
      fill: "none",
      "stroke-dasharray": "7 6",
      "stroke-width": 3,
    });
  screen.forEach((p, i) => {
    if (!p || p.x < -20 || p.y < -20 || p.x > width + 20 || p.y > height + 20)
      return;
    const derived = !!doc.points[i]?.ids,
      accent = pending.includes(i)
        ? "var(--strong)"
        : i === ui.selected
          ? "var(--curve2)"
          : derived
            ? "var(--curve1)"
            : ink;
    const g = svgNode(svg, "g", {
      "data-point": label(i),
      "data-fixed": derived,
    });
    svgNode(g, "circle", {
      cx: p.x,
      cy: p.y,
      r: 10,
      fill: accent,
      stroke: dark,
      "stroke-width": 3,
    });
    if (i === ui.selected || pending.includes(i))
      svgNode(g, "circle", {
        cx: p.x,
        cy: p.y,
        r: 15,
        stroke: accent,
        "stroke-width": 2,
        fill: "none",
      });
    const left = p.x > width - 40 || (p.x > 42 && p.x < width / 2),
      x = p.x + (left ? -18 : 17),
      y = p.y + (p.y < 39 ? 27 : -13);
    svgNode(
      g,
      "text",
      {
        x,
        y,
        ...text,
        "font-size": 24,
        fill: accent,
        "text-anchor": left ? "end" : "start",
      },
      label(i),
    );
  });
  return all;
}
