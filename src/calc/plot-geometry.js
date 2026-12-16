import { pointStyles } from "./graph-style.js";
import { point } from "./plot-numeric.js";
export const width = 720,
  height = 420;
export function spacing(span) {
  const base = 10 ** Math.floor(Math.log10(span / 8));
  return [1, 2, 5, 10].find((n) => n * base >= span / 10) * base;
}
export function frame(xmin, xmax, ymin, ymax, xscl, yscl, traceStep) {
  const dx = xmax - xmin,
    dy = ymax - ymin;
  for (const [label, lo, hi, span] of [
    ["X", xmin, xmax, dx],
    ["Y", ymin, ymax, dy],
  ]) {
    if (!(hi > lo))
      throw Error(label + "max must be greater than " + label + "min.");
    if (
      !Number.isFinite(span) ||
      span < 1e-10 ||
      Math.max(Math.abs(lo), Math.abs(hi)) > 1e12 ||
      lo + span / 10000 === lo ||
      hi - span / 10000 === hi
    )
      throw Error(
        "Use bounds within ±10¹² and a span of at least 10⁻¹⁰ with distinct ticks.",
      );
  }
  xscl ??= spacing(dx);
  yscl ??= spacing(dy);
  traceStep ??= dx / 100;
  if (
    ![xscl, yscl, traceStep].every(Number.isFinite) ||
    xscl < 0 ||
    yscl < 0 ||
    xscl > 1e12 ||
    yscl > 1e12
  )
    throw Error("Enter finite, nonnegative scales up to 10¹².");
  if (
    traceStep <= 0 ||
    traceStep > 1e12 ||
    xmin + traceStep === xmin ||
    xmax - traceStep === xmax
  )
    throw Error("Enter a positive, representable trace step up to 10¹².");
  return { xmin, xmax, ymin, ymax, xscl, yscl, traceStep };
}
export function legacyFrame({ cx = 0, cy = 0, radius = 10 } = {}) {
  const half = (radius * height) / width;
  return frame(cx - radius, cx + radius, cy - half, cy + half);
}
export function updateFrame(view, next) {
  if (view.bounds) view.previousBounds = { ...view.bounds };
  view.bounds = { ...next };
  view.cx = (next.xmin + next.xmax) / 2;
  view.cy = (next.ymin + next.ymax) / 2;
  view.radius = (next.xmax - next.xmin) / 2;
}
export function project(b) {
  const dx = b.xmax - b.xmin,
    dy = b.ymax - b.ymin;
  return {
    x: (p) => (width * (p - b.xmin)) / dx,
    y: (q) => (height * (b.ymax - q)) / dy,
    fromX: (u) => b.xmin + (u * dx) / width,
    fromY: (v) => b.ymax - (v * dy) / height,
  };
}
export function transform(b, dx, dy, k = 1) {
  const w = b.xmax - b.xmin,
    h = b.ymax - b.ymin;
  const x = (b.xmin + b.xmax) / 2 + (dx * w) / 6,
    y = (b.ymin + b.ymax) / 2 + (dy * h) / 6;
  return frame(
    x - (w * k) / 2,
    x + (w * k) / 2,
    y - (h * k) / 2,
    y + (h * k) / 2,
    b.xscl * k,
    b.yscl * k,
    b.traceStep * k,
  );
}
export function at(curve, t) {
  if (!curve.param) return { x: t, y: point(curve.fn, t) };
  try {
    const { x, y } = curve.param(t);
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y };
  } catch {}
  return { x: NaN, y: NaN };
}
export const variableName = (curve) =>
  curve?.sequence ? "n" : curve?.polar ? "θ" : curve?.param ? "t" : "x";
