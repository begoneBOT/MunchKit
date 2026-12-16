import { el } from "../study/dom.js";
import { compile, formatNumber as fmt } from "./math.js";
import { trigValue } from "./numbers.js";
import { width, height, spacing, project } from "./plot-geometry.js";
import { draw, svgNode } from "./plot-svg.js";

// NIST SRD 121, 2022 CODATA recommended values. Last column is standard
// uncertainty in the same units. F = e Nₐ, R = k Nₐ use the exact SI factors.
const source = "https://physics.nist.gov/cuu/Constants/Table/allascii.txt";
export const constants = [
  ["c", "Speed of light in vacuum", "299792458", "m s⁻¹"],
  ["gₙ", "Standard gravity", "9.80665", "m s⁻²"],
  ["G", "Gravitational constant", "6.67430e-11", "m³ kg⁻¹ s⁻²", "1.5e-15"],
  ["h", "Planck constant", "6.62607015e-34", "J s"],
  ["e", "Elementary charge", "1.602176634e-19", "C"],
  ["k", "Boltzmann constant", "1.380649e-23", "J K⁻¹"],
  ["Nₐ", "Avogadro constant", "6.02214076e23", "mol⁻¹"],
  ["R", "Molar gas constant", "8.31446261815324", "J mol⁻¹ K⁻¹"],
  ["F", "Faraday constant", "96485.3321233100184", "C mol⁻¹"],
  ["mₑ", "Electron mass", "9.1093837139e-31", "kg", "2.8e-40"],
  ["mₚ", "Proton mass", "1.67262192595e-27", "kg", "5.2e-37"],
  ["mₙ", "Neutron mass", "1.67492750056e-27", "kg", "8.5e-37"],
  ["mᵤ", "Atomic mass constant", "1.66053906892e-27", "kg", "5.2e-37"],
  ["ε₀", "Vacuum permittivity", "8.8541878188e-12", "F m⁻¹", "1.4e-21"],
  ["μ₀", "Vacuum permeability", "1.25663706127e-6", "N A⁻²", "2.0e-16"],
  [
    "α",
    "Fine-structure constant",
    "7.2973525643e-3",
    "dimensionless",
    "1.1e-12",
  ],
  ["a₀", "Bohr radius", "5.29177210544e-11", "m", "8.2e-21"],
  ["μB", "Bohr magneton", "9.2740100657e-24", "J T⁻¹", "2.9e-33"],
  ["R∞", "Rydberg constant", "10973731.568157", "m⁻¹", "0.000012"],
  ["atm", "Standard atmosphere", "101325", "Pa"],
  ["eV", "Electron volt", "1.602176634e-19", "J"],
];

// Retain significant trailing zeros and the written scale. Exact integer
// arithmetic keeps decimal ties exact even after division or cancellation.
const pow10 = (n) => 10n ** BigInt(n);
const abs = (n) => (n < 0n ? -n : n);
export function measurement(text) {
  const raw = String(text).trim().replaceAll("−", "-");
  const match =
    raw.length <= 40 &&
    /^([+-]?)(\d+(?:\.\d*)?|\.\d+)(?:e([+-]?\d{1,3}))?$/i.exec(raw);
  if (!match)
    throw Error("Enter a decimal measurement such as 1.20 or 3.04e−5.");
  const [, sign, mantissa, scale = "0"] = match;
  const [integer, decimals] = mantissa.split(".");
  const digits = integer + (decimals || "");
  if (digits.length > 24 || Math.abs(+scale) > 99)
    throw Error("Use up to 24 digits and an exponent from −99 to 99.");
  const significant = digits.replace(/^0+/, "");
  const placeholders =
    decimals === undefined ? significant.match(/0*$/)[0].length : 0;
  const exponent = Number(scale) - (decimals?.length || 0);
  return {
    n: BigInt(sign + digits),
    exponent,
    place: exponent + placeholders,
    figures: significant
      ? significant.length - placeholders
      : decimals?.length || 1,
  };
}

function decimalOrder(n, d) {
  const k = n.toString().length - d.toString().length;
  return k - Number(k < 0 ? n * pow10(-k) < d : n < d * pow10(k));
}

