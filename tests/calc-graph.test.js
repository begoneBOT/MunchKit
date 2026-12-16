import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { compile } from "../src/calc/math.js";
import {
  point,
  zeros,
  derivative,
  extremum,
  integral,
} from "../src/calc/plot-numeric.js";
import {
  frame,
  legacyFrame,
  project,
  preset,
  samples,
  curvePath,
  tableRows,
  tableCSV,
} from "../src/calc/plot-geometry.js";
import { gridLines } from "../src/calc/plot-svg.js";
import { mountPlot } from "../src/calc/graph.js";

const close = (n, expected, tol = 1e-8) =>
  assert.ok(Math.abs(n - expected) <= tol, n + " ≈ " + expected);
const curves = ["x^2-4", "2x"].map((text, i) => ({
  name: "Y" + (i + 1),
  fn: compile(text),
  text,
  ink: "var(--curve" + i + ")",
}));
const circle = {
  name: "P1",
  text: "circle",
  param: (t) => ({ x: Math.cos(t), y: Math.sin(t) }),
  range: [0, Math.PI * 2, Math.PI / 4],
  ink: "#3a8",
};

test("Zeros resolve crossings, touching roots and trig endpoints while rejecting poles and non-isolated zeros", () => {
  assert.deepEqual(zeros(curves[0].fn, -10, 10), [-2, 2]);
  const cross = zeros((x) => curves[0].fn(x) - curves[1].fn(x), -8, 8);
  close(cross[0], 1 - Math.sqrt(5));
  close(cross[1], 1 + Math.sqrt(5));
  close(zeros((x) => (x - 0.6178451) ** 2, 0, 1)[0], 0.6178451);
  assert.deepEqual(zeros(Math.sin, -Math.PI, Math.PI), [-Math.PI, 0, Math.PI]);
  assert.deepEqual(zeros(Math.tan, -4, 4), [-Math.PI, 0, Math.PI]);
  assert.throws(() => zeros((x) => 1 / (x - 0.311), -2, 2), /No zero/);
  assert.throws(() => zeros((x) => (x <= 0 ? -1 : 1), -2, 2), /No zero/);
  assert.throws(() => zeros(() => 0, -2, 2), /interval/);
  assert.throws(() => zeros((x) => Math.sin(120 * x), -2, 2), /solutions/);
  assert.ok(
    Number.isNaN(
      point(() => {
        throw Error("Domain");
      }, 0),
    ),
  );
});

test("Closed-interval extrema include endpoints, derivatives reject corners and integrals are signed", () => {
  assert.deepEqual(extremum(curves[0].fn, -10, 10), { x: 0, y: -4 });
  assert.deepEqual(extremum(curves[0].fn, -3, 6, true), { x: 6, y: 32 });
  const maximum = extremum((x) => -((x - 0.39) ** 2) + 2, -4, 6, true);
  close(maximum.x, 0.39, 5e-8);
  close(maximum.y, 2);
  assert.throws(() => extremum(Math.tan, -2, 2), /asymptote/);
  close(derivative(Math.sin, 0), 1);
  close(derivative(curves[0].fn, -2), -4);
  for (const f of [Math.abs, Math.cbrt, Math.sqrt])
    assert.throws(() => derivative(f, 0), /two-sided/);
  close(integral(Math.sqrt, 0, 1), 2 / 3);
  close(integral(curves[0].fn, 2, 0), 16 / 3);
  close(integral(Math.sin, Math.PI, 0), -2);
  assert.throws(() => integral((x) => 1 / x, -1, 1), /undefined/);
  // A uniform starting grid can alias this oscillation to a constant.
  let calls = 0;
  try {
    close(
      integral(
        (x) => {
          calls++;
          return Math.cos(120 * x);
        },
        0,
        2 * Math.PI,
      ),
      0,
    );
  } catch (error) {
    assert.match(error.message, /did not converge/);
  }
  assert.ok(calls <= 24000);
});