export function domain(curve, bounds) {
  if (curve.sequence) {
    const [lo, hi] = curve.range ?? [];
    return [
      Number.isSafeInteger(lo) ? lo : Math.ceil(bounds?.xmin ?? 0),
      Number.isSafeInteger(hi) ? hi : Math.floor(bounds?.xmax ?? 10),
      1,
    ];
  }
  if (!curve.param) return [bounds.xmin, bounds.xmax, bounds.traceStep];
  const [min, max, step] = curve.range || [];
  if (
    ![min, max, step].every(Number.isFinite) ||
    min >= max ||
    !(step > 0) ||
    min + step === min ||
    max - step === max ||
    !Number.isFinite(max - min)
  )
    throw Error("Set a finite parameter range and a positive step.");
  return [min, max, step];
}
function positions(curve, b) {
  const [lo, hi, step] = domain(curve, b);
  if (curve.sequence) {
    const start = Math.max(Math.ceil(b.xmin), lo),
      end = Math.min(Math.floor(b.xmax), hi);
    if (end < start) return [];
    const stride = Math.max(1, Math.ceil((end - start) / 4095));
    return Array.from(
      { length: 1 + Math.floor((end - start) / stride) },
      (_, i) => start + i * stride,
    );
  }
  const count = curve.param
    ? Math.min(4096, Math.ceil((hi - lo) / step))
    : width;
  const delta = curve.param && count < 4096 ? step : (hi - lo) / count;
  return Array.from({ length: count + 1 }, (_, i) =>
    i === count ? hi : lo + i * delta,
  );
}
const relations = { "<": "lt", "≤": "le", ">": "gt", "≥": "ge" };
export function relation(curve) {
  return !curve.param &&
    !curve.sequence &&
    Object.hasOwn(relations, curve.relation)
    ? curve.relation
    : "=";
}
export const boundary = (curve) => relation(curve) !== "=";
export const strict = (curve) => ["<", ">"].includes(relation(curve));
export const seriesLabel = (curve) =>
  curve.name +
  (boundary(curve) ? " · y " + relation(curve) + " " : " = ") +
  curve.text;
export function boundaryColumn(curve, csv = false) {
  if (!boundary(curve)) return curve.name;
  return csv
    ? curve.name + "_" + relations[relation(curve)] + "_boundary"
    : curve.name + " (y " + relation(curve) + ")";
}

function gap(curve, a, b, units, budget) {
  if (!Number.isFinite(a.y) || !Number.isFinite(b.y)) return true;
  if (a.branch !== undefined) {
    if (a.branch !== b.branch) return true;
    if (point(curve.branch, (a.t + b.t) / 2) !== a.branch) return true;
  }
  // Follow a suspected jump as its bracket shrinks. A smooth but steep
  // bend approaches a line, while a jump or pole keeps its height.
  const jump = Math.abs(a.y - b.y);
  const cuts =
    curve.piecewise && a.branch === undefined ? [0.5, 0.25, 0.75] : [0.5];
  for (const f of cuts) {
    const m = a.t + (b.t - a.t) * f,
      v = point(curve.fn, m);
    if (!Number.isFinite(v)) return true;
    const error = Math.abs(v - (a.y * (1 - f) + b.y * f));
    if (error <= Math.max(units * 0.04, jump * 0.16)) continue;
    let l = a.t,
      r = b.t,
      lo = a.y,
      hi = b.y;
    const scale = Math.max(Math.abs(v - lo), Math.abs(v - hi));
    for (let depth = 0; depth < 6; depth++) {
      if (depth && --budget.extra < 0) return true;
      const x = depth ? (l + r) / 2 : m,
        y = depth ? point(curve.fn, x) : v;
      if (!Number.isFinite(y)) return true;
      if (Math.abs(y - lo) > Math.abs(y - hi)) {
        r = x;
        hi = y;
      } else {
        l = x;
        lo = y;
      }
    }
    if (Math.abs(hi - lo) > scale * 0.55) return true;
  }
  return false;
}