function writePrecision(n, place) {
  const digits = abs(n).toString();
  const sign = n < 0n ? "-" : "";
  if (!n && place >= 0) return place ? "0e" + place : "0";
  if (
    place > 0 ||
    (!place && digits.endsWith("0")) ||
    (n && (place < -12 || digits.length + place > 15))
  ) {
    return (
      sign +
      digits[0] +
      (digits.length > 1 ? "." + digits.slice(1) : "") +
      "e" +
      (digits.length - 1 + place)
    );
  }
  if (!place) return sign + digits;
  const padded = digits.padStart(1 - place, "0");
  return sign + padded.slice(0, place) + "." + padded.slice(place);
}

export function significantResult(left, operation, right, ties = "even") {
  let { n, exponent, place, figures } = measurement(left);
  let d = 1n;
  let byFigures = false;
  if (ties !== "even" && ties !== "away") throw Error("Choose a tie rule.");
  if (operation === "sig" || operation === "places") {
    byFigures = operation === "sig";
    const min = +byFigures;
    if (!/^\d{1,2}$/.test(String(right)) || +right < min || +right > 24)
      throw Error("Choose a whole number from " + min + " to 24.");
    if (byFigures) figures = +right;
    else place = -Number(right);
  } else {
    const b = measurement(right);
    if (operation === "+" || operation === "-") {
      const e = Math.min(exponent, b.exponent);
      n =
        n * pow10(exponent - e) +
        (operation === "+" ? b.n : -b.n) * pow10(b.exponent - e);
      exponent = e;
      place = Math.max(place, b.place);
    } else if (operation === "*" || operation === "/") {
      byFigures = true;
      figures = Math.min(figures, b.figures);
      if (operation === "*") {
        n *= b.n;
        exponent += b.exponent;
      } else {
        if (!b.n) throw Error("Cannot divide by zero.");
        d = abs(b.n);
        if (b.n < 0n) n = -n;
        exponent -= b.exponent;
      }
    } else throw Error("Choose a measurement operation.");
  }
  if (byFigures)
    place = n ? decimalOrder(abs(n), d) + exponent - figures + 1 : -figures;
  const shift = exponent - place;
  const a = abs(n) * pow10(Math.max(0, shift));
  d *= pow10(Math.max(0, -shift));
  let rounded = a / d;
  const comparison = 2n * (a % d) - d;
  if (
    comparison > 0n ||
    (comparison === 0n && (ties === "away" || rounded % 2n))
  )
    rounded++;
  if (byFigures && rounded.toString().length > figures) {
    rounded /= 10n;
    place++;
  }
  const text = writePrecision(n < 0n ? -rounded : rounded, place);
  return {
    text,
    value: Number(text),
    place,
    figures: byFigures ? figures : measurementFigures(rounded, place),
    tie: comparison === 0n,
  };
}

function measurementFigures(rounded, place) {
  return rounded ? rounded.toString().length : Math.max(1, -place);
}

const turn = (degrees) => (degrees ? 360 : 2 * Math.PI);
const angleUnits = (radians, degrees) =>
  degrees ? (radians * 180) / Math.PI : radians;
const coordinates = (v) => [v.x, v.y];
export function vector(first, second, polar = false, degrees = false) {
  if (
    ![first, second].every(Number.isFinite) ||
    Math.max(Math.abs(first), Math.abs(second)) > 1e9
  )
    throw Error("Use real entries within ±10⁹.");
  if (polar && first < 0) throw Error("Magnitude must be nonnegative.");
  if (
    (polar ? [first] : [first, second]).some((n) => n && Math.abs(n) < 1e-120)
  )
    throw Error("Use zero or lengths of at least 10⁻¹²⁰.");
  if (!polar) return { x: first, y: second };
  // Reduce opposing directions to the same angle before taking sine/cosine.
  const half = turn(degrees) / 2;
  const theta = degrees ? second % 360 : second;
  const opposite = degrees && Math.abs(theta) > half / 2;
  const angle = opposite ? theta - Math.sign(theta) * half : theta;
  const length = opposite ? -first : first;
  return {
    x: length * trigValue(angle, true, degrees) || 0,
    y: length * trigValue(angle, false, degrees) || 0,
  };
}
function describe({ x, y }, degrees) {
  const magnitude = Math.hypot(x, y);
  return {
    x,
    y,
    magnitude,
    angle: magnitude ? angleUnits(Math.atan2(y, x), degrees) : null,
  };
}
export function combineVectors(a, b, subtract = false, degrees = false) {
  const sign = subtract ? -1 : 1;
  const r = { x: a.x + sign * b.x, y: a.y + sign * b.y };
  const rows = [a, b, r].map((v) => describe(v, degrees));
  const dot = a.x * b.x + a.y * b.y;
  const cross = a.x * b.y - a.y * b.x;
  let angle = null;
  if (rows[0].magnitude && rows[1].magnitude) {
    const [ax, ay] = coordinates(a).map((n) => n / rows[0].magnitude);
    const [bx, by] = coordinates(b).map((n) => n / rows[1].magnitude);
    angle = angleUnits(
      Math.atan2(Math.abs(ax * by - ay * bx), ax * bx + ay * by),
      degrees,
    );
  }
  return { rows, dot, cross, angle };
}

