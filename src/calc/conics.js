import { el } from "../study/dom.js";
import { compile, formatNumber } from "./math.js";
import { frame, project, width, height } from "./plot-geometry.js";
import { draw, svgNode, savePlot } from "./plot-svg.js";

const sections = {
  circle: "Circle",
  ellipse: "Ellipse",
  vertical: "Parabola · up/down",
  horizontal: "Parabola · left/right",
  lateral: "Hyperbola · left/right",
  upright: "Hyperbola · up/down",
};
const families = {
  quadratic: ["Quadratic", (x) => x + "²"],
  linear: ["Linear", (x) => x],
  absolute: ["Absolute value", (x) => "abs(" + x + ")"],
  cubic: ["Cubic", (x) => x + "³"],
  square: ["Square root", (x) => "sqrt(" + x + ")"],
  cube: ["Cube root", (x) => "cbrt(" + x + ")"],
  reciprocal: ["Reciprocal", (x) => "1/" + x],
  exponential: ["Exponential", (x) => "2^" + x],
  logarithm: ["Logarithm", (x) => "logbase(" + x + ",2)"],
  sine: ["Sine", (x) => "sin(" + x + ")"],
  cosine: ["Cosine", (x) => "cos(" + x + ")"],
};
const fmt = (n) => formatNumber(+n.toPrecision(7)).replaceAll("-", "−");
const point = ([x, y]) => "(" + fmt(x) + ", " + fmt(y) + ")";
const plus = (expr, x) =>
  !x ? expr : expr + (x < 0 ? "-" : "+") + Math.abs(x);
const shift = (variable, h) => (h ? "(" + plus(variable, -h) + ")" : variable);
const times = (n, text) =>
  n === 1 ? text : n === -1 ? "-" + text : n + "*" + text;
const trig = (kind) => kind === "sine" || kind === "cosine";
const readable = (expr) => expr.replaceAll("*", "·").replaceAll("-", "−");
const origin = (x, y) => [-x, x, -y, y];
const guide = (x1, y1, x2, y2) => [
  [x1, y1],
  [x2, y2],
];
const interval = (mid, span) =>
  "[" + fmt(mid - span) + ", " + fmt(mid + span) + "]";
const sides = (h, k, c, vertical) =>
  [-1, 1].map((sign) => (vertical ? [h, k + sign * c] : [h + sign * c, k]));
const joined = (points) => points.map(point).join("  ");
const defaults = (kind, degrees = false) =>
  Object.hasOwn(families, kind)
    ? { a: 1, b: 1, h: trig(kind) && degrees ? 45 : 1, k: -1 }
    : kind === "circle"
      ? { r: 3, h: 0, k: 0 }
      : ["vertical", "horizontal"].includes(kind)
        ? { p: 1, h: 0, k: 0 }
        : { a: kind === "ellipse" ? 4 : 3, b: 2, h: 0, k: 0 };