export function samples(curve, b) {
  const data = positions(curve, b).map((t) => ({ ...at(curve, t), t }));
  if (
    (curve.piecewise || curve.branch || boundary(curve)) &&
    !curve.sequence &&
    !curve.param
  ) {
    const units = (b.ymax - b.ymin) / height;
    const budget = { extra: 320 };
    if (typeof curve.branch === "function") {
      for (const sample of data) {
        sample.branch = point(curve.branch, sample.t);
        if (!(sample.branch >= 0)) sample.y = NaN;
      }
    }
    for (let i = 1; i < data.length; i++)
      if (gap(curve, data[i - 1], data[i], units, budget))
        data[i].breakBefore = true;
  }
  return data;
}
// Clip each segment before serializing it. A steep line can cross the
// whole graph between two samples that are both far outside the window.
export function clipSegment(a, b) {
  let lo = 0,
    hi = 1;
  for (const [key, size] of [
    ["u", width],
    ["v", height],
  ]) {
    const p = a[key],
      delta = b[key] - p;
    if (!Number.isFinite(p + delta) || Math.abs(delta) > 1e16) return null;
    if (!delta) {
      if (p < -10 || p > size + 10) return null;
      continue;
    }
    const m = (-10 - p) / delta,
      n = (size + 10 - p) / delta;
    lo = Math.max(lo, Math.min(m, n));
    hi = Math.min(hi, Math.max(m, n));
    if (lo > hi) return null;
  }
  const at = (k) => ({ u: a.u + (b.u - a.u) * k, v: a.v + (b.v - a.v) * k });
  return [lo === 0 ? a : at(lo), hi === 1 ? b : at(hi)];
}
export function curvePath(curve, b, style = "Line", data = samples(curve, b)) {
  const grid = project(b);
  let d = "",
    previous = null,
    lastDot = null,
    pen = "";
  const xy = ({ u, v }) => +u.toFixed(2) + "," + v.toFixed(2);
  for (const sample of data) {
    const u = grid.x(sample.x),
      v = grid.y(sample.y);
    if (!Number.isFinite(u + v)) {
      previous = lastDot = null;
      pen = "";
      continue;
    }
    const current = { u, v, t: sample.t };
    if (curve.sequence || pointStyles.includes(style)) {
      // A function is sampled every SVG pixel. Space the markers in screen
      // units so they stay distinct without thinning discrete sequence terms.
      const gap = style === "Large points" ? 17 : 11;
      if (u < -5 || u > width + 5 || v < -5 || v > height + 5) lastDot = null;
      else if (
        curve.sequence ||
        sample.breakBefore ||
        !lastDot ||
        Math.hypot(u - lastDot.u, v - lastDot.v) >= gap
      ) {
        d += "M" + xy(current) + "h0.01";
        lastDot = current;
      }
      continue;
    }
    const first = previous;
    previous = current;
    if (!first || sample.breakBefore) {
      pen = "";
      continue;
    }
    const clipped = clipSegment(first, current);
    if (!clipped) {
      pen = "";
      continue;
    }
    const jump = Math.max(Math.abs(first.v - v), Math.abs(first.u - u));
    if (jump > 16 && !curve.piecewise && !boundary(curve)) {
      const mid = at(curve, (sample.t + first.t) / 2);
      const offset = Math.max(
        Math.abs(grid.x(mid.x) - (first.u + u) / 2),
        Math.abs(grid.y(mid.y) - (first.v + v) / 2),
      );
      if (!Number.isFinite(offset) || offset > Math.max(4, jump * 0.12)) {
        pen = "";
        continue;
      }
    }
    const from = xy(clipped[0]);
    if (from !== pen) d += "M" + from;
    pen = xy(clipped[1]);
    d += "L" + pen;
  }
  return d;
}
function padded(values) {
  if (!values.length) throw Error("No finite points to fit in this range.");
  let lo = Infinity,
    hi = -Infinity;
  for (const val of values) {
    lo = Math.min(lo, val);
    hi = Math.max(hi, val);
  }
  const pad = (hi - lo) * 0.08 || Math.max(Math.abs(hi) * 0.1, 1);
  return [lo - pad, hi + pad];
}