function options(parent, label, choices, selected) {
  const select = el(parent, "select");
  select.setAttribute("aria-label", label);
  for (const [key, text] of choices) el(select, "option", text).value = key;
  select.value = selected;
  return select;
}
function input(parent, label, value) {
  const field = el(parent, "input");
  field.type = "text";
  field.inputMode = "decimal";
  field.maxLength = 96;
  field.setAttribute("aria-label", label);
  field.value = value;
  field.autocomplete = "off";
  return field;
}
function save(ctx, label, value) {
  ctx.setAnswer(value);
  ctx.message?.(label + " saved in Ans.");
}
function plotBounds(rows) {
  const extent = Math.max(
    ...rows.map(({ x, y }) =>
      Math.max((Math.abs(x) * height) / width, Math.abs(y)),
    ),
  );
  const y = (extent || 1) * 1.38,
    x = (y * width) / height;
  const step = spacing(2 * y);
  return { xmin: -x, xmax: x, ymin: -y, ymax: y, xscl: step, yscl: step };
}
const color = (i) => "var(--curve" + i + ")";

function arrows(svg, rows, bounds) {
  const { marks } = draw(svg, {
    view: { bounds, plotFormat: { axes: true, grid: "Lines", numbers: true } },
    series: [],
    points: [],
  });
  const p = project(bounds);
  const ends = rows.map((v) => [p.x(v.x), p.y(v.y)]);
  svgNode(marks, "line", {
    x1: ends[0][0],
    y1: ends[0][1],
    x2: ends[2][0],
    y2: ends[2][1],
    stroke: color(1),
    "stroke-dasharray": "9 8",
    "stroke-width": 3,
  });
  for (const [index, [x, y]] of ends.entries()) {
    const ink = color(index);
    const dx = x - width / 2,
      dy = y - height / 2;
    const scale = Math.min(0.5, 19 / (Math.hypot(dx, dy) || 1));
    const u = scale * dx,
      v = scale * dy;
    svgNode(marks, "line", {
      x1: width / 2,
      y1: height / 2,
      x2: x,
      y2: y,
      stroke: ink,
      "stroke-width": index === 2 ? 6 : 4,
    });
    svgNode(marks, "polygon", {
      points: [
        x,
        y,
        x - u - v / 2,
        y - v + u / 2,
        x - u + v / 2,
        y - v - u / 2,
      ].join(" "),
      fill: ink,
    });
    if (!dx && !dy) svgNode(marks, "circle", { cx: x, cy: y, r: 6, fill: ink });
    const nearby = ends.some(
      ([a, b], i) => i !== index && Math.hypot(a - x, b - y) < 45,
    );
    const [ox, oy] = nearby
      ? [
          [-19, -10],
          [16, -10],
          [-6, 28],
        ][index]
      : [dx < 0 ? -23 : 9, dy < 0 ? -6 : 20];
    svgNode(
      marks,
      "text",
      {
        x: x + ox,
        y: y + oy,
        fill: ink,
        "font-size": 24,
        "font-weight": 750,
        stroke: "var(--paper)",
        "stroke-width": 6,
        "paint-order": "stroke",
      },
      "ABR"[index],
    );
  }
  // Non-rendering hit areas make even zero-length vectors draggable.
  ends.slice(0, 2).forEach(([cx, cy], i) => {
    svgNode(marks, "circle", {
      cx,
      cy,
      r: 24,
      fill: "transparent",
      "data-tip": i,
    });
  });
}
function vectors(host, ctx, s) {
  const deg = !!(ctx.state.degrees ?? ctx.degrees);
  const unit = deg ? "°" : " rad";
  const parse = (text, degrees = deg) =>
    compile(text, {
      degrees,
      variable: false,
      ans: ctx.state.ans ?? ctx.ans,
      variables: ctx.variables,
    })();
  const evaluate = (v, degrees = deg) =>
    v.saved ||
    vector(parse(v.a, degrees), parse(v.b, degrees), v.polar, degrees);
  function assign(v, xy) {
    const { x, y, magnitude, angle } = describe(xy, deg);
    v.a = String(v.polar ? magnitude : x);
    v.b = String(v.polar ? (angle ?? 0) : y);
    v.saved = xy;
  }
  const controls = el(host, "div", "", "sc-controls");
  const operation = options(
    controls,
    "Vector operation",
    [
      ["+", "R = A + B"],
      ["-", "R = A − B"],
    ],
    s.operation,
  );
  el(controls, "small", "Drag A or B • Select a value for Ans");
  const editors = s.inputs.map((v, i) => {
    const name = "AB"[i];
    if (v.polar && s.degrees !== deg) {
      try {
        assign(v, evaluate(v, s.degrees));
      } catch {
        v.b = "";
      }
    }
    const row = el(host, "div", "", "sc-edit");
    el(row, "strong", name).style.color = color(i);
    const mode = options(
      row,
      name + " format",
      [
        ["xy", "x, y"],
        ["polar", "Polar"],
      ],
      v.polar ? "polar" : "xy",
    );
    const fields = ["a", "b"].map((key, j) => {
      const label = el(row, "label");
      const text = el(label, "span");
      const field = input(label, "", v[key]);
      field.oninput = () => {
        v[key] = field.value;
        v.saved = null;
        render();
      };
      return () => {
        const caption = (v.polar ? ["Length", "θ" + unit] : ["x", "y"])[j];
        text.textContent = caption;
        field.setAttribute("aria-label", name + " " + caption);
        field.value = v[key];
      };
    });
    const sync = () => fields.forEach((update) => update());
    mode.onchange = () => {
      try {
        const xy = evaluate(v);
        v.polar = mode.value === "polar";
        assign(v, xy);
        sync();
        render();
      } catch (e) {
        mode.value = v.polar ? "polar" : "xy";
        report(name + " · " + e.message);
      }
    };
    sync();
    return sync;
  });
  s.degrees = deg;
  operation.onchange = () => {
    s.operation = operation.value;
    render();
  };
  const chart = svgNode(host, "svg", {
    viewBox: [0, 0, width, height].join(" "),
    role: "img",
    "aria-label": "Vector A, B and resultant R",
    class: "sc-chart",
  });
  const error = el(host, "div", "", "calc-error");
  error.setAttribute("role", "status");
  const summary = el(host, "div", "", "sc-summary");
  let drag, bounds;
  function report(message) {
    error.textContent = message;
    summary.replaceChildren();
    chart.replaceChildren();
    chart.setAttribute("hidden", "");
    bounds = null;
  }
  function render() {
    const [a, b] = s.inputs.map((v, i) => {
      try {
        return evaluate(v);
      } catch (e) {
        return "AB"[i] + " · " + e.message;
      }
    });
    if (typeof a === "string" || typeof b === "string")
      return report([a, b].find((v) => typeof v === "string"));
    const { rows, dot, cross, angle } = combineVectors(
      a,
      b,
      s.operation === "-",
      deg,
    );
    error.textContent = "";
    chart.removeAttribute("hidden");
    bounds = drag?.bounds || plotBounds(rows);
    arrows(chart, rows, bounds);
    summary.replaceChildren();
    const table = el(summary, "div", "", "sc-table");
    const headers = ["", "x", "y", "Length", deg ? "θ (°)" : "θ (rad)"];
    for (const text of headers) el(table, "small", text);
    function cell(parent, label, value, prefix = "", suffix = "") {
      const text =
        prefix +
        (value === null ? "—" : String(+value.toPrecision(7)) + suffix);
      if (value === null) return el(parent, "span", text);
      const b = ctx.button(parent, text, () => save(ctx, label, value));
      b.setAttribute("aria-label", label + " " + fmt(value) + " to Ans");
      b.title = label + " = " + value + " → Ans";
    }
    rows.forEach(({ x, y, magnitude, angle }, i) => {
      const name = "ABR"[i];
      el(table, "strong", name).style.color = color(i);
      [x, y, magnitude, angle].forEach((value, j) =>
        cell(table, name + " " + headers[j + 1], value),
      );
    });
    const footer = el(summary, "div", "", "sc-controls");
    cell(footer, "Angle between", angle, "∠AB ", unit);
    cell(footer, "Dot product", dot, "A·B ");
    cell(footer, "Cross product z", cross, "(A×B)z ");
    el(
      summary,
      "small",
      "θ from +x, counterclockwise positive. Zero vectors have no direction.",
    );
  }
  chart.onpointerdown = (e) => {
    const tip = e.target.dataset.tip;
    if (!bounds || drag || e.button !== 0 || tip === undefined) return;
    drag = { i: +tip, bounds, id: e.pointerId };
    chart.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  chart.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    const p = project(drag.bounds),
      i = drag.i;
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      chart.getScreenCTM().inverse(),
    );
    const round = (n, limit) =>
      +Math.min(limit, Math.max(-limit, n)).toPrecision(3);
    const xy = {
      x: round(p.fromX(point.x), bounds.xmax),
      y: round(p.fromY(point.y), bounds.ymax),
    };
    if (Math.hypot(xy.x, xy.y) > 1e9) return;
    assign(s.inputs[i], xy);
    editors[i]();
    render();
  };
  chart.onlostpointercapture = () => {
    drag = null;
    render();
  };
  render();
}