function controls(kind, degrees) {
  const transform = Object.hasOwn(families, kind);
  const angle = trig(kind) && degrees;
  const specs = {
    h: ["X shift", angle ? -360 : -10, angle ? 360 : 10, angle ? 5 : 0.1],
    k: ["Y shift", -10, 10, 0.1],
    r: ["Radius", 0.1, 10, 0.1],
    p: ["Focus offset", -6, 6, 0.1],
    a: transform ? ["Y scale", -5, 5, 0.1] : ["X radius", 0.1, 10, 0.1],
    b: transform ? ["X factor", -5, 5, 0.1] : ["Y radius", 0.1, 10, 0.1],
  };
  return Object.keys(defaults(kind)).map((key) => [key, ...specs[key]]);
}
function conic(kind, v, degrees) {
  const { h, k, a, b, p, r } = v;
  const x = shift("x", h),
    y = shift("y", k);
  const result = {
    points: [[h, k]],
    guides: [],
    features: [["Center", point([h, k])]],
  };
  const { points, features, guides } = result;
  // Equal X/Y pixel scales keep the conic's shape and focal distances intact.
  function fit(rx, ry) {
    const q = Math.max(
      4,
      ((Math.abs(h) + rx + 1) * height) / width,
      Math.abs(k) + ry + 1,
    );
    result.bounds = origin((q * width) / height, q);
    return q;
  }
  if (kind === "circle" || kind === "ellipse") {
    const ax = kind === "circle" ? r : a,
      by = kind === "circle" ? r : b,
      turn = degrees ? 360 : 2 * Math.PI;
    fit(ax, by);
    result.range = [0, turn, turn / 360];
    result.pairs = [
      [plus(times(ax, "cos(t)"), h), plus(times(by, "sin(t)"), k)],
    ];
    if (kind === "circle") {
      result.equation = x + "² + " + y + "² = " + fmt(r * r);
      features.push(
        ["Radius", fmt(r)],
        ["Area", fmt(Math.PI * r * r)],
        ["Circumference", fmt(2 * Math.PI * r)],
      );
      guides.push(guide(h, k, h + r, k));
      points.push([h + r, k]);
    } else {
      result.equation =
        x + "² / " + fmt(a * a) + " + " + y + "² / " + fmt(b * b) + " = 1";
      const vertical = b > a,
        major = Math.max(a, b),
        minor = Math.min(a, b);
      const c = Math.sqrt((major - minor) * (major + minor));
      const foci = c ? sides(h, k, c, vertical) : [[h, k]];
      features.push(
        ["Axes", "X " + fmt(2 * a) + " · Y " + fmt(2 * b)],
        [c ? "Foci" : "Coincident foci", joined(foci)],
        ["Eccentricity", fmt(c / major)],
      );
      if (c) points.push(...foci);
      guides.push(guide(h - a, k, h + a, k), guide(h, k - b, h, k + b));
    }
  } else if (kind === "vertical" || kind === "horizontal") {
    const horizontal = kind === "horizontal",
      factor = 4 * p;
    const focus = horizontal ? [h + p, k] : [h, k + p];
    const q = fit(1.4 * Math.abs(p), 1.4 * Math.abs(p)),
      w = (q * width) / height;
    result.equation =
      (horizontal ? y : x) + "² = " + fmt(factor) + "·" + (horizontal ? x : y);
    if (horizontal) {
      const span = q + Math.abs(k);
      result.pairs = [[plus("t²/(" + factor + ")", h), plus("t", k)]];
      result.range = [-span, span, span / 200];
      guides.push(guide(h - p, -q, h - p, q));
    } else {
      result.expressions = [plus(x + "²/(" + factor + ")", k)];
      guides.push(guide(-w, k - p, w, k - p));
    }
    points.push(focus);
    result.features = [
      ["Vertex", point([h, k])],
      ["Focus", point(focus)],
      [
        "Directrix",
        (horizontal ? "x = " : "y = ") + fmt((horizontal ? h : k) - p),
      ],
      [
        "Opens",
        horizontal ? (p > 0 ? "Right" : "Left") : p > 0 ? "Up" : "Down",
      ],
    ];
  } else {
    const vertical = kind === "upright",
      c = Math.hypot(a, b);
    const u = x + "² / " + fmt(a * a),
      w = y + "² / " + fmt(b * b);
    result.equation = (vertical ? w + " − " + u : u + " − " + w) + " = 1";
    const q = fit(vertical ? 1.5 * a : 1.2 * c, vertical ? 1.2 * c : 1.5 * b),
      span = (q * width) / height;
    const t = Math.asinh(1 + 2 * Math.max(span / a, q / b));
    result.range = [-t, t, t / 200];
    result.pairs = [1, -1].map((sign) =>
      vertical
        ? [plus(times(a, "sinh(t)"), h), plus(times(sign * b, "cosh(t)"), k)]
        : [plus(times(sign * a, "cosh(t)"), h), plus(times(b, "sinh(t)"), k)],
    );
    const foci = sides(h, k, c, vertical);
    points.push(...foci);
    features.push(
      ["Vertices", joined(sides(h, k, vertical ? b : a, vertical))],
      ["Foci", joined(foci)],
      ["Asymptotes", readable(y + " = ±" + fmt(b / a) + "·" + x)],
    );
    for (const slope of [b / a, -b / a])
      guides.push(
        guide(-span, k + slope * (-span - h), span, k + slope * (span - h)),
      );
  }
  result.equation = readable(result.equation);
  return result;
}

