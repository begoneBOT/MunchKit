import { el } from "../study/dom.js";
import { distribution } from "./data-prob.js";
import { summary, fmt, numeric, listNames, regressions } from "./data-stats.js";
export const plotNames = [
  "Scatter",
  "xyLine",
  "Histogram",
  "Boxplot",
  "Modified box",
  "Normal probability",
];

export function newStatPlots() {
  return {
    index: 0,
    plots: Array.from({ length: 3 }, () => ({
      plot: plotNames[0],
      x: "L1",
      y: "L2",
      freq: "None",
      bins: "6",
      overlay: "None",
      axis: "X",
    })),
  };
}

export function validateStatPlots(settings) {
  const fail = () => {
    throw Error("Check the three Stat Plot settings.");
  };
  if (
    ![0, 1, 2].includes(settings?.index) ||
    !Array.isArray(settings.plots) ||
    settings.plots.length !== 3
  )
    fail();
  const plots = Array.from(settings.plots, (entry) => {
    if (!entry || Array.isArray(entry)) fail();
    const { plot, x, y, freq, bins, overlay, axis } = entry;
    if (
      !plotNames.includes(plot) ||
      !listNames.includes(x) ||
      !listNames.includes(y) ||
      !(freq === "None" || listNames.includes(freq)) ||
      typeof bins !== "string" ||
      !/^(?:[1-9]|[1-5][0-9]|60)$/.test(bins) ||
      !(overlay === "None" || regressions.includes(overlay)) ||
      !["X", "Y"].includes(axis)
    )
      fail();
    return { plot, x, y, freq, bins, overlay, axis };
  });
  return { index: settings.index, plots };
}

// Each observation, including tied values, gets its own midpoint quantile.
// Bound expansion first because compressed frequency lists can represent 10⁹ rows.
export function normalScores(rows, axis = "X") {
  if (!["X", "Y"].includes(axis))
    throw Error("Choose X or Y as the data axis.");
  let n = 0;
  for (const { x, w } of rows) {
    if (!Number.isFinite(x) || !Number.isInteger(w) || w <= 0)
      throw Error("Check values and frequency counts.");
    n += w;
  }
  if (n < 2 || n > 999)
    throw Error(
      "Normal probability needs 2 to 999 observations including frequencies.",
    );
  // Mirror the lower half exactly. Symmetric samples keep a true zero tick.
  const scores = Array.from({ length: Math.ceil(n / 2) }, (_, i) =>
    distribution("invNorm", [(i + 0.5) / n, 0, 1]),
  );
  const points = [];
  for (const { x, index, w } of [...rows].sort((a, b) => a.x - b.x)) {
    for (let j = 0; j < w; j++) {
      const rank = points.length + 1;
      const score =
        rank <= scores.length ? scores[rank - 1] : -scores[n - rank];
      points.push({
        x: axis === "X" ? x : score,
        y: axis === "X" ? score : x,
        rank,
        index,
        w: 1,
      });
    }
  }
  return points;
}

export function histogram(rows, count) {
  if (!Number.isInteger(count) || count < 1 || count > 60)
    throw Error("Choose 1 to 60 bins.");
  const s = summary(rows);
  const padding = s.max === s.min ? Math.max(1, Math.abs(s.min) * 0.05) : 0;
  const left = s.min - padding,
    right = s.max + padding,
    width = (right - left) / count;
  if (width <= 0 || left + width === left || right - width === right)
    throw Error("Use fewer bins or rescale the list.");
  const bins = Array.from({ length: count }, (_, i) => ({
    left: left + i * width,
    right: i === count - 1 ? right : left + (i + 1) * width,
    w: 0,
  }));
  for (const row of rows) {
    let i = Math.max(
      0,
      Math.min(count - 1, Math.floor((row.x - left) / width)),
    );
    if (i > 0 && row.x < bins[i].left) i--;
    if (i < count - 1 && row.x >= bins[i].right) i++;
    bins[i].w += row.w;
  }
  return bins;
}
export function boxStats(rows, modified) {
  const data = summary(rows);
  const fence = (data.q3 - data.q1) * 1.5;
  let left = data.max,
    right = data.min;
  const outside = [];
  for (const r of rows) {
    if (modified && (r.x < data.q1 - fence || r.x > data.q3 + fence))
      outside.push(r);
    else {
      left = Math.min(left, r.x);
      right = Math.max(right, r.x);
    }
  }
  return { ...data, left, right, outside };
}

