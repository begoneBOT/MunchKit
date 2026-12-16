import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  initialDrawing,
  checkedPoint,
  measure,
  createFigure,
  polygon,
  resolvePoints,
  linePoints,
} from "../src/calc/geometry-math.js";
import { coordinates, fitDrawing, world } from "../src/calc/geometry-board.js";
import { mountGeometry } from "../src/calc/geometry.js";

const empty = { points: [], shapes: [] };
const pt = (x, y) => ({ x, y });
const close = (n, expected) =>
  assert.ok(Math.abs(n - expected) < 1e-9, String(n));
const metrics = (doc, degrees = true) =>
  Object.fromEntries(measure(doc.shapes.at(-1), resolvePoints(doc), degrees));

test("Triangle measures in degrees and radians, with stable area after translation", () => {
  const doc = initialDrawing(),
    out = metrics(doc);
  assert.deepEqual(
    [out.Area, out.Perimeter, out.AB, out.BC, out.CA, out["∠A"]],
    [6, 12, 4, 5, 3, 90],
  );
  close(metrics(doc, false)["∠A"], Math.PI / 2);
  const large = doc.points.map((p) => pt(p.x + 999990, p.y + 999990));
  assert.equal(polygon(large).area, 6);
  assert.equal(polygon(large.reverse()).area, 6);
});

test("Concave polygons account for reflex angles and reject crossings and degeneracy", () => {
  const points = [pt(0, 0), pt(4, 0), pt(4, 4), pt(2, 2), pt(0, 4)];
  for (const order of [points, [...points].reverse()]) {
    const { area, angles } = polygon(order);
    assert.equal(area, 12);
    close(Math.max(...angles), 1.5 * Math.PI);
    close(
      angles.reduce((a, b) => a + b),
      3 * Math.PI,
    );
  }
  assert.throws(
    () =>
      createFigure(empty, "Polygon", [pt(0, 0), pt(2, 2), pt(0, 2), pt(2, 0)]),
    /cross/,
  );
  assert.throws(
    () => createFigure(empty, "Triangle", [pt(0, 0), pt(1, 0), pt(2, 0)]),
    /area/,
  );
  assert.throws(
    () => createFigure(initialDrawing(), "Line", [0, 0]),
    /different/,
  );
});

test("Nested midpoint and intersection links disappear for parallel lines and recover", () => {
  const crossed = createFigure(empty, "Intersection", [
    pt(-1, 0),
    pt(1, 0),
    pt(0, -1),
    pt(0, 1),
  ]);
  assert.deepEqual(resolvePoints(crossed)[4], pt(0, 0));
  assert.equal(metrics(crossed)["Smaller angle"], 90);
  const doc = createFigure(crossed, "Midpoint", [0, 4]);
  assert.deepEqual(resolvePoints(doc)[5], pt(-0.5, 0));
  doc.points[3] = pt(1, -1);
  assert.deepEqual(resolvePoints(doc).slice(4), [null, null]);
  assert.throws(() => metrics(doc), /undefined/);
  doc.points[3] = pt(1, 1);
  assert.deepEqual(resolvePoints(doc).slice(4), [pt(0.5, 0), pt(-0.25, 0)]);
});