function transformation(kind, { a, b, h, k }, degrees) {
  const [, rule] = families[kind];
  const x = shift("x", h);
  const grouped = [
    "quadratic",
    "linear",
    "cubic",
    "reciprocal",
    "exponential",
  ].includes(kind);
  const argument = grouped
    ? b === 1
      ? x
      : "(" + times(b, x) + ")"
    : b === 1
      ? plus("x", -h)
      : times(b, x);
  const expression = plus(times(a, rule(argument)), k);
  const period = (degrees ? 360 : 2 * Math.PI) / Math.abs(b);
  const dx = trig(kind)
    ? Math.max(degrees ? 360 : 2 * Math.PI, Math.abs(h) + period * 0.7)
    : Math.max(
        9,
        Math.abs(h) + 3,
        ["logarithm", "reciprocal"].includes(kind)
          ? Math.abs(h + 1 / b) + 1
          : 0,
      );
  const dy = Math.max(
    trig(kind) ? 3 : 6,
    Math.abs(k) + Math.max(2, 1.25 * Math.abs(a)),
  );
  const guides = [],
    points = [],
    features = [];
  const vertical = () => guides.push(guide(h, -dy, h, dy));
  const horizontal = () => guides.push(guide(-dx, k, dx, k));
  const anchor = (label, x = h, y = k) => {
    points.push([x, y]);
    features.push([label, point([x, y])]);
  };
  const range = (test, variable, n) =>
    variable + (test ? " ≥ " : " ≤ ") + fmt(n);
  if (trig(kind)) {
    horizontal();
    anchor(
      kind === "sine" ? "Midline point" : "Turning point",
      h,
      kind === "sine" ? k : k + a,
    );
    features.push(
      ["Amplitude", fmt(Math.abs(a))],
      ["Period", fmt(period) + (degrees ? "°" : " rad")],
      ["Range", interval(k, Math.abs(a))],
    );
  } else if (kind === "reciprocal") {
    horizontal();
    vertical();
    features.push(["Asymptotes", "x = " + fmt(h) + " · y = " + fmt(k)]);
    anchor("Point", h + 1 / b, k + a);
  } else if (kind === "exponential") {
    horizontal();
    anchor("Point", h, k + a);
    features.push(
      ["Asymptote", "y = " + fmt(k)],
      ["Range", "y" + (a > 0 ? " > " : " < ") + fmt(k)],
    );
  } else if (kind === "logarithm") {
    vertical();
    anchor("Point", h + 1 / b, k);
    features.push(
      ["Asymptote", "x = " + fmt(h)],
      ["Domain", "x" + (b > 0 ? " > " : " < ") + fmt(h)],
    );
  } else if (kind === "square") {
    anchor("Endpoint");
    features.push(
      ["Domain", range(b > 0, "x", h)],
      ["Range", range(a > 0, "y", k)],
    );
  } else if (kind === "quadratic" || kind === "absolute") {
    vertical();
    anchor("Vertex");
    features.push(
      ["Symmetry", "x = " + fmt(h)],
      ["Range", range(a > 0, "y", k)],
    );
  } else {
    anchor(kind === "linear" ? "Point" : "Center");
    features.push(
      kind === "linear"
        ? ["Slope", fmt(a * b)]
        : ["Direction", a * b > 0 ? "Increasing" : "Decreasing"],
    );
  }
  if (!trig(kind))
    features.push(["Horizontal scale", fmt(1 / Math.abs(b)) + "×"]);
  return {
    equation: "y = " + readable(expression),
    expressions: [expression],
    bounds: origin(dx, dy),
    parent: rule("x"),
    features,
    points,
    guides,
  };
}

export function exploreCurve(kind, settings = {}, degrees = false) {
  if (!Object.hasOwn(sections, kind) && !Object.hasOwn(families, kind))
    throw Error("Select a curve.");
  const values = { ...defaults(kind, degrees), ...settings };
  for (const [key, label, min, max] of controls(kind, degrees)) {
    const n = values[key],
      nonzero = !["h", "k"].includes(key);
    if (
      !Number.isFinite(n) ||
      n < min ||
      n > max ||
      (nonzero && Math.abs(n) < 0.1)
    )
      throw Error(
        label +
          " must be " +
          min +
          " to " +
          max +
          (nonzero && min < 0 ? ", with magnitude ≥ 0.1." : "."),
      );
  }
  return Object.hasOwn(sections, kind)
    ? conic(kind, values, degrees)
    : transformation(kind, values, degrees);
}

