import { el } from "../study/dom.js";
import { compile } from "./math.js";
import { svgNode, exportMarkup } from "./plot-svg.js";
import {
  tools,
  counts,
  label,
  initialDrawing,
  checkedPoint,
  measure,
  resolvePoints,
  createFigure,
} from "./geometry-math.js";
import {
  drawScene,
  fitDrawing,
  coordinates,
  precision,
  world,
} from "./geometry-board.js";

const figureName = (s) => s.kind + " " + s.ids.map(label).join("");
function initial() {
  const doc = initialDrawing();
  return {
    doc,
    history: [],
    selected: 0,
    figure: 0,
    camera: fitDrawing(doc),
    snap: true,
    degrees: true,
  };
}
function options(field, items, value) {
  field.replaceChildren();
  for (const [id, title] of items) el(field, "option", title).value = id;
  field.value = String(value);
}
const guidance = {
  Move: "Drag points or enter x and y. Select a measure to store it in Ans.",
  Point: "Tap the grid or enter coordinates to place a new point.",
  Segment: "Choose both endpoints.",
  Line: "Choose two points on the line.",
  Triangle: "Choose three vertices.",
  Polygon: "Pick 3–8 vertices in order, then Finish.",
  Circle: "Choose the center, then a point on the circle.",
  Midpoint: "Choose the two endpoints.",
  Parallel: "Pick two points on the base line, then a point for the parallel.",
  Perpendicular:
    "Pick two points on the base line, then a point for the perpendicular.",
  Intersection: "Choose two points on each of two lines.",
};

