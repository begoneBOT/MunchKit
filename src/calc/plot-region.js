import { boundary, height, project, relation } from "./plot-geometry.js";

export const shadingModes = ["Individual", "Union", "Intersection"];

// Convert each continuous strip to a closed SVG subpath. Split at the
// viewport edges and at crossings, so a steep line reaches the right point
// on the edge instead of being flattened to the nearest sampled column.
export function bandPath(columns) {
  const y = (v) => Math.max(0, Math.min(height, v));
  const fmt = (n) => +n.toFixed(3);
  let previous,
    upper = [],
    lower = [],
    d = "";
  function end() {
    if (upper.length > 1)
      d += "M" + upper.join("L") + "L" + lower.reverse().join("L") + "Z";
    upper = [];
    lower = [];
  }
  function add({ u, top, bottom }) {
    upper.push(fmt(u) + "," + fmt(y(top)));
    lower.push(fmt(u) + "," + fmt(y(bottom)));
  }
  for (const current of columns) {
    const a = previous,
      b = current;
    previous = current;
    if (!a || !b || b.breakBefore) {
      end();
      continue;
    }
    const cuts = [0, 1];
    const cut = (p, q) => {
      if ((p < 0 && q > 0) || (p > 0 && q < 0)) cuts.push(p / (p - q));
    };
    for (const k of ["top", "bottom"]) {
      cut(a[k], b[k]);
      cut(a[k] - height, b[k] - height);
    }
    cut(a.top - a.bottom, b.top - b.bottom);
    if (cuts.length > 2) cuts.sort((u, v) => u - v);
    const at = (f) => ({
      u: a.u + (b.u - a.u) * f,
      top: a.top + (b.top - a.top) * f,
      bottom: a.bottom + (b.bottom - a.bottom) * f,
    });
    for (let j = 1; j < cuts.length; j++) {
      const l = cuts[j - 1],
        r = cuts[j];
      if (l === r) continue;
      const m = at((l + r) / 2);
      if (y(m.top) >= y(m.bottom)) {
        end();
        continue;
      }
      if (!upper.length) add(at(l));
      add(at(r));
    }
  }
  end();
  return d;
}

export function regionPaths(series, lists, bounds, choice) {
  const items = series.flatMap((s, i) =>
    boundary(s) ? [{ s, list: lists[i] }] : [],
  );
  if (!items.length) return [];
  const p = project(bounds);
  function path(group) {
    const columns = group[0].list.map((sample, i) => {
      let top = -1e15,
        bottom = 1e15,
        breakBefore = false;
      for (const { s, list } of group) {
        const point = list[i];
        if (!Number.isFinite(point.y)) return null;
        breakBefore ||= !!point.breakBefore;
        const v = Math.max(-1e15, Math.min(1e15, p.y(point.y)));
        // Larger mathematical y means smaller screen y.
        if (["<", "≤"].includes(relation(s))) top = Math.max(top, v);
        else bottom = Math.min(bottom, v);
      }
      return { u: p.x(sample.x), top, bottom, breakBefore };
    });
    return bandPath(columns);
  }
  if (items.length > 1 && ["Union", "Intersection"].includes(choice)) {
    // Subpaths share one winding direction so union fills overlap only once.
    const d =
      choice === "Intersection"
        ? path(items)
        : items.map((item) => path([item])).join("");
    return [{ name: choice, d, ink: "var(--orange)", alpha: 0.25 }];
  }
  return items.map((item) => ({
    name: item.s.name,
    d: path([item]),
    ink: item.s.ink,
    alpha: 0.18,
  }));
}
