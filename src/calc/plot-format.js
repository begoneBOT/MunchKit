import { el } from "../study/dom.js";
import { pick } from "./plot-controls.js";
import { boundary } from "./plot-geometry.js";
import { shadingModes } from "./plot-region.js";
import {
  curveColors,
  curveInk,
  curveStyles,
  lineWeights,
  pointStyles,
} from "./graph-style.js";

function colorPicker(parent, label, auto, index) {
  const field = pick(
    parent,
    label,
    auto ? ["Auto", ...curveColors] : curveColors,
    curveColors[index] ?? "Auto",
  );
  for (const opt of field.options) {
    const i = curveColors.indexOf(opt.value);
    if (i >= 0) opt.style.color = curveInk(i);
  }
  tint(field);
  return field;
}
function tint(field) {
  const i = curveColors.indexOf(field.value);
  field.style.color = i < 0 ? "var(--ink)" : curveInk(i);
  return i;
}

export function formatting(panel, { format, series, current, choose, render }) {
  const group = () => el(panel, "div", "", "plot-format");
  const inequalities = series.filter(boundary).length;
  let sync;
  if (series.length) {
    const row = group();
    const selected = pick(
      row,
      "Curve",
      series.map((s) => s.name),
      current().name,
    );
    const color = colorPicker(row, "Color", false, current().color);
    const style = pick(row, "Style", []);
    sync = () => {
      const s = current(),
        allowed = boundary(s)
          ? lineWeights
          : s.sequence
            ? pointStyles
            : curveStyles;
      selected.value = s.name;
      color.value = curveColors[s.color] ?? curveColors[series.indexOf(s)];
      selected.style.color = s.ink;
      tint(color);
      style.replaceChildren();
      for (const name of ["Default", ...allowed])
        el(style, "option", name).value = name;
      style.value = allowed.includes(s.style) ? s.style : "Default";
    };
    sync();
    selected.onchange = () => choose(selected.selectedIndex);
    color.onchange = () => {
      const s = current();
      s.color = tint(color);
      if (s.entry) s.entry.color = s.color;
      s.ink = curveInk(s.color);
      selected.style.color = s.ink;
      render();
    };
    style.onchange = () => {
      const s = current();
      for (const target of [s, s.entry]) {
        if (!target) continue;
        if (style.value === "Default") delete target.style;
        else target.style = style.value;
      }
      render();
    };
  }
  const form = group();
  const style = pick(form, "Curves", curveStyles, format.style);
  const grid = pick(form, "Grid", ["Lines", "Dots", "Off"], format.grid);
  const gridColor = colorPicker(form, "Grid color", true, format.gridColor);
  const numbers = pick(
    form,
    "Numbers",
    ["On", "Off"],
    format.numbers ? "On" : "Off",
  );
  const axes = pick(form, "Axes", ["On", "Off"], format.axes ? "On" : "Off");
  const axesColor = colorPicker(form, "Axes color", true, format.axesColor);
  for (const control of [style, grid, gridColor, numbers, axes, axesColor])
    control.onchange = () => {
      Object.assign(format, {
        grid: grid.value,
        style: style.value,
        axes: axes.value === "On",
        numbers: numbers.value === "On",
      });
      for (const [name, field] of [
        ["gridColor", gridColor],
        ["axesColor", axesColor],
      ]) {
        const index = tint(field);
        if (index < 0) delete format[name];
        else format[name] = index;
      }
      render();
    };
  if (inequalities > 1) {
    const shading = pick(
      form,
      "Shading",
      shadingModes,
      format.shading || "Individual",
    );
    shading.parentElement.className = "plot-shading";
    shading.onchange = () => {
      format.shading = shading.value;
      render();
    };
  }
  const hint = inequalities
    ? "Strict boundaries use dashes. Inclusive boundaries are solid." +
      (inequalities > 1
        ? " Union means any inequality, intersection means all."
        : "")
    : series[0]?.sequence
      ? "Sequences always use points."
      : "Choose Default under Style to follow the Curves setting.";
  el(panel, "small", hint, "plot-hint");
  return sync;
}
