import { el, row } from "../study/dom.js";
import { project, clipSegment, width, height } from "./plot-geometry.js";
import { numberBox, pick, value, checked } from "./plot-controls.js";
import { svgNode } from "./plot-svg.js";

export function paintMarks(layer, view) {
  layer.replaceChildren();
  const p = project(view.bounds);
  for (const mark of view.plotMarks ?? []) {
    const { kind, ink } = mark;
    const x = p.x(mark.x),
      y = p.y(mark.y);
    const style = {
      stroke: ink,
      "stroke-width": 3,
      fill: "none",
      "stroke-linecap": "round",
    };
    if (kind === "Line") {
      const points = clipSegment(
        { u: x, v: y },
        { u: p.x(mark.u), v: p.y(mark.v) },
      );
      if (points) {
        const [a, b] = points;
        svgNode(layer, "line", {
          ...style,
          x1: a.u,
          y1: a.v,
          x2: b.u,
          y2: b.v,
        });
      }
    } else if (kind === "Circle") {
      const { xmin, xmax, ymin, ymax } = view.bounds;
      const rx = (width * mark.radius) / (xmax - xmin),
        ry = (height * mark.radius) / (ymax - ymin);
      if (
        Math.abs(x - width / 2) > width / 2 + rx + 2 ||
        Math.abs(y - height / 2) > height / 2 + ry + 2 ||
        Math.max(rx, ry) > 1e7
      )
        continue;
      svgNode(layer, "ellipse", { ...style, cx: x, cy: y, rx, ry });
    } else if (x >= -width && x <= width * 2 && y >= -10 && y <= height + 20) {
      if (kind === "Text")
        svgNode(
          layer,
          "text",
          {
            x,
            y,
            fill: ink,
            stroke: "var(--paper)",
            "stroke-width": 4,
            "paint-order": "stroke",
            "font-family": "system-ui, sans-serif",
            "font-weight": 600,
            "font-size": 19,
          },
          mark.text,
        );
      else
        svgNode(layer, "circle", {
          cx: x,
          cy: y,
          r: 5.5,
          fill: ink,
          stroke: "var(--paper)",
          "stroke-width": 2,
        });
    }
  }
}

export function drawing(host, { view, button, report, getLayers }) {
  const marks = (view.plotMarks ??= []);
  const tools = row(host, "plot-tools");
  const shape = pick(
    tools,
    "Shape",
    ["Line", "Point", "Circle", "Text"],
    view.plotShape,
  );
  const inks = ["Ink", "Violet", "Teal", "Orange"];
  const colors = [
    "var(--ink)",
    "var(--curve0)",
    "var(--curve1)",
    "var(--curve2)",
  ];
  const color = pick(tools, "Color", inks, view.plotInk || "Orange");
  const coords = row(host, "plot-coords");
  const middle = (lo, hi) => +(lo + (hi - lo) / 2).toPrecision(11);
  const { xmin, xmax, ymin, ymax } = view.bounds;
  const x = numberBox(coords, "x₁", middle(xmin, xmax));
  const y = numberBox(coords, "y₁", middle(ymin, ymax));
  const u = numberBox(coords, "x₂", middle(+x.value, xmax));
  const v = numberBox(coords, "y₂", middle(+y.value, ymax));
  const radius = numberBox(
    coords,
    "Radius",
    +((xmax - xmin) / 5).toPrecision(9),
  );
  const text = el(el(coords, "label", "Annotation text"), "input");
  text.type = "text";
  text.maxLength = 48;
  text.spellcheck = false;
  text.dataset.plotText = "";
  text.placeholder = "Label";
  text.setAttribute("aria-label", "Annotation text");
  const commands = row(host, "plot-draw-actions");
  const counter = el(commands, "small", "", "plot-hint");
  const hint = el(host, "small", "", "plot-hint");
  let pending = false;
  function cancel() {
    pending = false;
    getLayers().extras.replaceChildren();
  }
  function refresh() {
    cancel();
    paintMarks(getLayers().marks, view);
    undo.disabled = clear.disabled = !marks.length;
    counter.textContent = marks.length + " / 100";
  }
  function add() {
    if (marks.length >= 100)
      throw Error("Undo or clear a mark before adding more.");
    const n = (field) => {
      const number = value(field);
      if (Math.abs(number) > 1e12) throw Error("Use coordinates within ±10¹².");
      return number;
    };
    const mark = {
      kind: shape.value,
      x: n(x),
      y: n(y),
      ink: colors[color.selectedIndex],
    };
    if (mark.kind === "Line") {
      mark.u = n(u);
      mark.v = n(v);
      if (mark.u === mark.x && mark.v === mark.y)
        throw Error("Choose two different endpoints.");
    } else if (mark.kind === "Circle") {
      mark.radius = n(radius);
      if (mark.radius <= 0) throw Error("Enter a positive circle radius.");
    } else if (mark.kind === "Text") {
      mark.text = text.value
        .trim()
        .replace(/[\u0000-\u001f]/g, " ")
        .slice(0, 48);
      if (!mark.text) throw Error("Type annotation text, then place it.");
    }
    marks.push(mark);
    refresh();
  }
  const run = checked(report, add);
  button(commands, "Add mark", run, "plot-primary");
  const undo = button(commands, "Undo", () => {
    marks.pop();
    refresh();
    report();
  });
  const clear = button(commands, "Clear marks", () => {
    marks.length = 0;
    refresh();
    report();
  });
  function reset() {
    const kind = shape.value;
    view.plotShape = kind;
    view.plotInk = color.value;
    u.parentElement.hidden = v.parentElement.hidden = kind !== "Line";
    radius.parentElement.hidden = kind !== "Circle";
    text.parentElement.hidden = kind !== "Text";
    hint.textContent = {
      Line: "Click two endpoints, or enter both coordinates and add a mark.",
      Circle:
        "Click the center then a point on the circle. ZSquare gives equal axis units.",
      Point: "Click the graph to mark a point, or enter its coordinates.",
      Text: "Type a label, then click the graph to place its lower-left corner.",
    }[kind];
    report();
    cancel();
  }
  for (const field of [x, y, u, v, text, radius])
    field.oninput = () => {
      cancel();
      report();
    };
  shape.onchange = color.onchange = reset;
  reset();
  refresh();
  function place(q, r) {
    const kind = shape.value;
    if (!pending) {
      x.value = String(q);
      y.value = String(r);
      if (kind === "Line" || kind === "Circle") {
        pending = true;
        const p = project(view.bounds);
        svgNode(getLayers().extras, "circle", {
          cx: p.x(q),
          cy: p.y(r),
          r: 6,
          fill: "none",
          stroke: colors[color.selectedIndex],
          "stroke-width": 3,
        });
        report(
          kind === "Line"
            ? "Click the other endpoint."
            : "Click a point on the circle.",
        );
        return;
      }
    } else if (kind === "Circle") {
      radius.value = String(
        +Math.hypot(q - value(x), r - value(y)).toPrecision(12),
      );
    } else {
      u.value = String(q);
      v.value = String(r);
    }
    add();
  }
  return { place: checked(report, place), cancel, run };
}
