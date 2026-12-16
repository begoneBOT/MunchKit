import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { exploreCurve, mountConics } from "../src/calc/conics.js";
import { newSession } from "../src/calc/session.js";
import { buildSeries, installPlots } from "../src/calc/equations.js";
import { frame, curvePath, width, height } from "../src/calc/plot-geometry.js";

const near = (a, b) =>
  assert.ok(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), a + " ≠ " + b);
function series(model, degrees = false) {
  const state = newSession();
  state.degrees = degrees;
  if (model.pairs)
    installPlots(state, "Param", model.pairs, model.range, model.bounds);
  else installPlots(state, "Func", model.expressions, null, model.bounds);
  const curves = buildSeries(state);
  for (const curve of curves) {
    const path = curvePath(curve, frame(...model.bounds));
    assert.match(path, /^M/);
    assert.doesNotMatch(path, /NaN|undefined|Infinity/);
  }
  return curves;
}
test("Circles and ellipses close in both angle modes, with undistorted axes and correct foci", () => {
  for (const degrees of [true, false])
    for (const shape of ["ellipse", "circle"]) {
      const v = { h: -1.125, k: 2.5, a: 3, b: 5, r: 3 };
      const m = exploreCurve(shape, v, degrees);
      const [x0, x1, y0, y1] = m.bounds;
      near((x1 - x0) / width, (y1 - y0) / height);
      const [curve] = series(m, degrees);
      const end = degrees ? 360 : 2 * Math.PI;
      near(m.range[1], end);
      for (let i = 0; i <= 40; i++) {
        const { x, y } = curve.param((end * i) / 40);
        near(
          ((x - v.h) / 3) ** 2 +
            ((y - v.k) / (shape === "ellipse" ? 5 : 3)) ** 2,
          1,
        );
      }
      const first = curve.param(0),
        last = curve.param(end);
      near(first.x, last.x);
      near(first.y, last.y);
      if (shape === "ellipse")
        assert.deepEqual(m.points.slice(1), [
          [v.h, v.k - 4],
          [v.h, v.k + 4],
        ]);
    }
  assert.deepEqual(exploreCurve("ellipse", { a: 2, b: 2 }).points, [[0, 0]]);
});
test("Both hyperbola branches satisfy their equations and both asymptotes cross at the center", () => {
  for (const kind of ["upright", "lateral"]) {
    const v = { a: 3, b: 4, h: 1.5, k: -2.5 };
    const m = exploreCurve(kind, v);
    const curves = series(m);
    assert.equal(curves.length, 2);
    for (const curve of curves)
      for (const t of [-1.5, -0.4, 0, 0.3, 0.7, 1.5]) {
        const { x, y } = curve.param(t);
        near(
          ((x - v.h) / 3) ** 2 - ((y - v.k) / 4) ** 2,
          kind === "upright" ? -1 : 1,
        );
      }
    for (const [[x, y], [u, w]] of m.guides) {
      const slope = (w - y) / (u - x);
      near(Math.abs(slope), 4 / 3);
      near(y + slope * (v.h - x), v.k);
    }
    for (const [x, y] of m.points.slice(1))
      near(Math.hypot(x - v.h, y - v.k), 5);
  }
});
test("Parabola points are equidistant from focus and directrix for all four openings", () => {
  for (const kind of ["vertical", "horizontal"])
    for (const p of [-1.25, 1.25]) {
      const h = Math.SQRT2,
        k = -Math.PI;
      const m = exploreCurve(kind, { p, h, k });
      const [curve] = series(m);
      const [xf, yf] = m.points[1];
      for (const t of [-2, 0, 1, 3]) {
        const { x, y } = curve.param
          ? curve.param(t)
          : { x: t, y: curve.fn(t) };
        near(
          Math.hypot(x - xf, y - yf),
          kind === "horizontal" ? Math.abs(x - h + p) : Math.abs(y - k + p),
        );
      }
    }
});
test("Transformed function families retain signed factors and full-precision translations", () => {
  const rules = {
    linear: (x) => x,
    quadratic: (x) => x * x,
    absolute: Math.abs,
    cubic: (x) => x ** 3,
    square: Math.sqrt,
    cube: Math.cbrt,
    exponential: (x) => 2 ** x,
    logarithm: Math.log2,
    reciprocal: (x) => 1 / x,
    sine: Math.sin,
    cosine: Math.cos,
  };
  for (const [kind, f] of Object.entries(rules)) {
    const v = { a: -2.25, b: -0.75, h: Math.PI / 7, k: -1.125 };
    const model = exploreCurve(kind, v);
    assert.ok(model.expressions[0].includes(String(v.h)));
    const [curve] = series(model);
    for (const x of [-2, -1, 0, 1, 2]) {
      const expected = v.a * f(v.b * (x - v.h)) + v.k;
      if (Number.isFinite(expected)) near(curve.fn(x), expected);
      else assert.ok(Number.isNaN(curve.fn(x)));
    }
  }
  const wave = exploreCurve("sine", { a: -3, b: 2, k: 1, h: 45 }, true);
  assert.equal(Object.fromEntries(wave.features).Period, "180°");
  const [curve] = series(wave, true);
  near(curve.fn(90), -2);
  near(curve.fn(270), -2);
});
test("Invalid or degenerate settings cannot produce a partial curve", () => {
  for (const [name, props] of [
    ["circle", { r: -1 }],
    ["ellipse", { a: 0 }],
    ["horizontal", { p: 0 }],
    ["sine", { h: Infinity }],
    ["linear", { b: 0.01 }],
    ["lateral", { k: 11 }],
    ["no-such-curve", {}],
  ])
    assert.throws(() => exploreCurve(name, props));
});
test("Local editor updates live, retains separate settings, exports SVG and sends both graph modes", async (t) => {
  const dom = new JSDOM("<main></main>"),
    previous = globalThis.document;
  const doc = (globalThis.document = dom.window.document);
  t.after(() => {
    dom.window.close();
    if (previous) globalThis.document = previous;
    else delete globalThis.document;
  });
  const host = doc.querySelector("main"),
    q = (s) => host.querySelector(s);
  const state = newSession();
  let graph, saved, ui, page;
  const click = (label) =>
    [...host.querySelectorAll("button")]
      .find((el) => el.textContent === label)
      .click();
  const mount = (mode) => {
    ui?.dispose();
    ui = mountConics(host, {
      state,
      mode,
      button(parent, label, fn) {
        const b = doc.createElement("button");
        b.textContent = label;
        b.onclick = fn;
        parent.append(b);
        return b;
      },
      open(name) {
        page = name;
      },
      plotFunctions(...args) {
        graph = args;
      },
      plotParametric(...args) {
        graph = args;
      },
      download(name, blob) {
        saved = { name, blob };
      },
    });
  };
  mount("Conics");
  const select = q("select"),
    edit = q("input[type=text]");
  edit.value = "0";
  edit.oninput();
  assert.ok(q(".cn-invalid"));
  assert.ok(!q("[data-function]"));
  assert.ok(q("button[disabled]"));
  edit.value = "√(2)";
  edit.oninput();
  click("Open graph");
  assert.ok(graph[0][0][0].includes(String(Math.SQRT2)));
  select.value = "lateral";
  select.onchange();
  assert.equal(host.querySelectorAll("[data-function]").length, 2);
  click("Save SVG");
  assert.equal(saved.name, "graph.svg");
  const svg = await saved.blob.text();
  assert.match(svg, /Hyperbola/);
  assert.doesNotMatch(svg, /NaN|undefined|Infinity|<script/);
  mount("Transform");
  assert.ok(q('[data-function="Parent"]'));
  const slider = q("input[type=range]");
  slider.value = "-1.5";
  slider.oninput();
  click("Open graph");
  assert.equal(graph[0][0], "-1.5*(x-1)²-1");
  mount("Conics");
  assert.equal(q("select").value, "lateral");
  q("select").value = "ellipse";
  q("select").onchange();
  assert.equal(q("input[type=text]").value, "√(2)");
  click("Reset");
  assert.equal(q("input[type=text]").value, "4");
  click("‹ Apps");
  assert.equal(page, "Apps");
  ui.dispose();
  assert.equal(host.childElementCount, 0);
});
