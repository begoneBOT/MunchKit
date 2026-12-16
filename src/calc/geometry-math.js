// The point list is append-only during construction. Derived points refer to
// earlier vertices so evaluating in order is sufficient even for nested figures.
export const tools = [
  "Move",
  "Point",
  "Segment",
  "Line",
  "Triangle",
  "Polygon",
  "Circle",
  "Midpoint",
  "Parallel",
  "Perpendicular",
  "Intersection",
];
export const counts = {
  Point: 1,
  Segment: 2,
  Line: 2,
  Triangle: 3,
  Circle: 2,
  Midpoint: 2,
  Parallel: 3,
  Perpendicular: 3,
  Intersection: 4,
};
export const label = (i) => String.fromCharCode(65 + i);
export const initialDrawing = () => ({
  points: [
    { x: -2, y: -1 },
    { x: 2, y: -1 },
    { x: -2, y: 2 },
  ],
  shapes: [{ kind: "Triangle", ids: [0, 1, 2] }],
});
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const length = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const cross = (a, b) => a.x * b.y - a.y * b.x;
const dot = (a, b) => a.x * b.x + a.y * b.y;
const normal = (v) => ({ x: -v.y, y: v.x });
export function checkedPoint(x, y) {
  if (![x, y].every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6))
    throw Error("Enter finite coordinates within ±1,000,000.");
  return { x, y };
}

export function intersect(a, b, c, d) {
  const u = sub(b, a),
    v = sub(d, c),
    den = cross(u, v);
  if (Math.abs(den) <= 1e-12 * length(a, b) * length(c, d)) return null;
  const t = cross(sub(c, a), v) / den;
  const p = { x: a.x + t * u.x, y: a.y + t * u.y };
  return Math.max(Math.abs(p.x), Math.abs(p.y)) <= 1e6 ? p : null;
}
export function resolvePoints(doc) {
  const result = [];
  for (const p of doc.points) {
    if (!p.ids) {
      result.push(p);
      continue;
    }
    const args = p.ids.map((i) => result[i]);
    const [a, b] = args;
    result.push(
      args.some((q) => !q)
        ? null
        : p.kind === "Midpoint"
          ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
          : intersect(...args),
    );
  }
  return result;
}
export function linePoints(kind, points) {
  const [a, b, c] = points;
  if (!c || !["Parallel", "Perpendicular"].includes(kind)) return [a, b];
  const v = kind === "Parallel" ? sub(b, a) : normal(sub(b, a));
  return [c, { x: c.x + v.x, y: c.y + v.y }];
}

function crossing(a, b, c, d) {
  const side = (p, q, r) => cross(sub(q, p), sub(r, p));
  const within = (p, q, r) => dot(sub(p, r), sub(q, r)) <= 0;
  const u = side(a, b, c),
    v = side(a, b, d),
    w = side(c, d, a),
    z = side(c, d, b);
  return (
    (u * v < 0 && w * z < 0) ||
    (!u && within(a, b, c)) ||
    (!v && within(a, b, d)) ||
    (!w && within(c, d, a)) ||
    (!z && within(c, d, b))
  );
}
export function polygon(points) {
  const n = points.length;
  let twice = 0;
  const sides = [];
  for (let i = 0; i < n; i++) {
    const a = points[i],
      b = points[(i + 1) % n];
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (crossing(a, b, points[j], points[(j + 1) % n]))
        throw Error("Polygon edges cross. Move a vertex.");
    }
    sides.push(length(a, b));
    twice += cross(sub(a, points[0]), sub(b, points[0]));
  }
  if (!twice || Math.min(...sides) < 1e-10)
    throw Error("Use distinct vertices enclosing an area.");
  const angles = points.map((p, i) => {
    const u = sub(points[(i + n - 1) % n], p),
      v = sub(points[(i + 1) % n], p);
    const angle = Math.atan2(-Math.sign(twice) * cross(u, v), dot(u, v));
    return angle < 0 ? angle + 2 * Math.PI : angle;
  });
  return {
    sides,
    angles,
    area: Math.abs(twice) / 2,
    perimeter: sides.reduce((sum, s) => sum + s, 0),
  };
}

export function measure(shape, all, degrees = true) {
  const { kind, ids } = shape,
    points = ids.map((i) => all[i]),
    names = ids.map(label);
  if (points.some((p) => !p))
    throw Error(
      "A dependent point is undefined. Check for parallel lines or a distant intersection.",
    );
  const [a, b, c, d] = points;
  const distance = length(a, b);
  if (distance < 1e-10) throw Error("Choose two distinct points.");
  const angle = (name, n) => [
    name,
    degrees ? (n * 180) / Math.PI : n,
    degrees ? "°" : " rad",
  ];
  const pair = names[0] + names[1];
  if (kind === "Triangle" || kind === "Polygon") {
    const { area, perimeter, sides, angles } = polygon(points);
    return [
      ["Area", area],
      ["Perimeter", perimeter],
      ...sides.map((v, i) => [names[i] + names[(i + 1) % names.length], v]),
      ...angles.map((v, i) => angle("∠" + names[i], v)),
    ];
  }
  if (kind === "Circle")
    return [
      ["Radius", distance],
      ["Circumference", 2 * Math.PI * distance],
      ["Area", Math.PI * distance ** 2],
    ];
  if (kind === "Midpoint")
    return [
      [pair, distance],
      [names[0] + names[2], length(a, c)],
      [names[2] + names[1], length(c, b)],
    ];
  if (kind === "Intersection") {
    const p = points[4],
      u = sub(b, a),
      v = sub(d, c);
    return [
      [names[4] + " x", p.x],
      [names[4] + " y", p.y],
      angle(
        "Smaller angle",
        Math.atan2(Math.abs(cross(u, v)), Math.abs(dot(u, v))),
      ),
    ];
  }
  const [p, q] = linePoints(kind, points),
    v = sub(q, p);
  const items =
    kind === "Line" || kind === "Segment"
      ? [[pair, distance]]
      : [
          [
            "Distance to " + pair,
            Math.abs(cross(sub(c, a), sub(b, a))) / distance,
          ],
        ];
  if (v.x === 0) items.push(["Vertical x", p.x]);
  else {
    const slope = v.y / v.x,
      intercept = p.y - p.x * slope;
    if (!Number.isFinite(slope) || !Number.isFinite(intercept))
      throw Error("Slope is outside the supported range.");
    items.push(["Slope", slope], ["y-intercept", intercept]);
  }
  return items;
}

export function createFigure(doc, kind, picks) {
  if (
    kind === "Polygon"
      ? picks.length < 3 || picks.length > 8
      : counts[kind] !== picks.length
  )
    throw Error("Choose the required points first.");
  const points = doc.points.slice(),
    shapes = doc.shapes.slice();
  const ids = picks.map((p) =>
    Number.isInteger(p) ? p : points.push(checkedPoint(p.x, p.y)) - 1,
  );
  if (ids.some((i) => i < 0 || i >= points.length))
    throw Error("Choose an existing point.");
  if (kind !== "Intersection" && new Set(ids).size !== ids.length)
    throw Error("Choose different vertices.");
  if (kind === "Midpoint" || kind === "Intersection")
    ids.push(points.push({ kind, ids: [...ids] }) - 1);
  if (kind !== "Point") shapes.push({ kind, ids });
  if (points.length > 20 || shapes.length > 16)
    throw Error("Use at most 20 points and 16 figures.");
  const next = { points, shapes };
  if (kind !== "Point") measure(shapes.at(-1), resolvePoints(next));
  return next;
}
