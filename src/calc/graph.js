import { formatNumber as fmt } from "./math.js";
import { el, row } from "../study/dom.js";
import {
  width,
  height,
  frame,
  legacyFrame,
  updateFrame,
  project,
  preset,
  fractionZooms,
  transform,
  at,
  domain,
  variableName,
  boundary,
  relation,
  strict,
  seriesLabel,
  steppedValue,
} from "./plot-geometry.js";
import { svgNode, draw, savePlot } from "./plot-svg.js";
import {
  numberBox,
  pick,
  value,
  table,
  note,
  checked,
  setMathContext,
} from "./plot-controls.js";
import { drawing, paintMarks } from "./plot-draw.js";
import { point } from "./plot-numeric.js";
import { shadingModes } from "./plot-region.js";
import { splitTable, splitNumber } from "./plot-split.js";
import { formatting } from "./plot-format.js";
import { calculation } from "./plot-calc.js";

export function mountPlot(host, options) {
  const {
    view,
    series,
    button,
    mode = "Graph",
    download,
    open,
    degrees = false,
  } = options;
  const root = el(host, "section", "", "calc-plot");
  root.dataset.plotMode = mode;
  setMathContext(root, options);
  const urls = options.exportURLs ?? new Set();
  function dispose() {
    if (!options.exportURLs) {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    }
    root.remove();
  }
  if (mode === "Table" || mode === "TblSet") {
    const api = table(root, options);
    return {
      dispose,
      press: (label) =>
        label === "Clear" &&
        root.contains(document.activeElement) &&
        document.activeElement.matches("input")
          ? false
          : api.press(label),
    };
  }
  const points = (Array.isArray(view.points) ? view.points : [])
    .slice(0, 5000)
    .map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p))
    .filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y));
  const parametric = !!series[0]?.param;
  const symbol = variableName(series[0]),
    sequence = symbol === "n";
  if (series.some((s) => variableName(s) !== symbol))
    throw Error("Choose a single graph type.");
  const traceKey = symbol === "x" ? "traceX" : "traceT";
  view.bounds ??= legacyFrame(view);
  view.plotFormat ??= {
    grid: "Lines",
    style: "Line",
    axes: true,
    numbers: true,
  };
  const selected = () =>
    Math.max(
      0,
      series.findIndex((s) => s.name === view.plotFunction),
    );
  const current = () => series[selected()];
  const range = () =>
    current()
      ? domain(current(), view.bounds)
      : [view.bounds.xmin, view.bounds.xmax, view.bounds.traceStep];
  const middle = () => {
    const [a, b] = range();
    if (sequence) {
      const center = Math.round((view.bounds.xmin + view.bounds.xmax) / 2);
      return Math.max(a, Math.min(center, b));
    }
    return parametric ? a : (a + b) / 2;
  };
  const clamp = (t) => {
    if (parametric) {
      const [lo, hi] = range();
      return Math.max(lo, Math.min(hi, t));
    }
    if (sequence) {
      const [lo, hi] = current().range ?? [];
      if (Number.isFinite(lo)) t = Math.max(lo, t);
      if (Number.isFinite(hi)) t = Math.min(hi, t);
      return Math.round(t);
    }
    return t;
  };
  const location = () =>
    Number.isFinite(view[traceKey]) ? clamp(view[traceKey]) : middle();
  const panel = el(root, "div", "", "plot-panel");
  const zoomKeys = new Map();
  const report = note(root);
  const run = (fn) => checked(report, fn);
  const inequalities = series.filter(boundary).length;
  const paired = mode === "Split" && series.length > 0;
  const surface = paired ? el(root, "div", "", "plot-pair") : root;
  const svg = svgNode(surface, "svg", {
    viewBox: "0 0 " + width + " " + height,
    role: "img",
    tabindex: 0,
    "aria-label":
      "Graph of " + (series.map(seriesLabel).join(", ") || "data points"),
  });
  const readout = el(root, "output", "", "calc-trace");
  const controls = row(root, "plot-navigation");
  const traceField = numberBox(controls, "Trace " + symbol, location());
  const saves = row(root, "plot-actions");
  const hint = el(saves, "small", "", "plot-hint");
  let layers,
    calc,
    drawTools,
    pair,
    apply,
    fields,
    syncStyle,
    zooming = false,
    anchor,
    rectangle,
    locked = false;
  function clear() {
    layers.shade.replaceChildren();
    layers.extras.replaceChildren();
  }
  function choose(index) {
    if (!series.length) return;
    view.plotFunction = series[index].name;
    if (calc) calc.select(index);
    syncStyle?.();
    trace(location());
  }
  function sample(t) {
    layers.cursor.replaceChildren();
    if (!Number.isFinite(t)) return;
    view[traceKey] = t;
    pair?.sync();
    const p = project(view.bounds),
      active = selected();
    const vertical = parametric ? p.x(at(current(), t).x) : p.x(t);
    if (vertical >= 0 && vertical <= width)
      svgNode(layers.cursor, "line", {
        x1: vertical,
        x2: vertical,
        y1: 0,
        y2: height,
        stroke: "var(--hint)",
        "stroke-width": 1.4,
        "stroke-dasharray": "5 5",
      });
    const number = paired ? splitNumber : fmt;
    readout.firstChild.textContent = symbol + " = " + number(t);
    for (const [i, s] of series.entries()) {
      const { x, y } = at(s, t),
        px = p.x(x),
        py = p.y(y);
      const hit = readout.children[i + 1];
      hit.style.color = s.ink;
      const radius =
        s.polar && typeof s.radius === "function" ? point(s.radius, t) : null;
      const coord = parametric
        ? "(" + number(x) + ", " + number(y) + ")"
        : number(y);
      hit.textContent =
        s.name +
        (boundary(s) ? " · y " + relation(s) + " " : " = ") +
        (radius === null
          ? coord
          : paired
            ? number(radius)
            : coord + " · r = " + number(radius));
      hit.setAttribute("aria-pressed", i === active);
      if (px >= 0 && px <= width && py >= 0 && py <= height)
        svgNode(layers.cursor, "circle", {
          cx: px,
          cy: py,
          r: i === active ? 7 : 4,
          fill: strict(s) ? "var(--paper)" : s.ink,
          stroke: strict(s) ? s.ink : "var(--paper)",
          "stroke-width": 2,
        });
    }
  }
  function trace(t) {
    traceField.value = String(t);
    if (document.activeElement === svg)
      traceField.setSelectionRange(0, traceField.value.length);
    sample(t);
  }
  el(readout, "b");
  for (const [i, s] of series.entries()) {
    const item = button(readout, s.name, () => {
      if (calc) {
        calc.erase();
        calc.here.value = String(location());
      }
      choose(i);
    });

    item.title = seriesLabel(s);
  }
  if (inequalities > 1 && mode === "Graph") {
    const format = view.plotFormat;
    const toggle = button(
      readout,
      format.shading || "Individual",
      () => {
        const index = shadingModes.indexOf(format.shading || "Individual");
        format.shading = shadingModes[(index + 1) % shadingModes.length];
        toggle.textContent = format.shading;
        render();
      },
      "plot-switch",
    );
    toggle.title =
      "Change shading between individual regions, their union and their intersection.";
    toggle.setAttribute("aria-label", "Change shading");
  }
  if (open && series.length && (mode === "Graph" || paired))
    button(
      readout,
      paired ? "Full graph" : "Split",
      () => open(paired ? "Graph" : "Split"),
      "plot-switch",
    );
  function sync() {
    if (fields)
      for (const [k, input] of Object.entries(fields))
        input.value = String(view.bounds[k]);
  }
  function render(center = false) {
    drawTools?.cancel();
    layers = draw(svg, { view, series, points });
    paintMarks(layers.marks, view);
    if (calc) {
      calc.erase();
      const [lo, hi] = range();
      calc.lower.value = String(lo);
      calc.upper.value = String(hi);
    }
    const b = view.bounds;
    hint.textContent =
      "x [" +
      fmt(b.xmin) +
      ", " +
      fmt(b.xmax) +
      "] · y [" +
      fmt(b.ymin) +
      ", " +
      fmt(b.ymax) +
      "]" +
      (sequence && b.xmax - b.xmin >= 4096 ? " · Integer points thinned" : "");
    if (paired)
      hint.textContent =
        series.length > 1 ? "← → rows · ↑ ↓ curves" : "← → rows · Click to pin";
    trace(center ? middle() : location());
    if (calc) calc.here.value = String(location());
    sync();
  }
  function change(next, center = true) {
    updateFrame(view, next);
    locked = false;
    zooming = false;
    anchor = rectangle = null;
    render(center);
  }
  function reset() {
    change(legacyFrame());
  }
  function typed() {
    const t = value(traceField);
    if ((parametric || sequence) && clamp(t) !== t)
      throw Error(
        sequence
          ? "Trace a whole number inside the sequence range."
          : "Trace " + symbol + " inside the selected parameter range.",
      );
    if (calc) {
      calc.erase();
      calc.here.value = String(t);
    }
    locked = true;
    sample(t);
  }
  traceField.oninput = run(typed);
  function reframe(t) {
    if (parametric) return;
    const b = view.bounds;
    if (t >= b.xmin && t <= b.xmax) return;
    const dist = (b.xmax - b.xmin) / 2;
    change(
      frame(t - dist, t + dist, b.ymin, b.ymax, b.xscl, b.yscl, b.traceStep),
      false,
    );
    locked = true;
  }
  function move(t) {
    locked = true;
    reframe(t);
    trace(t);
    if (calc) calc.here.value = String(t);
  }
  if (paired) {
    pair = splitTable(surface, controls, saves, {
      view,
      series,
      selected,
      choose,
      button,
      download,
      report,
      location,
      move,
    });
  }
  for (const [title, label, x, y, k] of [
    ["Zoom in", "+", 0, 0, 0.5],
    ["Zoom out", "−", 0, 0, 2],
    ["Pan left", "←", -1, 0, 1],
    ["Pan right", "→", 1, 0, 1],
    ["Pan up", "↑", 0, 1, 1],
    ["Pan down", "↓", 0, -1, 1],
  ]) {
    if (paired && (x || y)) continue;
    const key = button(
      controls,
      label,
      run(() => change(transform(view.bounds, x, y, k))),
    );
    key.title = title;
    key.setAttribute("aria-label", title);
  }
  button(controls, "Reset", run(reset));
  if (download)
    for (const type of ["SVG", "PNG"]) {
      const save = button(
        saves,
        "Save " + type,
        run(async () => {
          if (save.disabled) return;
          save.disabled = true;
          save.setAttribute("aria-busy", "true");
          try {
            await savePlot(
              type,
              svg,
              { series, download, urls },
              calc?.detail(),
            );
          } catch (error) {
            if (!root.isConnected && options.message)
              options.message(error.message, true);
            else throw error;
          } finally {
            save.disabled = false;
            save.removeAttribute("aria-busy");
          }
        }),
      );
    }
  render();
  if (paired) run(() => reframe(location()))();
  if (mode === "Window") {
    const grid = el(panel, "div", "", "plot-window");
    fields = {};
    for (const [key, label] of [
      ["xmin", "Xmin"],
      ["xmax", "Xmax"],
      ["xscl", "Xscl"],
      ["ymin", "Ymin"],
      ["ymax", "Ymax"],
      ["yscl", "Yscl"],
      ["traceStep", "Trace step"],
    ])
      fields[key] = numberBox(grid, label, view.bounds[key]);
    for (const field of Object.values(fields)) field.oninput = () => report();
    if (parametric || sequence) {
      fields.traceStep.parentElement.hidden = true;
      el(
        grid,
        "small",
        sequence ? "Trace moves by 1 term." : "Set the trace step in Y=.",
        "plot-hint",
      );
    }
    apply = run(() => {
      const names = [
        "xmin",
        "xmax",
        "ymin",
        "ymax",
        "xscl",
        "yscl",
        "traceStep",
      ];
      change(frame(...names.map((k) => value(fields[k]))));
      report("Window applied.");
    });
    button(grid, "Apply window", apply, "plot-primary");
    el(
      panel,
      "small",
      "Enter a number or expression. A scale of 0 hides ticks for that axis. Dense ticks are spaced out.",
      "plot-hint",
    );
  }
  if (mode === "Zoom") {
    const items = row(panel, "plot-presets");
    function shortcut(key, name, apply) {
      const use = run((fromPad) => {
        apply();
        if (fromPad && key !== "1" && (points.length || series.length))
          open?.("Graph");
      });
      const control = button(items, name, () => use(false));
      control.dataset.shortcut = key;
      control.setAttribute("aria-keyshortcuts", key);
      zoomKeys.set(key, () => use(true));
    }
    shortcut("1", "ZBox", () => {
      zooming = !zooming;
      if (zooming) report("Drag a rectangle on the graph to zoom in.");
    });
    shortcut("2", "Zoom In", () => change(transform(view.bounds, 0, 0, 0.5)));
    shortcut("3", "Zoom Out", () => change(transform(view.bounds, 0, 0, 2)));
    for (const [key, name] of [
      ["4", "ZDecimal"],
      ["5", "ZSquare"],
      ["6", "ZStandard"],
      ["7", "ZTrig"],
      ["8", "ZInteger"],
      ["9", "ZoomStat"],
      ["0", "ZoomFit"],
    ]) {
      if (key === "9" && !points.length) continue;
      shortcut(key, name, () =>
        change(preset(name, view.bounds, series, degrees, points)),
      );
    }
    button(
      items,
      "ZQuadrant1",
      run(() => change(preset("ZQuadrant1", view.bounds))),
    );
    button(
      items,
      "ZPrevious",
      run(() => {
        if (!view.previousBounds) throw Error("No previous window yet.");
        change(view.previousBounds);
      }),
    );
    button(
      items,
      "ZoomSto",
      run(() => {
        view.savedWindow = { ...view.bounds };
        recall.disabled = false;
        report(
          "Window saved. ZoomRcl will restore its bounds, scales and trace step.",
        );
      }),
    );
    const recall = button(
      items,
      "ZoomRcl",
      run(() => {
        if (view.savedWindow) change(view.savedWindow);
      }),
    );
    recall.disabled = !view.savedWindow;
    const frac = row(panel, "plot-fractions");
    const fraction = pick(
      frac,
      "Fraction zoom",
      fractionZooms,
      fractionZooms[0],
    );
    button(
      frac,
      "Apply fraction",
      run(() => change(preset(fraction.value, view.bounds, series))),
    );
    el(
      panel,
      "small",
      "Fractions set the x trace step. ZSquare gives both axes equal units. ZPrevious swaps the last two windows.",
      "plot-hint",
    );
  }
  if (mode === "Format") {
    syncStyle = formatting(panel, {
      format: view.plotFormat,
      series,
      current,
      choose,
      render,
    });
  }
  if (mode === "Calc" && series.length)
    calc = calculation(panel, {
      view,
      series,
      button,
      choose,
      report,
      trace,
      clear,
      selected,
      location,
      getLayers: () => layers,
    });
  if (mode === "Draw")
    drawTools = drawing(panel, {
      view,
      button,
      report,
      getLayers: () => layers,
    });
  if (mode === "Trace") {
    el(
      panel,
      "small",
      inequalities
        ? "Trace follows each boundary. Dashed lines exclude equality. Use ← → to trace and ↑ ↓ to change curves."
        : "Use ← → to trace and ↑ ↓ to change curves. Click the graph to pin or release a point.",
      "plot-hint",
    );
    if (open)
      button(saves, "Table here", () => {
        if (parametric || sequence)
          view.paramTable = { start: location(), step: range()[2] };
        else view.start = location();
        open("Table");
      });
    reframe(location());
  }
  const coords = (e) => {
    const box = svg.getBoundingClientRect();
    const u = ((e.clientX - box.left) / box.width) * width,
      v = ((e.clientY - box.top) / box.height) * height;
    return {
      u: Math.max(0, Math.min(width, u)),
      v: Math.max(0, Math.min(height, v)),
    };
  };
  // Screen coordinates rarely land exactly on an axis or tick. Snap only
  // within half a chart pixel, leaving precision entry to the text fields.
  function coordinate(raw, lo, hi, scale, pixels) {
    const tolerance = (hi - lo) / pixels / 2;
    if (Math.abs(raw) < tolerance) return 0;
    if (scale > 0 && scale > tolerance * 2) {
      const nearest = Math.round(raw / scale) * scale;
      if (Math.abs(nearest - raw) < tolerance) raw = nearest;
    }
    const rounded = +raw.toPrecision(10);
    return Math.abs(rounded - raw) <= tolerance / 20 ? rounded : raw;
  }
  const pointerX = (p, u) =>
    coordinate(
      p.fromX(u),
      view.bounds.xmin,
      view.bounds.xmax,
      view.bounds.xscl,
      width,
    );
  const pointerY = (p, v) =>
    coordinate(
      p.fromY(v),
      view.bounds.ymin,
      view.bounds.ymax,
      view.bounds.yscl,
      height,
    );
  function pointer(e) {
    const { u, v } = coords(e),
      p = project(view.bounds);
    if (!Number.isFinite(u + v)) return;
    if (anchor) {
      for (const [k, n] of Object.entries({
        x: Math.min(u, anchor.u),
        y: Math.min(v, anchor.v),
        width: Math.abs(anchor.u - u),
        height: Math.abs(anchor.v - v),
      }))
        rectangle.setAttribute(k, n);
      return;
    }
    let t = clamp(pointerX(p, u));
    if (parametric) {
      let min = Infinity;
      for (const q of layers.lists[selected()]) {
        const d = (p.x(q.x) - u) ** 2 + (p.y(q.y) - v) ** 2;
        if (d < min) {
          min = d;
          t = q.t;
        }
      }
      if (!Number.isFinite(min)) return;
    }
    if (calc) {
      calc.erase();
      calc.here.value = String(t);
    }
    trace(t);
  }
  svg.onpointerdown = (e) => {
    if (e.button !== 0) return;
    svg.focus({ preventScroll: true });
    if (drawTools) {
      const { u, v } = coords(e),
        p = project(view.bounds);
      drawTools.place(pointerX(p, u), pointerY(p, v));
      return;
    }
    if (zooming) {
      anchor = coords(e);
      rectangle = svgNode(layers.extras, "rect", {
        fill: "var(--orange)",
        "fill-opacity": 0.14,
        stroke: "var(--orange)",
        "stroke-width": 2,
      });
      svg.setPointerCapture(e.pointerId);
    } else {
      pointer(e);
      locked = !locked;
    }
  };
  svg.onpointermove = (e) => {
    if (anchor || (!locked && !zooming && (!calc || e.buttons === 1)))
      pointer(e);
  };
  svg.onpointercancel = () => {
    anchor = null;
    rectangle?.remove();
    rectangle = null;
  };
  const finishBox = run((e) => {
    const a = anchor,
      b = coords(e),
      p = project(view.bounds);
    svg.onpointercancel();
    if (Math.abs(a.u - b.u) < 8 || Math.abs(a.v - b.v) < 8)
      throw Error("Drag a larger rectangle.");
    change(
      frame(
        p.fromX(Math.min(a.u, b.u)),
        p.fromX(Math.max(a.u, b.u)),
        p.fromY(Math.max(a.v, b.v)),
        p.fromY(Math.min(a.v, b.v)),
      ),
    );
  });
  svg.onpointerup = (e) => {
    if (anchor) finishBox(e);
  };
  function press(label) {
    const focused = document.activeElement;
    const inField = root.contains(focused) && focused.matches("input");
    if (!inField && /^\d$/.test(label)) {
      if (mode === "Zoom") {
        if (zoomKeys.has(label)) zoomKeys.get(label)();
        else report("Plot a data set before using ZoomStat.", true);
        return true;
      }
      if (calc?.shortcut(label)) return true;
    }
    if (label === "Clear") {
      if (inField) return false;
      locked = false;
      zooming = false;
      svg.onpointercancel();
      calc?.erase();
      drawTools?.cancel();
      trace(middle());
      if (calc) calc.here.value = String(location());
      report();
      return true;
    }
    if (label === "Enter") {
      if (pair && focused === pair.field)
        run(() => {
          pair.refresh();
          traceField.focus({ preventScroll: true });
          svg.focus({ preventScroll: true });
          traceField.setSelectionRange(0, traceField.value.length);
        })();
      else if (drawTools && focused !== traceField) drawTools.run();
      else if (apply && focused !== traceField) apply();
      else if (calc && focused !== traceField) calc.enter(focused);
      else
        run(() => {
          typed();
          reframe(location());
          // Enter commits a trace value. Give arrows back to the graph and
          // let the next number replace the committed value.
          if (focused === traceField) {
            svg.focus({ preventScroll: true });
            traceField.setSelectionRange(0, traceField.value.length);
          }
        })();
      return true;
    }
    if (!["Left", "Right", "Up", "Down"].includes(label)) return false;
    const d = label === "Down" || label === "Right" ? 1 : -1;
    if (fields && inField && focused !== traceField) {
      const boxes = Object.values(fields).filter(
          (box) => !box.parentElement.hidden,
        ),
        i = boxes.indexOf(focused);
      const delta = label === "Up" || label === "Down" ? d * 3 : d;
      const next = boxes[(i + delta + boxes.length) % boxes.length];
      next.focus();
      next.select();
      return true;
    }
    run(() => {
      locked = true;
      calc?.erase();
      if (label === "Up" || label === "Down") {
        if (series.length)
          choose((selected() + d + series.length) % series.length);
      } else {
        const step = pair ? pair.step() : range()[2];
        const next = clamp(steppedValue(location(), step, d));
        move(next);
      }
    })();
    return true;
  }
  svg.onkeydown = (e) => {
    if (press(e.key.replace(/^Arrow/, ""))) {
      e.stopPropagation();
      e.preventDefault();
    }
  };
  return { press, dispose };
}
export function drawGraph(host, series, view, button) {
  return mountPlot(host, { series, view, button, mode: "Graph" });
}
export function drawTable(host, series, view, button) {
  return mountPlot(host, { series, view, button, mode: "Table" });
}