function svg(parent, tag, attrs, text) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([k, v]) => node.setAttribute(k, String(v)));
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}
const palette = ["var(--curve0)", "var(--curve1)", "var(--curve2)"];
const tick = (v) => String(+v.toPrecision(4));
function limits(low, high) {
  const margin =
    high === low ? Math.max(1, Math.abs(low) * 0.05) : 0.08 * (high - low);
  return [low - margin, high + margin];
}

export function plotData(parent, rows, ui, button, fit) {
  const { plot, axis } = ui;
  const hist = plot === "Histogram",
    box = plot === "Boxplot" || plot === "Modified box",
    normal = plot === "Normal probability";
  if (normal) rows = normalScores(rows, axis);
  const x = normal && axis === "Y" ? "z" : ui.x,
    y = normal ? (axis === "Y" ? ui.x : "z") : ui.y;
  const stats = summary(rows),
    bins = hist ? histogram(rows, numeric(ui.bins)) : null;
  const [minX, maxX] = hist
    ? [bins[0].left, bins.at(-1).right]
    : limits(stats.min, stats.max);
  let bounds = [0, 1],
    curve = [];
  if (hist) bounds = [0, Math.max(...bins.map((r) => r.w))];
  else if (!box) {
    const ys = rows.map((r) => r.y);
    if (fit) {
      curve = Array.from({ length: 201 }, (_, i) => {
        const x = stats.min + (i / 200) * (stats.max - stats.min),
          y = fit.predict(x);
        if (!Number.isFinite(y)) throw Error("Curve exceeds graph range.");
        ys.push(y);
        return { x, y };
      });
    }
    bounds = limits(Math.min(...ys), Math.max(...ys));
  }
  const [minY, maxY] = bounds;
  if (!(
    minX < maxX &&
    minY < maxY &&
    Number.isFinite(maxX - minX) &&
    Number.isFinite(maxY - minY)
  ))
    throw Error("Rescale the lists to plot these values.");
  const L = box ? 48 : 78,
    R = 532,
    T = 16,
    B = box ? 126 : 206;
  const X = (v) => L + ((v - minX) / (maxX - minX)) * (R - L),
    Y = (v) => B - ((v - minY) / (maxY - minY)) * (B - T);
  const frame = svg(parent, "svg", {
    viewBox: "0 0 580 " + (B + 40),
    class: "cd-plot",
    role: "img",
    "aria-label": plot + " of " + x + (box || hist ? "" : " and " + y),
  });
  const line = (x1, y1, x2, y2, stroke = "var(--line)", width = 1) =>
    svg(frame, "line", { x1, y1, x2, y2, stroke, "stroke-width": width });
  const label = (x, y, text, anchor = "middle") =>
    svg(
      frame,
      "text",
      { x, y, fill: "var(--hint)", "font-size": 13, "text-anchor": anchor },
      text,
    );
  const rect = (x, y, width, height, fill = palette[1]) =>
    svg(frame, "rect", { x, y, width, height, fill });
  const pts = [];
  const add = (x, y, label) => pts.push({ x, y, label });
  for (let i = 0; i <= 4; i++) {
    const u = L + ((R - L) * i) / 4,
      v = B - ((B - T) * i) / 4;
    line(u, T, u, B);
    label(u, B + 22, tick(minX + ((maxX - minX) * i) / 4));
    if (!box) {
      line(L, v, R, v);
      label(L - 9, v + 4, tick(minY + ((maxY - minY) * i) / 4), "end");
    }
  }
  if (minX < 0 && maxX > 0) line(X(0), T, X(0), B, "var(--hint)");
  if (!box && minY <= 0 && maxY >= 0) line(L, Y(0), R, Y(0), "var(--hint)");
  if (hist) {
    bins.forEach((bin, i) => {
      const start = X(bin.left),
        end = X(bin.right),
        top = Y(bin.w);
      rect(start + 1, top, Math.max(1, end - start - 2), B - top);
      add(
        (start + end) / 2,
        top,
        "[" +
          fmt(bin.left) +
          ", " +
          fmt(bin.right) +
          (i === bins.length - 1 ? "]" : ")") +
          "   n = " +
          bin.w,
      );
    });
  } else if (box) {
    const s = boxStats(rows, plot === "Modified box"),
      mid = (T + B) / 2;
    line(X(s.left), mid, X(s.right), mid, palette[1], 2);
    rect(X(s.q1), mid - 25, X(s.q3) - X(s.q1), 50, palette[1]).setAttribute(
      "fill-opacity",
      ".24",
    );
    for (const [name, v] of [
      ["Low", s.left],
      ["Q1", s.q1],
      ["Median", s.median],
      ["Q3", s.q3],
      ["High", s.right],
    ]) {
      const h = ["Low", "High"].includes(name) ? 15 : 25;
      line(
        X(v),
        mid - h,
        X(v),
        mid + h,
        name === "Median" ? palette[0] : palette[1],
        3,
      );
      add(X(v), mid, name + " = " + fmt(v));
    }
    s.outside.forEach((r) => {
      svg(frame, "circle", { cx: X(r.x), cy: mid, r: 4, fill: palette[2] });
      add(X(r.x), mid, "Outlier " + fmt(r.x) + " × " + r.w);
    });
  } else {
    function polyline(arr, color) {
      svg(frame, "polyline", {
        points: arr.map((r) => X(r.x) + "," + Y(r.y)).join(" "),
        stroke: color,
        "stroke-width": 2.5,
        fill: "none",
      });
    }
    if (plot === "xyLine") polyline(rows, palette[1]);
    if (curve.length) polyline(curve, palette[2]);
    rows.forEach((r) => {
      svg(frame, "circle", {
        cx: X(r.x),
        cy: Y(r.y),
        r: Math.min(10, 4 + Math.log2(r.w)),
        fill: palette[0],
        "fill-opacity": 0.85,
      });
      add(
        X(r.x),
        Y(r.y),
        (normal ? "Rank " + r.rank + " · " : "") +
          "#" +
          (r.index + 1) +
          "  (" +
          fmt(r.x) +
          ", " +
          fmt(r.y) +
          ")" +
          (r.w > 1 ? " × " + r.w : ""),
      );
    });
  }
  const marker = svg(frame, "circle", {
    r: 9,
    stroke: "var(--ink)",
    "stroke-width": 2,
    fill: "none",
  });
  const trace = el(parent, "div", "", "cd-bar");
  const readout = el(trace, "output", "", "cd-readout");
  let current = 0;
  function show(i) {
    current = (i + pts.length) % pts.length;
    marker.setAttribute("cx", pts[current].x);
    marker.setAttribute("cy", pts[current].y);
    readout.textContent = pts[current].label;
  }
  frame.onpointermove = frame.onclick = (e) => {
    const box = frame.getBoundingClientRect(),
      u = ((e.clientX - box.left) * 580) / box.width,
      v = ((e.clientY - box.top) * (B + 40)) / box.height;
    let best = Infinity,
      index = 0;
    pts.forEach((p, i) => {
      const d = (p.x - u) ** 2 + (hist ? 0 : (p.y - v) ** 2);
      if (d < best) {
        best = d;
        index = i;
      }
    });
    show(index);
  };
  button(trace, "‹", () => show(current - 1)).setAttribute(
    "aria-label",
    "Previous point",
  );
  button(trace, "›", () => show(current + 1)).setAttribute(
    "aria-label",
    "Next point",
  );
  show(0);
  el(
    parent,
    "div",
    "n = " +
      stats.n +
      (hist
        ? " · Frequency by bin"
        : box
          ? " · Median " +
            fmt(stats.median) +
            " · IQR " +
            fmt(stats.q3 - stats.q1)
          : " · x = " + x + " · y = " + y) +
      (normal ? " · z = invNorm((rank − ½)/n)" : "") +
      (fit
        ? " · " +
          ui.overlay +
          "   R² = " +
          fmt(fit.r2) +
          (fit.logY ? " on ln(y)" : "")
        : ""),
    "cd-note",
  );
}