function trace(svg, model, degrees, guideOn, showParent, locked) {
  const bounds = locked || frame(...model.bounds),
    p = project(bounds);
  const line = (text, name, ink) => ({
    fn: compile(text, { degrees }),
    name,
    text,
    ink,
  });
  const curves = model.pairs
    ? model.pairs.map(([x, y], i) => {
        const options = { degrees, variable: "t" };
        const a = compile(x, options),
          b = compile(y, options);
        return {
          name: "P" + (i + 1),
          text: "(" + x + ", " + y + ")",
          ink: "var(--curve0)",
          range: model.range,
          param: (t) => ({ x: a(t), y: b(t) }),
        };
      })
    : [line(model.expressions[0], "Y1", "var(--curve0)")];
  if (showParent && model.parent)
    curves.unshift(line(model.parent, "Parent", "var(--hint)"));
  const { shade, extras } = draw(svg, {
    series: curves,
    points: [],
    view: {
      bounds,
      plotFormat: { style: "Line", axes: true, grid: "Lines", numbers: true },
    },
  });
  for (const path of svg.querySelectorAll("[data-function]")) {
    if (path.dataset.function === "Parent") {
      path.setAttribute("stroke-dasharray", "10 8");
      path.setAttribute("opacity", "0.78");
    } else path.setAttribute("stroke-width", "5");
  }
  for (const label of svg.querySelectorAll("text"))
    label.setAttribute("font-size", 22);
  if (guideOn) {
    for (const [[x, y], [u, v]] of model.guides)
      svgNode(shade, "line", {
        x1: p.x(x),
        y1: p.y(y),
        x2: p.x(u),
        y2: p.y(v),
        stroke: "var(--curve1)",
        "stroke-width": 3,
        "stroke-dasharray": "8 6",
      });
    for (const [i, [x, y]] of model.points.entries()) {
      const marker = svgNode(extras, "circle", {
        cx: p.x(x),
        cy: p.y(y),
        r: 8,
        fill: i ? "var(--curve2)" : "var(--curve1)",
        stroke: "var(--paper)",
        "stroke-width": 3,
      });
      svgNode(marker, "title", {}, point([x, y]));
    }
  }
  return bounds;
}

