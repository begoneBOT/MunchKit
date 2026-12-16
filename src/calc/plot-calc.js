import { el, row } from "../study/dom.js";
import { formatNumber as fmt } from "./math.js";
import {
  derivative,
  integral,
  zeros,
  extremum,
  point,
} from "./plot-numeric.js";
import {
  project,
  domain,
  at,
  width,
  height,
  variableName,
  boundary,
} from "./plot-geometry.js";
import { svgNode } from "./plot-svg.js";
import { numberBox, pick, value, checked } from "./plot-controls.js";

function area(layer, bounds, curve, a, b) {
  const p = project(bounds);
  const left = Math.max(bounds.xmin, Math.min(a, b)),
    right = Math.min(bounds.xmax, Math.max(a, b));
  if (right <= left) return;
  const clip = (y) => Math.max(-1, Math.min(height + 1, p.y(y)));
  const base = clip(0),
    coords = [p.x(left) + "," + base];
  for (let i = 0; i <= 360; i++) {
    const x = left + ((right - left) * i) / 360,
      y = point(curve.fn, x);
    if (!Number.isFinite(y)) return;
    coords.push(p.x(x) + "," + clip(y));
  }
  coords.push(p.x(right) + "," + base);
  svgNode(layer, "polygon", {
    points: coords.join(" "),
    fill: curve.ink,
    opacity: 0.25,
  });
}