test("Windows, zoom presets and clipped paths keep the original graph origin and bound dense ticks", () => {
  const b = legacyFrame(),
    line = curvePath({ fn: compile("3x-2") }, b);
  assert.match(line, /L360,282\.00/);
  const split = curvePath({ fn: (x) => 1 / x }, b);
  assert.equal(split.match(/M/g).length, 2);
  assert.doesNotMatch(split, /NaN|Infinity/);
  for (const scale of [1e-300, Number.MIN_VALUE, 0.001])
    assert.ok(gridLines(-10, 10, scale).length <= 40);
  assert.deepEqual(gridLines(-10, 10, 0), []);
  assert.throws(() => frame(1, 1, -2, 3), /Xmax/);
  assert.throws(() => frame(-1, 1, 2, -3), /Ymax/);
  assert.throws(() => frame(-1, 1, -2, 3, -1), /nonnegative/);
  assert.throws(() => frame(-1, 1, -2, 3, 1, 1, 0), /positive/);
  const square = project(preset("ZSquare", preset("ZStandard", b)));
  close(square.x(1) - square.x(0), square.y(0) - square.y(1));
  assert.equal(preset("ZTrig", b, [], true).xscl, 90);
  assert.equal(preset("ZTrig", b, [], false).xscl, Math.PI / 2);
  const fit = preset("ZoomFit", b, curves);
  assert.ok(fit.ymin < -4 && fit.ymax > 96);
  const stat = preset("ZoomStat", b, [], false, [
    { x: 8, y: 3 },
    { x: 12, y: 5 },
  ]);
  assert.ok(stat.xmin < 8 && stat.xmax > 12 && stat.ymin < 3 && stat.ymax > 5);
});

test("Tables follow a fixed anchor through backward pages, support parameter coordinates and guard CSV headers", () => {
  const rows = tableRows([{ fn: (x) => 1 / x }], 0.3, -0.1, 5);
  assert.deepEqual(
    rows.map((r) => r[0]),
    [0.3, 0.2, 0.1, 0, -0.1],
  );
  assert.ok(Number.isNaN(rows[3][1]));
  const csv = tableCSV(["x", "=danger"], rows);
  assert.match(csv, /^x,Value\r\n/);
  assert.match(csv, /\r\n0,\r\n/);
  assert.equal(tableRows(curves, 3, -0.5, 10, -10)[0][0], 8);
  assert.throws(() => tableRows(curves, 0, 0), /nonzero/);
  assert.throws(() => tableRows(curves, 0, 1, 101), /100/);
  assert.deepEqual(tableRows([circle], 0, 1)[0], [0, 1, 0]);
  assert.equal(samples(circle, legacyFrame()).length, 9);
  assert.equal(
    samples({ ...circle, range: [0, 100, 1e-10] }, legacyFrame()).length,
    4097,
  );
});

function fixture(t, series = curves) {
  const dom = new JSDOM('<main class="calc-chart"></main>');
  const doc = dom.window.document;
  globalThis.document = doc;
  t.after(() => {
    dom.window.close();
    delete globalThis.document;
  });
  const host = doc.querySelector("main");
  const view = { start: -4, step: 1 };
  const files = {};
  let plot;
  const open = (mode) => {
    plot?.dispose();
    plot = mountPlot(host, {
      view,
      mode,
      series,
      open,
      button(parent, title, fn, cls = "") {
        const b = doc.createElement("button");
        b.textContent = title;
        b.className = cls;
        b.onclick = fn;
        parent.append(b);
        return b;
      },
      download: (name, file) => (files[name] = file),
    });
  };
  const select = (label) => host.querySelector('[aria-label="' + label + '"]');
  const fill = (label, x) => {
    const field = select(label);
    field.value = String(x);
    field.dispatchEvent(
      new dom.window.Event(field.tagName === "SELECT" ? "change" : "input"),
    );
  };
  const click = (name) =>
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === name)
      .click();
  return {
    view,
    files,
    open,
    fill,
    click,
    select,
    press: (key) => plot.press(key),
    get: (selector) => host.querySelector(selector),
    all: (selector) => [...host.querySelectorAll(selector)],
  };
}