export function mountConics(host, ctx) {
  const { state, mode, button } = ctx,
    transform = mode === "Transform";
  const memory = (state.curveUI ??= {});
  const store = (memory[mode] ??= {
    kind: transform ? "quadratic" : "ellipse",
    byFamily: {},
    parent: true,
    guides: true,
  });
  const root = el(host, "div", "", "cn-panel");
  const top = el(root, "div", "", "cn-tools");
  button(top, "‹ Apps", () => ctx.open("Apps"));
  const select = el(top, "select");
  select.setAttribute(
    "aria-label",
    transform ? "Function family" : "Conic section",
  );
  for (const [id, label] of Object.entries(transform ? families : sections))
    el(select, "option", transform ? label[0] : label).value = id;
  select.value = store.kind;
  const modeKey = () =>
    store.kind + (trig(store.kind) && degrees() ? ":deg" : "");
  const degrees = () => state.degrees ?? ctx.degrees;
  let model, bounds, boxes, values, drag;
  select.onchange = () => {
    store.kind = select.value;
    rebuild();
  };
  button(top, "Reset", () => {
    delete store.byFamily[modeKey()];
    rebuild();
  });
  const plot = button(
    top,
    "Open graph",
    () => {
      if (!model) return;
      if (model.pairs)
        ctx.plotParametric(model.pairs, model.range, model.bounds);
      else ctx.plotFunctions(model.expressions, model.bounds);
    },
    "calc-action",
  );
  plot.title = "Send this curve and its window to the main graph";
  const expression = el(root, "div", "", "cn-eq");
  expression.setAttribute("role", "status");
  const stage = el(root, "div", "", "cn-stage");
  const svg = svgNode(stage, "svg", {
    viewBox: "0 0 " + width + " " + height,
    role: "img",
  });
  const facts = el(stage, "dl", "", "cn-facts");
  const controlsArea = el(root, "div", "", "cn-controls");
  const footer = el(root, "div", "", "cn-tools");
  function check(title, key) {
    const label = el(footer, "label");
    const box = el(label, "input");
    box.type = "checkbox";
    box.checked = store[key];
    el(label, "span", title);
    box.onchange = () => {
      store[key] = box.checked;
      render();
    };
  }
  check("Guides", "guides");
  if (transform) check("Parent", "parent");
  const save = button(footer, "Save SVG", () => {
    if (!model) return;
    const series = [
      {
        name: select.selectedOptions[0].textContent,
        ink: "var(--curve0)",
        text: model.equation,
      },
    ];
    if (model.parent && store.parent)
      series.push({
        name: "Parent",
        ink: "var(--hint)",
        text: "y = " + model.parent,
      });
    return savePlot("SVG", svg, { series, download: ctx.download });
  });
  el(
    root,
    "small",
    transform
      ? "Drag to shift. In y = a·f(b·(x−h)) + k, negatives reflect the curve and horizontal distances scale by 1/|b|. The dashed parent stays in the preview."
      : "Drag to shift. The teal point marks the center or vertex. Orange marks the radius endpoint or foci. Open graph to trace the curve.",
    "cn-help",
  );

  function read(key) {
    return compile(values[key], {
      degrees: degrees(),
      ans: state.ans ?? ctx.ans,
      variables: state.variables ?? ctx.variables,
      variable: false,
    })();
  }
  function render() {
    try {
      const params = {};
      for (const { key, slider } of boxes) {
        let n;
        try {
          n = read(key);
        } catch (e) {
          throw Error(key + " · " + e.message);
        }
        if (Number.isFinite(n)) slider.value = n;
        params[key] = n;
      }
      const next = exploreCurve(store.kind, params, degrees());
      bounds = trace(
        svg,
        next,
        degrees(),
        store.guides,
        store.parent,
        drag?.bounds,
      );
      model = next;
      facts.replaceChildren();
      for (const [name, value] of model.features) {
        const tile = el(facts, "div");
        el(tile, "dt", name);
        el(tile, "dd", value);
      }
      svg.setAttribute(
        "aria-label",
        select.selectedOptions[0].textContent + ". " + model.equation,
      );
      expression.textContent = model.equation;
      expression.classList.remove("cn-invalid");
      plot.disabled = save.disabled = false;
    } catch (e) {
      expression.textContent = e.message;
      expression.classList.add("cn-invalid");
      svg.replaceChildren();
      svg.setAttribute("aria-label", "Check the parameters.");
      facts.replaceChildren();
      model = null;
      plot.disabled = save.disabled = true;
    }
  }
  function rebuild() {
    drag = null;
    controlsArea.replaceChildren();
    values = store.byFamily[modeKey()] ??= Object.fromEntries(
      Object.entries(defaults(store.kind, degrees())).map(([k, v]) => [
        k,
        String(v),
      ]),
    );
    boxes = controls(store.kind, degrees()).map(
      ([key, label, min, max, step]) => {
        const group = el(controlsArea, "div");
        const id = key + " · " + label;
        const title = el(group, "label", id);
        const input = el(title, "input");
        input.type = "text";
        input.autocomplete = "off";
        input.inputMode = "decimal";
        input.maxLength = 48;
        input.value = values[key];
        input.title = min + " to " + max;
        const slider = el(group, "input");
        slider.type = "range";
        Object.assign(slider, { min, max, step });
        slider.setAttribute("aria-label", "Adjust " + id);
        slider.onkeydown = (e) => {
          if (e.key.startsWith("Arrow")) e.stopPropagation();
        };
        slider.oninput = () => {
          if (+slider.value === 0 && ["a", "b", "p"].includes(key))
            slider.value = +values[key] > 0 ? -0.1 : 0.1;
          values[key] = input.value = slider.value;
          render();
        };
        input.oninput = () => {
          values[key] = input.value;
          render();
        };
        return { key, input, slider };
      },
    );
    render();
  }
  // Drag by the change in graph coordinates. Keep the window still until
  // release so moving an anchor outwards cannot move the pointer target.
  svg.onpointerdown = (e) => {
    if (!model || e.button !== 0 || drag) return;
    const inverse = svg.getScreenCTM()?.inverse();
    if (!inverse) return;
    const pos = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
    drag = {
      id: e.pointerId,
      inverse,
      pos,
      bounds,
      h: read("h"),
      k: read("k"),
    };
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove = (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const next = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      drag.inverse,
    );
    const { pos, bounds: b } = drag;
    for (const { key, slider, input } of boxes) {
      if (key !== "h" && key !== "k") continue;
      const change =
        key === "h"
          ? ((next.x - pos.x) * (b.xmax - b.xmin)) / width
          : ((pos.y - next.y) * (b.ymax - b.ymin)) / height;
      const unit = Number(slider.step);
      const value = Math.round((drag[key] + change) / unit) * unit;
      values[key] = input.value = String(
        +Math.max(+slider.min, Math.min(+slider.max, value)).toFixed(1),
      );
    }
    render();
  };
  svg.onlostpointercapture = () => {
    if (drag) {
      drag = null;
      render();
    }
  };
  rebuild();
  return {
    refresh: rebuild,
    press(key) {
      if (key === "Enter") {
        render();
        return true;
      }
      return false;
    },
    dispose() {
      drag = null;
      root.remove();
    },
  };
}