test("Constrained lines follow a moving base and vertical slopes do not produce Infinity", () => {
  const doc = initialDrawing();
  assert.equal(metrics(createFigure(doc, "Parallel", [0, 1, 2])).Slope, 0);
  assert.equal(
    metrics(createFigure(doc, "Perpendicular", [0, 1, 2]))["Vertical x"],
    -2,
  );
  assert.deepEqual(linePoints("Parallel", doc.points), [pt(-2, 2), pt(2, 2)]);
  doc.points[1] = pt(1, 2);
  assert.equal(
    metrics(createFigure(doc, "Perpendicular", [0, 1, 2])).Slope,
    -1,
  );
  assert.equal(metrics(createFigure(doc, "Segment", [0, 2])).AC, 3);
});
test("Fit includes the circumference and coordinate conversions preserve scale", () => {
  const doc = createFigure(initialDrawing(), "Circle", [0, 1]),
    out = metrics(doc);
  close(out.Area, 16 * Math.PI);
  close(out.Circumference, 8 * Math.PI);
  const plane = coordinates(fitDrawing(doc));
  const center = plane.project(doc.points[0]);
  assert.deepEqual(center, pt(world.width / 2, world.height / 2));
  for (const endpoint of [pt(-6, -1), pt(2, -1), pt(-2, 3), pt(-2, -5)]) {
    const { x, y } = plane.project(endpoint);
    assert.ok(x > 0 && x < world.width && y > 0 && y < world.height);
    const p = plane.point(x, y);
    close(p.x, endpoint.x);
    close(p.y, endpoint.y);
  }
});
test("Coordinate and document limits are enforced before committing", () => {
  for (const x of [Infinity, NaN, -1000001])
    assert.throws(() => checkedPoint(x, 0), /finite/);
  let doc = initialDrawing();
  for (let i = 3; i < 20; i++) doc = createFigure(doc, "Point", [pt(i, 1)]);
  assert.throws(() => createFigure(doc, "Midpoint", [0, 1]), /20 points/);
  for (let i = 1; i < 16; i++) doc = createFigure(doc, "Circle", [0, 1]);
  assert.throws(() => createFigure(doc, "Circle", [0, 1]), /16 figures/);
  assert.equal(doc.shapes.length, 16);
  assert.equal(empty.points.length, 0);
});

test("Geometry workspace updates Ans, supports keypad, drafts, Undo, Reset and standalone SVG export", async (t) => {
  const dom = new JSDOM("<main></main>");
  const doc = (globalThis.document = dom.window.document);
  t.after(() => {
    dom.window.close();
    delete globalThis.document;
  });
  const host = doc.querySelector("main"),
    state = { ans: 0 },
    files = {};
  const app = mountGeometry(host, {
    state,
    setAnswer: (n) => (state.ans = n),
    focus: (field) => field.focus(),
    download: (name, file) => (files[name] = file),
    button(parent, name, fn, cls = "") {
      const b = doc.createElement("button");
      b.textContent = name;
      b.onclick = fn;
      b.className = cls;
      parent.append(b);
      return b;
    },
  });
  const field = (name) => host.querySelector('[aria-label="' + name + '"]');
  const click = (name) =>
    [...host.querySelectorAll("button")]
      .find((b) => b.textContent === name)
      .click();
  const choose = (name, id) => {
    const f = field(name);
    f.value = String(id);
    f.onchange();
  };
  const ui = state.geometryUI;
  click("Area 6");
  assert.equal(state.ans, 6);
  const x = field("x"),
    y = field("y");
  x.focus();
  x.value = "1-4";
  app.press("Down");
  assert.equal(doc.activeElement, y);
  app.press("Enter");
  assert.equal(metrics(ui.doc).Area, 7.5);
  app.press("Right");
  assert.equal(x.value, "-2.5");
  x.value = "1/0";
  click("Apply");
  assert.equal(ui.doc.points[0].x, -2.5);
  click("Reset");
  assert.equal(metrics(ui.doc).Area, 6);
  choose("Construction", "Midpoint");
  choose("Point", 0);
  click("Use");
  choose("Point", 1);
  click("Use");
  assert.equal(x.readOnly, true);
  assert.equal(x.value, "0");
  click("Save SVG");
  const svg = await files["geometry.svg"].text();
  assert.match(svg, /Midpoint ABD/);
  assert.match(svg, /D \(0, -1\)/);
  assert.doesNotMatch(svg, /var\(|NaN/);
  click("New");
  choose("Construction", "Polygon");
  x.value = "3";
  y.value = "2";
  click("Add");
  assert.equal(ui.doc.points.length, 0);
  click("Undo");
  assert.equal(ui.doc.points.length, 0);
  click("Undo");
  assert.equal(ui.doc.points.length, 4);
  app.dispose();
  assert.equal(host.children.length, 0);
});