export const fractionZooms = [2, 3, 4, 5, 8, 10].map((n) => "ZFrac1/" + n);
export function preset(name, b, series, degrees = false, points = []) {
  if (fractionZooms.includes(name)) {
    const n = Number(name.split("/")[1]);
    return frame(-66 / n, 66 / n, -41 / n, 41 / n, 1, 1, 1 / n);
  }
  const cx = (b.xmin + b.xmax) / 2,
    cy = (b.ymin + b.ymax) / 2;
  switch (name) {
    case "ZStandard":
      return frame(-10, 10, -10, 10, 1, 1, 0.2);
    case "ZDecimal":
      return frame(-6.6, 6.6, -4.1, 4.1, 1, 1, 0.1);
    case "ZSquare": {
      const r = ((b.xmax - b.xmin) * height) / (2 * width);
      return frame(b.xmin, b.xmax, cy - r, cy + r, b.xscl, b.xscl, b.traceStep);
    }
    case "ZInteger":
      return frame(
        Math.round(cx) - 66,
        Math.round(cx) + 66,
        Math.round(cy) - 41,
        Math.round(cy) + 41,
        10,
        10,
        1,
      );
    case "ZTrig": {
      const half = degrees ? 495 : 2.75 * Math.PI;
      return frame(
        -half,
        half,
        -4,
        4,
        degrees ? 90 : Math.PI / 2,
        1,
        degrees ? 7.5 : Math.PI / 24,
      );
    }
    case "ZQuadrant1":
      return frame(0, 10, 0, 10, 1, 1, 0.1);
    case "ZoomStat":
    case "ZoomFit": {
      const all =
        name === "ZoomStat"
          ? points
          : series.flatMap((s) =>
              samples(
                s,
                s.sequence && s.range
                  ? { ...b, xmin: s.range[0], xmax: s.range[1] }
                  : b,
              ),
            );
      const good = all.filter(
        (p) => Number.isFinite(p.x) && Number.isFinite(p.y),
      );
      const [ymin, ymax] = padded(good.map((p) => p.y));
      if (name === "ZoomStat" || series.some((s) => s.param || s.sequence)) {
        const [xmin, xmax] = padded(good.map((p) => p.x));
        return frame(xmin, xmax, ymin, ymax);
      }
      return frame(b.xmin, b.xmax, ymin, ymax, b.xscl, undefined, b.traceStep);
    }
  }
  throw Error("Unknown zoom preset.");
}

// Remove arithmetic noise from decimal steps without rounding away genuine
// differences at large offsets or turning a requested sample into its neighbor.
export function steppedValue(start, step, index) {
  if (index === 0) return start;
  const raw = start + step * index;
  if (Math.abs(raw) <= 2 * Number.EPSILON * Math.abs(start)) return 0;
  const rounded = +raw.toPrecision(15);
  const tolerance = Math.min(
    2 * Number.EPSILON * Math.abs(raw),
    Math.abs(step) * 1e-10,
  );
  return Math.abs(raw - rounded) <= tolerance ? rounded : raw;
}

export function tableRows(series, start, step, count = 10, offset = 0) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 100 ||
    !Number.isSafeInteger(offset)
  )
    throw Error("Choose 1–100 rows and a smaller page offset.");
  if (
    series[0]?.sequence &&
    (!Number.isSafeInteger(start) || !Number.isSafeInteger(step))
  )
    throw Error("Use whole numbers for sequence start and step.");
  const result = [];
  for (let i = 0; i < count; i++) {
    const x = steppedValue(start, step, offset + i);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(step) ||
      step === 0 ||
      x + step === x ||
      (i && x === result[i - 1][0])
    )
      throw Error(
        "Enter a finite start and a nonzero step large enough to change x.",
      );
    const values = [x];
    for (const s of series) {
      const p = at(s, x);
      if (s.polar && typeof s.radius === "function")
        values.push(point(s.radius, x));
      if (s.param) values.push(p.x);
      values.push(p.y);
    }
    result.push(values);
  }
  return result;
}
export function tableCSV(headers, rows) {
  // Titles are generated series identifiers, never raw user expressions.
  const safe = headers.map((h) =>
    /^[a-zA-Z][a-zA-Z0-9_]*$/.test(h) ? h : "Value",
  );
  return (
    [
      safe,
      ...rows.map((row) =>
        row.map((n) => (Number.isFinite(n) ? String(n) : "")),
      ),
    ]
      .map((r) => r.join(","))
      .join("\r\n") + "\r\n"
  );
}