test("Window entry maps independent X/Y scales correctly, and trace changes function and input", (t) => {
  const { view, open, fill, click, press, select, get } = fixture(t);
  open("Window");
  fill("Xmin", 11);
  click("Apply window");
  assert.match(get(".plot-error").textContent, /greater/);
  assert.equal(view.bounds.xmin, -10);
  for (const [label, v] of Object.entries({
    Xmin: "-2π",
    Xmax: 7,
    Xscl: 0.5,
    Ymin: -3,
    Ymax: 5,
    Yscl: 0.75,
    "Trace step": 0.25,
  }))
    fill(label, v);
  select("Xmin").focus();
  assert.equal(press("Clear"), false);
  press("Down");
  assert.equal(document.activeElement, select("Ymin"));
  press("Enter");
  assert.deepEqual(view.bounds, frame(-2 * Math.PI, 7, -3, 5, 0.5, 0.75, 0.25));
  open("Zoom");
  click("ZStandard");
  click("ZPrevious");
  assert.equal(view.bounds.xmin, -2 * Math.PI);
  open("Trace");
  fill("Trace x", 2);
  press("Right");
  assert.equal(view.traceX, 2.25);
  press("Down");
  assert.equal(view.plotFunction, "Y2");
  assert.match(get(".calc-trace").textContent, /Y2 = 4.5/);
  click("Table here");
  assert.equal(get(".calc-table td").textContent, "1.0625");
});

test("Zoom numeric shortcuts, calculation shortcuts and explicit trace input stay distinct", (t) => {
  const { open, press, get, view, select, fill } = fixture(t);
  for (const [digit, presetName] of [
    ["4", "ZDecimal"],
    ["6", "ZStandard"],
    ["7", "ZTrig"],
    ["8", "ZInteger"],
  ]) {
    open("Zoom");
    const target = preset(presetName, view.bounds);
    assert.equal(press(digit), true);
    assert.deepEqual(view.bounds, target);
    assert.equal(get(".calc-plot").dataset.plotMode, "Graph");
  }
  open("Zoom");
  select("Trace x").focus();
  assert.equal(press("6"), false);
  open("Calc");
  assert.equal(press("6"), true);
  assert.equal(select("Calculation").value, "Derivative");
  assert.equal(document.activeElement, select("At x"));
  assert.equal(press("2"), false);
  fill("At x", 2);
  press("Enter");
  assert.match(get(".plot-answer").textContent, /4/);
  open("Calc");
  press("7");
  assert.equal(document.activeElement, select("Lower bound"));
  fill("Lower bound", 0);
  press("Enter");
  assert.equal(document.activeElement, select("Upper bound"));
  fill("Upper bound", 2);
  press("Enter");
  assert.match(get(".plot-answer").textContent, /-5\.333/);
  open("Calc");
  fill("Calculation", "Value");
  assert.equal(press("3"), false);
});