const placeText = (place) =>
  place === 0 ? "units" : "step " + String(Number("1e" + place));
const figureText = (n) => n + " significant figure" + (n === 1 ? "" : "s");
function sigFigures(host, ctx, s) {
  const controls = el(host, "div", "", "sc-controls");
  const op = options(
    controls,
    "Measurement operation",
    [
      ["+", "Add (+)"],
      ["-", "Subtract (−)"],
      ["*", "Multiply (×)"],
      ["/", "Divide (÷)"],
      ["sig", "Round to figures"],
      ["places", "Round to places"],
    ],
    s.op,
  );
  const ties = options(
    controls,
    "Halfway rounding",
    [
      ["even", "Ties to even"],
      ["away", "Ties away from zero"],
    ],
    s.ties,
  );
  const pair = el(host, "div", "", "sc-pair");
  const fields = ["A", "B"].map((name, i) => {
    const label = el(pair, "label");
    const text = el(label, "span", "Measurement " + name);
    const field = input(label, text.textContent, "");
    const feedback = el(label, "small");
    field.oninput = () => {
      s.values[i ? key() : 0] = field.value;
      render();
    };
    return { field, text, feedback };
  });
  const box = el(host, "div", "", "sc-box");
  const line = el(box, "div", "", "sc-controls");
  const result = el(line, "output");
  result.setAttribute("aria-live", "polite");
  let answer;
  const put = ctx.button(
    line,
    "→ Ans",
    () => save(ctx, "Rounded result", answer),
    "calc-action",
  );
  const explanation = el(box, "div");
  el(
    host,
    "small",
    "Write the decimal point to count trailing zeros. 1200 has 2 figures, 1.20e3 has 3 and 1200. has 4. For zero, decimal places carry precision.",
  );
  el(
    host,
    "small",
    "Enter measured quantities only. The calculation uses exact decimals until the final rounding. Ans stores only the number at calculator precision.",
  );
  const key = () => (s.op === "sig" ? 2 : s.op === "places" ? 3 : 1);
  function render() {
    const k = key();
    fields[1].text.textContent = [
      "",
      "Measurement B",
      "Significant figures",
      "Decimal places",
    ][k];
    fields[1].field.setAttribute("aria-label", fields[1].text.textContent);
    fields.forEach(({ field, feedback }, i) => {
      const value = s.values[i ? k : 0];
      if (field.value !== value) field.value = value;
      feedback.textContent = "";
      if (i && k > 1) {
        feedback.textContent = k === 2 ? "1 to 24 figures" : "0 to 24 places";
        return;
      }
      try {
        const { figures, place } = measurement(value);
        feedback.textContent = figureText(figures) + " · " + placeText(place);
      } catch {
        feedback.textContent = "Check measurement.";
      }
    });
    try {
      const data = significantResult(s.values[0], s.op, s.values[k], s.ties);
      answer = data.value;
      result.textContent = data.text;
      const rule =
        k > 1
          ? "Rounded to " +
            (k === 2
              ? figureText(data.figures)
              : s.values[k] + " decimal places")
          : ["+", "-"].includes(s.op)
            ? "Coarsest place wins · " + placeText(data.place)
            : "Fewest figures win · " + figureText(data.figures);
      explanation.textContent =
        rule + (data.tie ? " · " + ties.selectedOptions[0].textContent : "");
      box.classList.remove("calc-error");
      put.disabled = false;
    } catch (e) {
      answer = undefined;
      result.textContent = "—";
      explanation.textContent = e.message;
      box.classList.add("calc-error");
      put.disabled = true;
    }
  }
  op.onchange = () => {
    s.op = op.value;
    render();
  };
  ties.onchange = () => {
    s.ties = ties.value;
    render();
  };
  render();
}