export function calculation(host, api) {
  const { view, series, button, choose, report, trace, clear, getLayers } = api;
  const parameter = !!series[0].param,
    symbol = variableName(series[0]),
    sequence = symbol === "n";
  const names = series.map((s) => s.name);
  const fields = row(host, "plot-calc-fields");
  const modes = [
    "Value",
    "Zero",
    "Minimum",
    "Maximum",
    ...(!parameter ? ["Intersection"] : []),
    ...(sequence ? [] : ["Derivative", "Integral"]),
  ];
  const operation = pick(
    fields,
    "Calculation",
    modes,
    view.operation || "Zero",
  );
  const numbers = [
    "",
    "Value",
    "Zero",
    "Minimum",
    "Maximum",
    "Intersection",
    "Derivative",
    "Integral",
  ];
  for (const option of operation.options) {
    option.label = numbers.indexOf(option.value) + " · " + option.value;
  }
  let acceptingShortcut = true,
    fromShortcut = false;
  function manual() {
    acceptingShortcut = false;
    fromShortcut = false;
  }
  host.addEventListener("pointerdown", manual);
  const first = pick(fields, "Function", names, series[api.selected()].name);
  const second = pick(
    fields,
    "Second function",
    names,
    names.find((n) => n !== first.value),
  );
  const bounds = row(host, "plot-calc-bounds");
  const [min, max] = domain(series[api.selected()], view.bounds);
  const lower = numberBox(bounds, "Lower bound", min);
  const upper = numberBox(bounds, "Upper bound", max);
  const here = numberBox(bounds, "At " + symbol, api.location());
  const out = el(host, "output", "", "plot-answer");
  out.setAttribute("aria-live", "polite");
  const answers = row(host, "plot-solutions");
  const selected = () => series[first.selectedIndex];
  function erase() {
    answers.replaceChildren();
    out.textContent = "";
    clear();
  }
  function select(index) {
    first.selectedIndex = index;
    if (first.value === second.value && series.length > 1)
      second.value = names.find((n) => n !== first.value);
  }
  function change() {
    const op = operation.value;
    const single = op === "Value" || op === "Derivative";
    view.operation = op;
    second.parentElement.hidden = op !== "Intersection";
    lower.parentElement.hidden = upper.parentElement.hidden = single;
    here.parentElement.hidden = !single;
    report();
    choose(first.selectedIndex);
    erase();
  }
  function solve() {
    erase();
    const op = operation.value,
      c = selected();
    const y = (t) => at(c, t).y;
    const text = () =>
      c.name +
      (boundary(c) ? " boundary" : "") +
      (parameter ? " · y(" + symbol + ")" : "");
    const must = (t) => {
      if (sequence && !Number.isSafeInteger(t))
        throw Error("Enter a whole number for n.");
      const n = y(t);
      if (!Number.isFinite(n))
        throw Error("The selected function is undefined at this point.");
      return n;
    };
    const show = (x, label, tail = "") => {
      const p = at(c, x);
      trace(x);
      if (op !== "Value" && op !== "Derivative") here.value = String(x);
      out.textContent =
        label +
        " · " +
        (parameter ? symbol + " = " + fmt(x) + " · " : "") +
        (sequence ? "n = " : "x = ") +
        fmt(p.x) +
        " · y = " +
        fmt(p.y) +
        tail;
    };
    if (op === "Value" || op === "Derivative") {
      const x = value(here),
        f = must(x);
      if (op === "Value") {
        show(x, text());
        return;
      }
      const slope = derivative(y, x);
      if (parameter) {
        const dx = derivative((t) => at(c, t).x, x);
        show(
          x,
          "dy/d" + symbol + " ≈ " + fmt(slope),
          " · dy/dx ≈ " + (dx ? fmt(slope / dx) : "—"),
        );
      } else {
        show(x, "dy/dx ≈ " + fmt(slope));
        const p = project(view.bounds),
          px = p.x(x),
          py = p.y(f);
        const rise = p.y(f + slope) - py,
          run = p.x(x + 1) - px;
        const length = (2 * Math.hypot(width, height)) / Math.hypot(rise, run);
        const u = run * length,
          v = rise * length;
        if (Number.isFinite(px + py + u + v))
          svgNode(getLayers().extras, "line", {
            x1: px - u,
            y1: py - v,
            x2: px + u,
            y2: py + v,
            stroke: "var(--hint)",
            "stroke-width": 2,
            "stroke-dasharray": "8 5",
          });
      }
      return;
    }
    const a = value(lower),
      b = value(upper);
    if (
      sequence &&
      (!Number.isSafeInteger(a) ||
        !Number.isSafeInteger(b) ||
        b < a ||
        b - a >= 4096)
    )
      throw Error("Use increasing integer bounds covering up to 4,096 terms.");
    if (op === "Integral") {
      const result = integral(y, a, b);
      if (!parameter) area(getLayers().shade, view.bounds, c, a, b);
      out.textContent =
        "∫ " +
        text() +
        " d" +
        symbol +
        " ≈ " +
        fmt(result) +
        " · " +
        fmt(a) +
        " to " +
        fmt(b);
      return;
    }
    if (op === "Minimum" || op === "Maximum") {
      let best;
      if (sequence) {
        for (let n = a; n <= b; n++) {
          const v = must(n);
          if (!best || (op === "Maximum" ? v > best.y : v < best.y))
            best = { x: n, y: v };
        }
      } else best = extremum(y, a, b, op === "Maximum");
      show(best.x, op + " · " + text());
      return;
    }
    const cross = op === "Intersection";
    if (cross && (series.length < 2 || second.value === first.value))
      throw Error("Select two different functions for an intersection.");
    const other = series[second.selectedIndex];
    const target = cross ? (x) => y(x) - at(other, x).y : y;
    const hits = sequence ? [] : zeros(target, a, b);
    if (sequence) {
      for (let n = a; n <= b; n++) {
        if (target(n) === 0) hits.push(n);
        if (hits.length > 32)
          throw Error("More than 32 solutions. Narrow the bounds.");
      }
      if (!hits.length) throw Error("No exact match at these integer inputs.");
    }
    const pickHit = (x) =>
      show(x, cross ? c.name + " ∩ " + other.name : "Zero of " + text());
    if (hits.length > 1)
      for (const x of hits)
        button(answers, symbol + " ≈ " + fmt(x), () => pickHit(x));
    const guess = api.location();
    pickHit(
      hits.reduce((best, x) =>
        Math.abs(x - guess) < Math.abs(best - guess) ? x : best,
      ),
    );
  }
  const run = checked(report, solve);
  button(bounds, "Evaluate", run, "plot-primary");
  operation.onchange = first.onchange = () => {
    manual();
    change();
  };
  second.onchange =
    lower.oninput =
    upper.oninput =
    here.oninput =
      () => {
        erase();
        report();
      };
  el(
    host,
    "small",
    sequence
      ? "Search up to 4,096 integer inputs. Zeros and intersections use exact matches."
      : parameter
        ? "Numerical estimates use y(" +
          symbol +
          "). The derivative also reports the curve slope."
        : "Numerical estimates can miss close solutions. Narrow the bounds to isolate a point. Extrema include endpoints.",
    "plot-hint",
  );
  if (series.some(boundary))
    el(
      host,
      "small",
      "Calculations use the boundary curves, including excluded edges.",
      "plot-hint",
    );
  change();
  return {
    run,
    shortcut(key) {
      if (!acceptingShortcut) return false;
      const name = numbers[+key];
      if (!modes.includes(name)) {
        report("Choose one of the numbers in Calculation.", true);
        return true;
      }
      acceptingShortcut = false;
      fromShortcut = true;
      operation.value = name;
      change();
      const input = here.parentElement.hidden ? lower : here;
      input.focus();
      input.select();
      return true;
    },
    enter(focused) {
      if (fromShortcut && focused === lower) {
        upper.focus();
        upper.select();
      } else run();
    },
    erase,
    select,
    lower,
    upper,
    here,
    detail: () => out.textContent,
  };
}