test("CALC draws solutions, tangents and integral shading and exports standalone SVG", async (t) => {
  const { open, click, fill, get, all, files } = fixture(t);
  open("Calc");
  click("Evaluate");
  assert.equal(all(".plot-solutions button").length, 2);
  click("x ≈ 2");
  assert.match(get(".plot-answer").textContent, /x = 2/);
  fill("Calculation", "Intersection");
  click("Evaluate");
  assert.match(get(".plot-answer").textContent, /3.236/);
  fill("Calculation", "Derivative");
  close(+get('[aria-label="At x"]').value, 1 + Math.sqrt(5));
  fill("At x", 2);
  click("Evaluate");
  assert.ok(get('line[stroke-dasharray="8 5"]'));
  fill("Calculation", "Integral");
  fill("Lower bound", 0);
  fill("Upper bound", 2);
  click("Evaluate");
  assert.match(get(".plot-answer").textContent, /-5.33333/);
  assert.ok(get("polygon"));
  click("Save SVG");
  const svg = await files["graph.svg"].text();
  assert.match(svg, /∫ Y1/);
  assert.match(svg, /x\^2-4/);
  assert.doesNotMatch(svg, /var\(|NaN|Infinity|<script/);
  fill("Upper bound", "");
  assert.equal(get("polygon"), null);
});

test("Ten functions can be paged, saved and traced from a selected table row", async (t) => {
  const series = Array.from({ length: 10 }, (_, i) => ({
    ...curves[0],
    name: "Y" + (i + 1),
  }));
  const { view, files, open, fill, click, get, all, press } = fixture(
    t,
    series,
  );
  open("Table");
  assert.equal(all("tbody td").length, 100);
  fill("Start x", 3);
  fill("Step", -0.5);
  click("Next");
  assert.equal(view.start, -2);
  click("Previous");
  assert.equal(view.start, 3);
  click("Save CSV");
  assert.match(
    await files["table.csv"].text(),
    /^x,Y1,Y2,Y3,Y4,Y5,Y6,Y7,Y8,Y9,Y10\r\n3,5,/,
  );
  press("Down");
  press("Enter");
  assert.equal(view.traceX, 2.5);
  assert.equal(all("[data-function]").length, 10);
  open("Table");
  fill("Step", 0);
  assert.equal(get("tbody"), null);
  assert.match(get(".plot-error").textContent, /nonzero/);
});
test("Drawing marks use graph coordinates, survive zoom, export safely, undo and clear", async (t) => {
  const { view, files, open, fill, click, get, all, press } = fixture(t);
  open("Draw");
  press("Enter");
  fill("Shape", "Point");
  fill("x₁", 1);
  fill("y₁", 2);
  click("Add mark");
  fill("Shape", "Circle");
  fill("Radius", -2);
  click("Add mark");
  assert.match(get(".plot-error").textContent, /positive/);
  fill("Radius", 2);
  click("Add mark");
  fill("Shape", "Text");
  fill("Annotation text", "<script> & fit");
  click("Add mark");
  assert.equal(view.plotMarks.length, 4);
  assert.equal(all("[data-plot-marks] > *").length, 4);
  const circle = () => +get("[data-plot-marks] ellipse").getAttribute("rx");
  close(circle(), 72);
  click("+");
  close(circle(), 144);
  open("Graph");
  close(circle(), 144);
  click("Save SVG");
  const svg = await files["graph.svg"].text();
  assert.match(svg, /&lt;script&gt; &amp; fit/);
  assert.doesNotMatch(svg, /<script/);
  open("Draw");
  click("Undo");
  assert.equal(get("[data-plot-marks] text"), null);
  click("Clear marks");
  assert.equal(view.plotMarks.length, 0);
  assert.equal(all("[data-plot-marks] > *").length, 0);
  assert.match(
    curvePath({ fn: (x) => 1e4 * (x - 0.01) }, legacyFrame()),
    /M[\d.]+,430.00L[\d.]+,-10.00/,
  );
});

test("Sequence graphs use discrete integer terms in trace, CALC, table and ZoomFit", (t) => {
  const seq = {
    name: "u",
    text: "n−3",
    sequence: true,
    range: [0, 20, 1],
    fn: (n) => (Number.isInteger(n) ? n - 3 : NaN),
    ink: "#666",
  };
  const { view, open, fill, click, get, press, select } = fixture(t, [seq]);
  open("Trace");
  assert.equal(select("Trace n").value, "0");
  assert.doesNotMatch(get("path").getAttribute("d"), /L/);
  press("Right");
  assert.equal(view.traceT, 1);
  fill("Trace n", 2.25);
  assert.match(get(".plot-error").textContent, /whole/);
  open("Calc");
  click("Evaluate");
  assert.match(get(".plot-answer").textContent, /n = 3/);
  fill("Calculation", "Maximum");
  click("Evaluate");
  assert.match(get(".plot-answer").textContent, /n = 20/);
  open("Table");
  fill("Start n", 20);
  fill("Step", -0.5);
  assert.match(get(".plot-error").textContent, /whole/);
  fill("Step", 1);
  press("Down");
  press("Enter");
  assert.match(get(".plot-error").textContent, /inside/);
  open("Zoom");
  click("ZoomFit");
  assert.ok(view.bounds.xmax > 20 && view.bounds.ymax > 17);
});

test("Polar graphs report θ, signed radius and rectangular coordinates", async (t) => {
  const polar = {
    ...circle,
    name: "r1",
    polar: true,
    radius: () => -1,
    param: (t) => ({ x: -Math.cos(t), y: -Math.sin(t) }),
  };
  const { view, open, files, select, click, press, get, all } = fixture(t, [
    polar,
  ]);
  open("Trace");
  assert.equal(select("Trace θ").value, "0");
  assert.match(get(".calc-trace").textContent, /r = -1/);
  press("Right");
  close(view.traceT, Math.PI / 4);
  click("Table here");
  assert.deepEqual(
    all("thead th").map((h) => h.textContent),
    ["θ", "R1", "X1", "Y1"],
  );
  assert.equal(get("tbody td").textContent, "-1");
  click("Save CSV");
  assert.match(await files["table.csv"].text(), /^theta,R1,X1,Y1/);
});
test("Large offsets keep distinct values and a tiny endpoint on a jump is not a root", () => {
  const start = 1e15;
  const rows = tableRows([], start, 1, 4);
  assert.deepEqual(rows, [[start], [start + 1], [start + 2], [start + 3]]);
  assert.match(tableCSV(["x"], rows), /1000000000000001/);
  assert.throws(() => zeros((x) => (x < 0.311 ? -1 : 1e-10), -1, 1), /No zero/);
});

test("Derivative verifies slopes across scales and rejects unresolved offsets", () => {
  assert.equal(derivative(compile("1e9+x"), 0), 1);
  for (const [expr, x] of [
    ["1e16+x", 0],
    ["x²+1e15", 3],
  ])
    assert.throws(() => derivative(compile(expr), x), /large constant offset/);
  assert.throws(() => derivative((x) => 1e-8 * Math.abs(x), 0), /two-sided/);
  close(derivative(Math.sin, Math.PI / 2), 0);
  close(derivative(Math.sqrt, 1e-6), 500);
  close(derivative(compile("sin(x)", { degrees: true }), 0), Math.PI / 180);
  const freq = 2 ** 14 * Math.PI;
  let count = 0;
  close(
    derivative((x) => {
      count++;
      return Math.sin(freq * x);
    }, 0),
    freq,
    1e-7,
  );
  assert.ok(count <= 201);
});

test("Split mode synchronizes clicks, keyboard tracing, curve changes and signed steps", async (t) => {
  const { view, files, open, fill, click, get, all, press, select } =
    fixture(t);
  const active = () =>
    [...get('tr[aria-current="true"]').cells].map((cell) => Number(cell.title));
  open("Graph");
  click("Split");
  assert.equal(get(".calc-plot").dataset.plotMode, "Split");
  assert.equal(all("tbody tr").length, 7);
  assert.deepEqual(active(), [0, -4]);
  press("Right");
  press("Right");
  assert.deepEqual(active(), [2, 0]);
  press("Down");
  assert.deepEqual(active(), [2, 4]);
  assert.equal(select("Function").value, "Y2");
  fill("Step", -0.5);
  press("Right");
  assert.deepEqual(active(), [1.5, 3]);
  const top = get("tbody tr");
  top.click();
  assert.equal(view.traceX, +top.cells[0].title);
  fill("Trace x", 1.25);
  press("Right");
  assert.deepEqual(active(), [0.75, 1.5]);
  click("Save CSV");
  const csv = await files["table.csv"].text();
  assert.match(csv, /^x,Y2\r\n/);
  assert.match(csv, /\r\n0.75,1.5\r\n/);
  click("Save SVG");
  assert.match(await files["graph.svg"].text(), /Y1 = x\^2-4/);
  fill("Step", 0);
  press("Right");
  assert.equal(view.traceX, 0.75);
  assert.match(get(".plot-error").textContent, /nonzero/);
  fill("Step", 1);
  click("Full graph");
  assert.equal(get(".calc-plot").dataset.plotMode, "Graph");
  assert.equal(select("Trace x").value, "0.75");
  assert.equal(get(".calc-table"), null);
});

test("Split sequence values stay inside the requested term range and reject fractional steps", (t) => {
  const seq = {
    name: "u",
    sequence: true,
    fn: (n) => n * n,
    text: "n²",
    range: [0, 4, 1],
    ink: "#355",
  };
  const { open, all, press, fill, get, view } = fixture(t, [seq]);
  open("Split");
  const rows = () => all("tbody th").map((h) => Number(h.title));
  assert.deepEqual(rows(), [0, 1, 2, 3, 4]);
  press("Left");
  assert.equal(view.traceT, 0);
  fill("Step", -1);
  assert.deepEqual(rows(), [4, 3, 2, 1, 0]);
  press("Left");
  assert.equal(view.traceT, 1);
  fill("Step", 0.5);
  assert.match(get(".plot-error").textContent, /whole number/);
});

test("Inequalities shade the right side of a boundary, with dashed strict lines and a separate overlap mode", async (t) => {
  const above = { ...curves[0], fn: () => -2, text: "-2", relation: ">" };
  const below = { ...curves[1], fn: () => 2, text: "2", relation: "≤" };
  const { open, click, fill, get, all, files } = fixture(t, [above, below]);
  open("Graph");
  assert.equal(all("[data-region]").length, 2);
  const path = (name) => get('[data-region="' + name + '"]').getAttribute("d");
  assert.match(path("Y1"), /^M0,0L/);
  assert.match(path("Y1"), /L0,282Z$/);
  assert.match(path("Y2"), /^M0,138L/);
  assert.match(path("Y2"), /L0,420Z$/);
  assert.ok(get('[data-function="Y1"]').hasAttribute("stroke-dasharray"));
  assert.equal(
    get('[data-function="Y2"]').hasAttribute("stroke-dasharray"),
    false,
  );
  assert.match(get(".calc-trace").textContent, /Y1 · y > -2/);
  click("Individual");
  assert.equal(path("Union").match(/M/g).length, 2);
  click("Union");
  assert.match(path("Intersection"), /^M0,138L/);
  assert.match(path("Intersection"), /L0,282Z$/);
  click("Save SVG");
  const svg = await files["graph.svg"].text();
  assert.match(svg, /Shading · Intersection/);
  assert.match(svg, /Y1 · y &gt; -2/);
  assert.doesNotMatch(svg, /var\(|NaN|Infinity/);
  open("Format");
  fill("Curves", "Points");
  fill("Shading", "Individual");
  assert.equal(all("[data-region]").length, 2);
  assert.match(get('[data-function="Y2"]').getAttribute("d"), /L/);
  open("Table");
  assert.match(get(".plot-note").textContent, /boundary values/);
  assert.equal(all("thead th")[1].textContent, "Y1 (y >)");
  click("Save CSV");
  assert.match(
    await files["table.csv"].text(),
    /^x,Y1_gt_boundary,Y2_le_boundary/,
  );
  open("Split");
  click("Save CSV");
  assert.match(await files["table.csv"].text(), /^x,Y1_gt_boundary/);
});

test("A piecewise leap, an undefined interval and a pole cannot be joined by an inequality fill", (t) => {
  const step = {
    ...curves[0],
    piecewise: true,
    relation: "<",
    fn: (x) => (x < 0.004 ? 1 : 1.05),
  };
  const pole = { ...curves[1], relation: "≥", fn: (x) => 1 / (x - 0.011) };
  const gap = { ...step, name: "Y3", fn: (x) => (Math.abs(x) < 1 ? NaN : 3) };
  const { open, get, click } = fixture(t, [step, pole, gap]);
  open("Graph");
  for (const c of [step, pole, gap]) {
    const d = get('[data-function="' + c.name + '"]').getAttribute("d");
    assert.equal(d.match(/M/g).length, 2);
    const shade = get('[data-region="' + c.name + '"]').getAttribute("d");
    assert.equal(shade.match(/M/g).length, 2);
    assert.doesNotMatch(d + shade, /NaN|Infinity/);
  }
  click("Individual");
  click("Union");
  assert.equal(
    get('[data-region="Intersection"]').getAttribute("d").match(/M/g).length,
    2,
  );
  const smooth = { ...step, fn: (x) => 1e4 * x * x };
  assert.match(curvePath(smooth, legacyFrame()), /L360,210\.00L/);
});

test("Contradictory inequalities yield no shared area", (t) => {
  const { open, get, click } = fixture(t, [
    { ...curves[0], relation: "<", fn: () => -2 },
    { ...curves[1], relation: "≥", fn: () => 2 },
  ]);
  open("Graph");
  click("Individual");
  click("Union");
  assert.equal(get('[data-region="Intersection"]').getAttribute("d"), "");
});

test("Explicit branch metadata splits otherwise identical samples with a fixed probe budget", () => {
  const b = legacyFrame(),
    curve = {
      ...curves[0],
      piecewise: true,
      fn: () => 2,
      branch: (x) => (Math.abs(x) < 0.2 ? -1 : x < 1 ? 0 : 1),
    };
  const list = samples(curve, b);
  assert.ok(Number.isNaN(list[360].y));
  assert.equal(curvePath(curve, b, "Line", list).match(/M/g).length, 3);
  let calls = 0;
  samples(
    {
      ...curve,
      branch: () => 0,
      fn: (x) => {
        calls++;
        return Math.sin(8000 * x);
      },
    },
    b,
  );
  assert.ok(calls <= 721 + 720 + 320);
});

test("Format control chooses the traced equation and persists individual ink and stroke overrides", async (t) => {
  const plotted = curves.map((s, i) => ({ ...s, entry: {}, color: i }));
  const { open, click, select, get, files, fill, view, press } = fixture(
    t,
    plotted,
  );
  open("Format");
  assert.equal(select("Color").options.length, 15);
  assert.equal(select("Curves").options.length, 8);
  fill("Curve", "Y2");
  fill("Style", "Dash-dot");
  fill("Color", "Mint");
  assert.equal(view.plotFunction, "Y2");
  assert.deepEqual(plotted[1].entry, { color: 12, style: "Dash-dot" });
  assert.deepEqual(plotted[0].entry, {});
  const path = () => get('[data-function="Y2"]');
  assert.equal(path().getAttribute("stroke"), "var(--curve12)");
  assert.equal(path().getAttribute("stroke-dasharray"), "14 7 0.2 7");
  assert.equal(
    get('.calc-trace button[aria-pressed="true"]').style.color,
    "var(--curve12)",
  );
  assert.ok(get('circle[r="7"][fill="var(--curve12)"]'));
  press("Up");
  assert.equal(select("Curve").value, "Y1");
  fill("Curves", "Large points");
  const dots = get('[data-function="Y1"]').getAttribute("d");
  assert.ok(dots.includes("h0.01") && !dots.includes("L"));
  assert.equal(path().getAttribute("data-style"), "Dash-dot");
  press("Down");
  assert.equal(select("Style").value, "Dash-dot");
  fill("Grid color", "Slate");
  fill("Axes color", "Indigo");
  assert.equal(view.plotFormat.gridColor, 14);
  assert.equal(view.plotFormat.axesColor, 10);
  assert.equal(
    get("[data-grid] line").getAttribute("stroke"),
    "var(--curve14)",
  );
  assert.equal(
    get("[data-axes] line").getAttribute("stroke"),
    "var(--curve10)",
  );
  fill("Grid", "Dots");
  assert.equal(
    get("[data-grid] circle").getAttribute("fill"),
    "var(--curve14)",
  );
  open("Graph");
  click("Save SVG");
  const svg = await files["graph.svg"].text();
  assert.equal(svg.match(/stroke-dasharray="14 7 0.2 7"/g).length, 2);
  assert.match(svg, /data-style="Large points"/);
  assert.doesNotMatch(svg, /var\(|NaN|Infinity/);
  open("Format");
  fill("Style", "Default");
  fill("Grid color", "Auto");
  fill("Axes color", "Auto");
  assert.equal(plotted[1].entry.style, undefined);
  assert.equal(path().getAttribute("data-style"), "Large points");
  assert.equal(view.plotFormat.gridColor, undefined);
  assert.equal(view.plotFormat.axesColor, undefined);
});

test("Inequalities keep their boundary type even if the saved style is incompatible", (t) => {
  const above = { ...curves[0], relation: ">", style: "Points", entry: {} };
  const below = { ...curves[1], relation: "≤", style: "Dashed", entry: {} };
  const { open, fill, get, select } = fixture(t, [above, below]);
  open("Format");
  fill("Curves", "Dotted");
  assert.deepEqual(
    [...select("Style").options].map((o) => o.value),
    ["Default", "Thin", "Line", "Thick"],
  );
  fill("Color", "Magenta");
  fill("Style", "Thick");
  const path = get('[data-function="Y1"]');
  assert.equal(path.getAttribute("stroke-dasharray"), "10 7");
  assert.equal(path.getAttribute("stroke-width"), "6");
  assert.match(path.getAttribute("d"), /L/);
  assert.equal(
    get('[data-region="Y1"]').getAttribute("fill"),
    "var(--curve13)",
  );
  assert.equal(
    get('[data-function="Y2"]').hasAttribute("stroke-dasharray"),
    false,
  );
});

test("Point styles separate function samples without skipping sequence terms", () => {
  const b = frame(-10, 10, -5, 5);
  const flat = { fn: () => 1 };
  const count = (curve, style) => curvePath(curve, b, style).match(/M/g).length;
  assert.ok(count(flat, "Points") > count(flat, "Large points"));
  assert.ok(count(flat, "Points") < 100);
  assert.equal(count({ ...flat, sequence: true }, "Large points"), 21);
});
test("Fraction zoom applies each trace step without changing a saved window", (t) => {
  const { open, click, fill, view, press } = fixture(t);
  open("Zoom");
  const original = { ...view.bounds };
  click("ZoomSto");
  assert.deepEqual(view.savedWindow, original);
  for (const n of [2, 3, 4, 5, 8, 10]) {
    fill("Fraction zoom", "ZFrac1/" + n);
    click("Apply fraction");
    assert.deepEqual(
      view.bounds,
      frame(-66 / n, 66 / n, -41 / n, 41 / n, 1, 1, 1 / n),
    );
    press("Right");
    close(view.traceX, 1 / n);
    press("Right");
    close(view.traceX, 2 / n);
  }
  assert.deepEqual(view.savedWindow, original);
  open("Graph");
  open("Zoom");
  click("ZoomRcl");
  assert.deepEqual(view.bounds, original);
  click("ZPrevious");
  close(view.bounds.traceStep, 0.1);
});