export function mountGeometry(host, ctx) {
  const { state, button, open, download } = ctx;
  const ui = (state.geometryUI ??= initial());
  const root = el(host, "section", "", "calc-geometry");
  const row = (cls) => el(root, "div", "", "cg-row " + cls);
  const select = (owner, name) => {
    const field = el(owner, "select");
    field.setAttribute("aria-label", name);
    return field;
  };
  let picks = [],
    drag,
    measurements = [],
    preview;
  const bar = row("cg-bar");
  button(bar, "‹ Apps", () => open("Apps"));
  const tool = select(bar, "Construction");
  options(
    tool,
    tools.map((k) => [k, k]),
    "Move",
  );
  const undo = button(bar, "Undo", () => recover());
  button(bar, "Reset", () => replace(initialDrawing()));
  button(bar, "Save SVG", () => attempt(save));
  const hint = el(root, "div", "", "cg-hint");
  hint.setAttribute("role", "status");
  const svg = svgNode(root, "svg", {
    viewBox: "0 0 " + world.width + " " + world.height,
    role: "img",
    tabindex: 0,
    "aria-label":
      "Geometry drawing. Drag a point or select it below and edit its coordinates.",
  });
  const actions = row("cg-actions");
  for (const [name, symbol, k] of [
    ["Zoom out", "−", 0.67],
    ["Zoom in", "+", 1 / 0.67],
  ]) {
    const b = button(actions, symbol, () => {
      ui.camera = {
        ...ui.camera,
        scale: Math.min(1e6, Math.max(1e-5, ui.camera.scale * k)),
      };
      refresh();
    });
    b.setAttribute("aria-label", name);
    b.title = name;
  }
  button(actions, "Fit", () => {
    ui.camera = fitDrawing(ui.doc);
    refresh();
  });
  const snap = button(actions, "Snap", () => {
    ui.snap = !ui.snap;
    refresh();
  });
  const empty = button(actions, "New", () =>
    replace({ points: [], shapes: [] }),
  );
  empty.title = "Start with an empty drawing";
  const finish = button(actions, "Finish", () => attempt(complete), "cg-go");
  const cancel = button(actions, "Cancel", () =>
    changeTool(ui.doc.points.length ? "Move" : "Point"),
  );
  const coords = row("cg-coordinates");
  const selected = select(coords, "Point");
  function input(title) {
    const f = el(el(coords, "label", title), "input");
    f.type = "text";
    f.inputMode = "decimal";
    f.maxLength = 96;
    f.spellcheck = false;
    f.autocomplete = "off";
    f.setAttribute("aria-label", title);
    return f;
  }
  const x = input("x"),
    y = input("y");
  const apply = button(coords, "Apply", () => attempt(place), "cg-go");
  const metrics = row("cg-measures");
  const figures = select(metrics, "Figure");
  const unit = button(metrics, "°", () => {
    ui.degrees = !ui.degrees;
    refresh();
  });
  unit.title = "Switch angle measurements between degrees and radians";
  const chips = el(metrics, "div", "", "cg-chips");
  function instruction() {
    return (
      (picks.length ? "Picked " + ids().map(label).join(" · ") + ". " : "") +
      guidance[tool.value]
    );
  }
  function report(text = instruction(), error = false) {
    hint.textContent = text;
    hint.classList.toggle("cg-error", error);
  }
  function attempt(fn) {
    try {
      fn();
    } catch (err) {
      report(err.message, true);
    }
  }
  function ids() {
    let next = ui.doc.points.length;
    return picks.map((p) => (Number.isInteger(p) ? p : next++));
  }
  function numeric(field) {
    return compile(field.value, {
      ans: state.ans,
      degrees: state.degrees,
      variables: state.variables,
      variable: false,
    })();
  }
  function updateFields(points) {
    const add = +selected.value < 0 || !selected.value;
    const p = points[+selected.value];
    const frozen = !add && !!ui.doc.points[+selected.value]?.ids;
    x.value = add ? "0" : p ? String(p.x) : "";
    y.value = add ? "0" : p ? String(p.y) : "";
    x.readOnly = y.readOnly = !add && (tool.value !== "Move" || frozen);
    apply.disabled = (!add && !p) || (tool.value === "Move" && frozen);
    apply.textContent = tool.value === "Move" ? "Apply" : add ? "Add" : "Use";
  }
  function refresh() {
    const doc = preview ?? ui.doc;
    const all = drawScene(svg, doc, ui, picks);
    const mode = tool.value;
    if (!drag) {
      const choices = all.map((p, i) => [
        i,
        label(i) + (doc.points[i].ids ? " · linked" : ""),
      ]);
      if (mode !== "Move")
        choices.push([
          -1,
          "New " +
            label(
              ids().filter((i) => i >= doc.points.length).length +
                doc.points.length,
            ),
        ]);
      options(selected, choices, mode === "Move" ? ui.selected : -1);
      selected.disabled = mode === "Point";
      options(
        figures,
        doc.shapes.map((s, i) => [i, figureName(s)]),
        ui.figure,
      );
    }
    updateFields(all);
    undo.disabled = !picks.length && !ui.history.length;
    cancel.hidden = mode === "Move" || (!doc.points.length && !picks.length);
    finish.hidden = mode !== "Polygon";
    finish.disabled = picks.length < 3;
    empty.hidden = mode !== "Move";
    snap.textContent = "Snap " + precision(coordinates(ui.camera).unit / 2);
    snap.setAttribute("aria-pressed", String(ui.snap));
    metrics.hidden = !doc.shapes.length;
    const shape = doc.shapes[ui.figure];
    unit.hidden = !["Triangle", "Polygon", "Intersection"].includes(
      shape?.kind,
    );
    unit.textContent = ui.degrees ? "°" : "rad";
    unit.setAttribute(
      "aria-label",
      ui.degrees ? "Angles in degrees" : "Angles in radians",
    );
    chips.replaceChildren();
    measurements = [];
    report();
    if (shape) {
      try {
        measurements = measure(shape, all, ui.degrees);
        for (const [key, n, suffix = ""] of measurements) {
          const title = key + " " + precision(n) + suffix;
          const chip = button(chips, title, () => {
            ctx.setAnswer(n);
            report(title + " saved to Ans.");
          });
          chip.title = "Store " + String(n) + " in Ans";
        }
      } catch (e) {
        report(e.message, true);
      }
    }
    if (
      !drag &&
      mode === "Move" &&
      doc.points[ui.selected]?.ids &&
      !hint.classList.contains("cg-error")
    )
      report(
        label(ui.selected) +
          " follows " +
          doc.points[ui.selected].ids.map(label).join(", ") +
          ". Move a source point.",
      );
  }
  function changeTool(name) {
    tool.value = name === "Move" && !ui.doc.points.length ? "Point" : name;
    picks = [];
    refresh();
  }
  function remember() {
    ui.history.push({
      doc: ui.doc,
      figure: ui.figure,
      selected: ui.selected,
      camera: ui.camera,
    });
    if (ui.history.length > 32) ui.history.shift();
  }
  function replace(doc) {
    remember();
    Object.assign(ui, { doc, selected: 0, figure: 0, camera: fitDrawing(doc) });
    changeTool(doc.points.length ? "Move" : "Point");
  }
  function recover() {
    if (picks.length) {
      picks.pop();
      refresh();
      return;
    }
    const old = ui.history.pop();
    if (old) {
      Object.assign(ui, old);
      changeTool(ui.doc.points.length ? "Move" : "Point");
    }
  }
  function complete() {
    const doc = createFigure(ui.doc, tool.value, picks);
    remember();
    const firstNew = ui.doc.points.length;
    ui.doc = doc;
    ui.selected =
      tool.value === "Point"
        ? doc.points.length - 1
        : doc.shapes.at(-1).ids.at(-1);
    ui.figure = Math.max(0, doc.shapes.length - 1);
    if (
      tool.value === "Circle" ||
      resolvePoints(doc)
        .slice(firstNew)
        .some((p) => !visible(p))
    )
      ui.camera = fitDrawing(doc);
    changeTool("Move");
  }
  function visible(p) {
    if (!p) return false;
    const q = coordinates(ui.camera).project(p);
    return (
      q.x >= 12 &&
      q.x <= world.width - 12 &&
      q.y >= 12 &&
      q.y <= world.height - 12
    );
  }
  function pick(p) {
    if (tool.value === "Polygon" && picks.length >= 3 && p === picks[0])
      return complete();
    if (
      Number.isInteger(p) &&
      picks.includes(p) &&
      tool.value !== "Intersection"
    )
      throw Error("Choose a different vertex.");
    if (picks.length >= 8) throw Error("Finish this polygon first.");
    if (
      !Number.isInteger(p) &&
      ui.doc.points.length + picks.filter((q) => !Number.isInteger(q)).length >=
        20
    )
      throw Error("Use at most 20 points.");
    picks.push(p);
    if (picks.length === counts[tool.value] || picks.length === 8) {
      try {
        complete();
      } catch (error) {
        picks.pop();
        refresh();
        throw error;
      }
    } else refresh();
  }
  function moved(p) {
    if (!ui.doc.points[ui.selected] || ui.doc.points[ui.selected].ids)
      throw Error("Choose a free point.");
    const points = ui.doc.points.slice();
    points[ui.selected] = checkedPoint(p.x, p.y);
    return { ...ui.doc, points };
  }
  function moveTo(p) {
    const next = moved(p);
    remember();
    ui.doc = next;
    if (!visible(p)) ui.camera = fitDrawing(ui.doc);
    refresh();
  }
  function place() {
    if (apply.disabled) return;
    if (tool.value !== "Move" && +selected.value >= 0) pick(+selected.value);
    else {
      const p = checkedPoint(numeric(x), numeric(y));
      if (tool.value === "Move") moveTo(p);
      else pick(p);
    }
    if (!x.readOnly) {
      x.focus({ preventScroll: true });
      x.select();
    }
    svg.focus({ preventScroll: true });
  }
  tool.onchange = () => changeTool(tool.value);
  selected.onchange = () => {
    if (tool.value === "Move") {
      ui.selected = +selected.value;
      refresh();
    } else updateFields(resolvePoints(ui.doc));
  };
  figures.onchange = () => {
    ui.figure = +figures.value;
    refresh();
  };
  function cursor(event) {
    const box = svg.getBoundingClientRect();
    return {
      x: Math.min(
        world.width,
        Math.max(0, ((event.clientX - box.x) * world.width) / box.width),
      ),
      y: Math.min(
        world.height,
        Math.max(0, ((event.clientY - box.y) * world.height) / box.height),
      ),
    };
  }
  function position(e, offset = { x: 0, y: 0 }) {
    const mouse = cursor(e),
      c = coordinates(ui.camera),
      q = c.point(mouse.x + offset.x, mouse.y + offset.y);
    const unit = c.unit / 2;
    const round = (n) =>
      +(ui.snap !== !!e.shiftKey ? Math.round(n / unit) * unit : n).toPrecision(
        12,
      );
    return checkedPoint(round(q.x), round(q.y));
  }
  svg.onpointerdown = (e) =>
    attempt(() => {
      if (e.button !== 0 || drag) return;
      svg.focus({ preventScroll: true });
      const coords = coordinates(ui.camera),
        points = resolvePoints(ui.doc);
      const mouse = cursor(e);
      const target = e.target.closest("[data-point]")?.dataset.point;
      let i = target ? target.charCodeAt(0) - 65 : -1;
      if (i < 0) {
        let distance = 17;
        points.forEach((p, k) => {
          if (!p) return;
          const q = coords.project(p),
            d = Math.hypot(q.x - mouse.x, q.y - mouse.y);
          if (d < distance) {
            distance = d;
            i = k;
          }
        });
      }
      if (i >= points.length) {
        if (tool.value === "Polygon" && i === ids()[0] && picks.length >= 3)
          complete();
        return;
      }
      if (tool.value !== "Move") {
        if (tool.value === "Point" && i >= 0)
          throw Error("Choose an empty spot for a new point.");
        pick(i >= 0 ? i : position(e));
        return;
      }
      if (i < 0) return;
      ui.selected = i;
      refresh();
      if (ui.doc.points[i].ids) return;
      const q = coords.project(points[i]);
      svg.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: q.x - mouse.x, y: q.y - mouse.y };
    });
  svg.onpointermove = (e) => {
    if (drag?.id !== e.pointerId) return;
    attempt(() => {
      const p = position(e, drag),
        previous = (preview ?? ui.doc).points[ui.selected];
      if (previous.x === p.x && previous.y === p.y) return;
      preview = moved(p);
      refresh();
    });
  };
  function stop(e, commit) {
    if (drag?.id !== e.pointerId) return;
    if (commit && preview) {
      remember();
      ui.doc = preview;
    }
    preview = drag = null;
    refresh();
  }
  svg.onpointerup = (e) => stop(e, true);
  svg.onpointercancel = svg.onlostpointercapture = (e) => stop(e, false);
  function save() {
    if (picks.length || drag)
      throw Error("Finish or cancel the current construction first.");
    const lines = [],
      add = (text) => lines.push({ name: "", text, ink: "var(--ink)" });
    const shape = ui.doc.shapes[ui.figure];
    if (shape) add(figureName(shape));
    const wrap = (items) => {
      let row = "";
      for (const text of items) {
        if (row.length + text.length > 59) {
          add(row);
          row = "";
        }
        row += (row ? "    " : "") + text;
      }
      if (row) add(row);
    };
    wrap(
      measurements.map(
        ([key, n, suffix = ""]) => key + " " + precision(n) + suffix,
      ),
    );
    wrap(
      resolvePoints(ui.doc).map(
        (p, i) =>
          label(i) +
          (p
            ? " (" + precision(p.x) + ", " + precision(p.y) + ")"
            : " undefined"),
      ),
    );
    const { markup } = exportMarkup(svg, lines);
    download(
      "geometry.svg",
      new Blob([markup], { type: "image/svg+xml;charset=utf-8" }),
    );
  }
  function press(key) {
    if (drag) return true;
    const editing =
      document.activeElement === x || document.activeElement === y;
    if (key === "Clear") {
      if (editing) return false;
      changeTool(ui.doc.points.length ? "Move" : "Point");
      return true;
    }
    if (key === "Enter") {
      attempt(() => {
        if (!editing && tool.value === "Polygon" && picks.length >= 3)
          complete();
        else place();
      });
      return true;
    }
    if (!["Left", "Right", "Up", "Down"].includes(key)) return false;
    if (editing) {
      if (key === "Left" || key === "Right") return false;
      ctx.focus(document.activeElement === x ? y : x, true);
      return true;
    }
    if (tool.value !== "Move") return false;
    attempt(() => {
      const p = resolvePoints(ui.doc)[ui.selected];
      if (!p) throw Error("Move a source point first.");
      const step = coordinates(ui.camera).unit / (ui.snap ? 2 : 10);
      moveTo({
        x: p.x + step * ((key === "Right") - (key === "Left")),
        y: p.y + step * ((key === "Up") - (key === "Down")),
      });
    });
    return true;
  }
  changeTool(ui.doc.points.length ? "Move" : "Point");
  return {
    press,
    dispose: () => {
      drag = preview = null;
      root.remove();
    },
  };
}