function reference(host, ctx, s) {
  const query = input(host, "Find a constant", s.search);
  query.placeholder = "Find a constant by name, symbol or unit";
  query.inputMode = "text";
  const info = el(host, "small");
  const link = el(info, "a", "NIST · CODATA 2022 ↗");
  link.href = source;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  info.append(
    " · u is the standard uncertainty in the displayed unit. Ans uses calculator precision.",
  );
  const list = el(host, "div");
  function render() {
    s.search = query.value;
    const q = s.search.trim();
    const normalize = (t) =>
      t.normalize("NFKC").toLowerCase().replaceAll("−", "-");
    list.replaceChildren();
    const exact = constants.filter(([symbol]) => symbol === q);
    const matches = exact.length
      ? exact
      : constants.filter((row) =>
          normalize(row.slice(0, 4).join(" ")).includes(normalize(q)),
        );
    for (const [symbol, name, value, unit, u] of matches) {
      const row = el(list, "div", "", "sc-constant");
      el(row, "strong", symbol);
      const entry = el(row, "div");
      el(entry, "small", name);
      el(entry, "b", value + " " + unit);
      el(entry, "small", u ? "u = " + u : "Exact");
      const saveButton = ctx.button(row, "→ Ans", () =>
        save(ctx, name, Number(value)),
      );
      saveButton.setAttribute("aria-label", name + " to Ans");
    }
    if (!matches.length)
      el(list, "small", "No match. Try gravity, mass or charge.");
  }
  query.oninput = render;
  render();
}

export function mountScience(host, ctx) {
  const s = (ctx.state.scienceUI ??= {
    page: "Vectors",
    operation: "+",
    inputs: [
      { a: "3", b: "4" },
      { a: "4", b: "-2" },
    ],
    op: "*",
    ties: "even",
    values: ["3.40", "2.1", "2", "2"],
    search: "",
  });
  const root = el(host, "section", "", "sc-panel");
  const nav = el(root, "div", "", "sc-controls sc-nav");
  const body = el(root, "div", "", "sc-body");
  const pages = {
    Vectors: vectors,
    "Sig figs": sigFigures,
    Constants: reference,
  };
  ctx.button(nav, "‹ Apps", () => ctx.open("Apps"));
  const tabs = Object.keys(pages).map((name) =>
    ctx.button(nav, name, () => {
      s.page = name;
      refresh();
    }),
  );
  ctx.button(nav, "Units", () => ctx.open("Units"));
  function refresh() {
    for (const button of tabs)
      button.setAttribute(
        "aria-pressed",
        String(s.page === button.textContent),
      );
    body.replaceChildren();
    pages[s.page](body, ctx, s);
  }
  refresh();
  return { refresh, dispose: () => root.remove() };
}