// The sketch is in standardized coordinates to avoid overflow in the tails.
// Reported probabilities always come from the numeric routines, not SVG samples.
export function probabilityPlot(parent, name, args, value) {
  const normal = name === "invNorm" || name.startsWith("normal");
  if (!normal && !["invT", "tcdf", "tpdf"].includes(name)) return;
  const inverse = name.startsWith("inv"),
    area = name.endsWith("cdf");
  const center = normal ? args.at(-2) : 0,
    sd = normal ? args.at(-1) : 1,
    df = args.at(-1);
  const z = (x) => (x - center) / sd;
  const from = inverse ? -Infinity : z(args[0]),
    to = inverse ? z(value) : area ? z(args[1]) : from;
  const limit = normal ? 4 : 5,
    L = 47,
    R = 533,
    B = 114;
  const X = (t) => L + ((t + limit) * (R - L)) / (2 * limit);
  const Y = (t) =>
    B -
    96 *
      (normal ? Math.exp((-t * t) / 2) : (1 + (t * t) / df) ** (-(df + 1) / 2));
  const left = center - limit * sd,
    right = center + limit * sd;
  if (!Number.isFinite(left) || !Number.isFinite(right) || left >= right)
    return;
  const caption = area
    ? "Shaded probability between bounds"
    : inverse
      ? "Shaded probability left of the quantile"
      : "Density at the selected value";
  const frame = svg(parent, "svg", {
    viewBox: "0 0 580 152",
    class: "cd-plot cd-density",
    role: "img",
    "aria-label": caption,
  });
  const points = (a, b) =>
    Array.from({ length: 241 }, (_, i) => {
      const t = a + ((b - a) * i) / 240;
      return X(t) + "," + Y(t);
    }).join(" ");
  const start = Math.max(from, -limit),
    end = Math.min(to, limit);
  if (start < end)
    svg(frame, "polygon", {
      points:
        X(start) + "," + B + " " + points(start, end) + " " + X(end) + "," + B,
      fill: palette[1],
      "fill-opacity": 0.32,
    });
  svg(frame, "polyline", {
    points: points(-limit, limit),
    fill: "none",
    stroke: palette[0],
    "stroke-width": 2.5,
  });
  const line = (u, v, h, stroke) =>
    svg(frame, "line", {
      x1: u,
      y1: v,
      x2: u,
      y2: h,
      stroke,
      "stroke-width": 1.5,
    });
  for (const t of new Set([from, to])) {
    if (t >= -limit && t <= limit) {
      line(X(t), Y(t), B, palette[2]);
      svg(frame, "circle", { cx: X(t), cy: Y(t), r: 3, fill: palette[2] });
    }
  }
  svg(frame, "line", { x1: L, y1: B, x2: R, y2: B, stroke: "var(--hint)" });
  for (const k of [-1, -0.5, 0, 0.5, 1]) {
    const coord = X(k * limit);
    line(coord, B, B + 4, "var(--hint)");
    svg(
      frame,
      "text",
      {
        x: coord,
        y: B + 23,
        "text-anchor": "middle",
        fill: "var(--hint)",
        "font-size": 13,
      },
      tick(center + k * limit * sd),
    );
  }
  if (from > limit || to < -limit)
    notePlot(parent, "The selected values are beyond the visible range.");
  else if (to > limit || from < -limit)
    notePlot(
      parent,
      "The probability includes the full tail beyond this view.",
    );
}
function notePlot(parent, text) {
  el(parent, "div", text, "cd-note");
}
