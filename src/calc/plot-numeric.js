// Bounded real-valued numerical tools. A sign change alone is not evidence
// of a zero: 1/x and tan(x) change signs across vertical asymptotes.
export function point(fn, x) {
  try {
    const y = fn(x);
    return Number.isFinite(y) ? y : NaN;
  } catch {
    return NaN;
  }
}
function finite(value) {
  if (!Number.isFinite(value))
    throw Error(
      "The function is undefined here. Check the point or narrow the bounds.",
    );
  return value;
}
function interval(a, b) {
  const width = finite(b - a);
  if (!(width > 0) || a + width / 2048 === a || b - width / 2048 === b)
    throw Error("Choose distinct bounds with the lower bound first.");
  return width;
}
function midpoint(a, b) {
  return a + (b - a) / 2;
}

function bisect(fn, a, b, fa, fb) {
  const before = Math.max(Math.abs(fa), Math.abs(fb));
  let x;
  for (let i = 0; i < 100; i++) {
    x = midpoint(a, b);
    if (x === a || x === b) break;
    const y = point(fn, x);
    if (!Number.isFinite(y)) return null;
    if (y === 0) return x;
    if (Math.sign(fa) === Math.sign(y)) {
      a = x;
      fa = y;
    } else {
      b = x;
      fb = y;
    }
  }
  // A jump, pole or gap does not converge to a small residual.
  const residual = Math.max(Math.abs(fa), Math.abs(fb));
  return residual <= before * 1e-8
    ? Math.abs(fa) < Math.abs(fb)
      ? a
      : b
    : null;
}

// Refine a bracketed extremum. Preserve a sampled answer if finite precision
// creates a tie, especially at the vertex of a parabola.
function refine(fn, a, b, center) {
  let x = center,
    y = point(fn, x);
  const ratio = (Math.sqrt(5) - 1) / 2;
  let p = b - ratio * (b - a),
    q = a + ratio * (b - a),
    u = point(fn, p),
    v = point(fn, q);
  for (let k = 0; k < 88; k++) {
    if (!Number.isFinite(u) || !Number.isFinite(v)) return null;
    if (u < y) {
      x = p;
      y = u;
    }
    if (v < y) {
      x = q;
      y = v;
    }
    if (!(p < q && a < p && q < b)) break;
    if (u === v) {
      const mid = midpoint(p, q),
        value = point(fn, mid);
      if (value <= y) {
        x = mid;
        y = value;
      }
      a = p;
      b = q;
      p = b - ratio * (b - a);
      q = a + ratio * (b - a);
      u = point(fn, p);
      v = point(fn, q);
    } else if (u < v) {
      b = q;
      q = p;
      v = u;
      p = b - ratio * (b - a);
      u = point(fn, p);
    } else {
      a = p;
      p = q;
      u = v;
      q = a + ratio * (b - a);
      v = point(fn, q);
    }
  }
  return { x, y };
}

export function zeros(fn, a, b) {
  const span = interval(a, b);
  const n = 720,
    roots = [];
  let last,
    prior,
    attempts = 0;
  const add = (x) => {
    if (x === null || !Number.isFinite(x)) return;
    if (roots.some((r) => Math.abs(r - x) <= span * 1e-10)) return;
    if (roots.length >= 32)
      throw Error("More than 32 solutions. Narrow the bounds.");
    roots.push(x);
  };
  for (let i = 0; i <= n; i++) {
    const x = i === n ? b : a + span * (i / n),
      f = point(fn, x);
    if (!Number.isFinite(f)) {
      prior = last = null;
      continue;
    }
    // A rounded trig constant can have a tiny residual, e.g. sin(π).
    // Accept an endpoint only if two nearby slopes corroborate that
    // the inferred root is within a few floating-point units of the bound.
    if ((i === 0 || i === n) && f !== 0) {
      const h = ((i === 0 ? 1 : -1) * span) / n;
      const u = point(fn, x + h) - f,
        v = point(fn, x + h / 2) - f;
      if (
        Number.isFinite(u + v) &&
        Math.abs(v * 2 - u) < Math.abs(u) * 0.1 &&
        Math.abs(f / u) <= Math.min(1e-10, 8 * Number.EPSILON * Math.abs(x / h))
      )
        add(x);
    }
    if (f === 0) {
      if (last?.f === 0 && point(fn, midpoint(last.x, x)) === 0)
        throw Error(
          "Solutions fill an interval. Choose bounds with isolated zeros.",
        );
      add(x);
    }
    if (last && last.f !== 0 && f !== 0 && Math.sign(last.f) !== Math.sign(f))
      add(bisect(fn, last.x, x, last.f, f));
    if (
      prior &&
      Math.sign(last.f) === Math.sign(f) &&
      Math.sign(last.f) === Math.sign(prior.f) &&
      Math.abs(last.f) < Math.abs(prior.f) &&
      Math.abs(last.f) <= Math.abs(f)
    ) {
      if (++attempts > 96)
        throw Error("Too many turning points. Narrow the bounds.");
      const candidate = refine(
        (t) => Math.abs(point(fn, t)),
        prior.x,
        x,
        last.x,
      );
      if (
        candidate &&
        candidate.y <= Math.max(Math.abs(prior.f), Math.abs(f)) * 1e-12
      )
        add(candidate.x);
    }
    prior = last;
    last = { x, f };
  }
  if (!roots.length)
    throw Error(
      "No zero found. Check the bounds and look for gaps or asymptotes.",
    );
  return roots.sort((a, b) => a - b);
}

export function extremum(fn, a, b, maximum = false) {
  const span = interval(a, b);
  const signed = (x) => (maximum ? -1 : 1) * finite(point(fn, x));
  let best = { x: a, y: signed(a) },
    prior,
    last = best,
    attempts = 0;
  for (let i = 1; i <= 720; i++) {
    const x = i === 720 ? b : a + span * (i / 720),
      y = signed(x);
    if (y < best.y) best = { x, y };
    if (prior && last.y < prior.y && last.y <= y) {
      if (++attempts > 96)
        throw Error("Too many turning points. Narrow the bounds.");
      const refined = refine(signed, prior.x, x, last.x);
      if (!refined) throw Error("This interval contains undefined values.");
      if (refined.y <= best.y) best = refined;
    }
    prior = last;
    last = { x, y };
  }
  // A candidate next to an unbounded spike cannot be certified as a vertex.
  if (best.x > a && best.x < b) {
    const delta = Math.min(span * 1e-8, best.x - a, b - best.x);
    for (const d of [-delta, delta]) {
      const y = finite(point(signed, best.x + d));
      if (
        y < best.y - 1e-9 * Math.abs(best.y) ||
        (Math.abs(y) < Math.abs(best.y) * 1e-5 && best.y < 0)
      )
        throw Error(
          "An extremum could not be resolved. Check for an asymptote.",
        );
    }
  }
  return { x: best.x, y: maximum ? -best.y : best.y };
}

export function derivative(fn, x) {
  finite(x);
  const y = finite(point(fn, x));
  function probe(h) {
    const dl = x - (x - h),
      dr = x + h - x;
    if (!dl || !dr) return null;
    const l = point(fn, x - h),
      r = point(fn, x + h);
    if (!Number.isFinite(l) || !Number.isFinite(r)) return null;
    const left = (y - l) / dl,
      right = (r - y) / dr;
    const center = (left + right) / 2;
    // Equal neighboring values do not establish a zero slope if subtracting
    // them loses the entire signal to floating-point rounding.
    const noise =
      (Number.EPSILON * Math.max(Math.abs(l), Math.abs(y), Math.abs(r))) /
      Math.min(dl, dr);
    return Number.isFinite(center) && Number.isFinite(noise)
      ? { left, right, center, noise }
      : null;
  }
  // Dyadic steps keep spacing exact across many halvings. Begin wide
  // enough to see changes that a large constant offset rounds away locally.
  let h = 2 ** Math.floor(Math.log2(Math.max(1, Math.abs(x))));
  const local = Math.max(1 / 8192, Math.abs(x) * Number.EPSILON * 64);
  let previous, candidate;
  for (let i = 0; i < 50; i++, h /= 2) {
    const current = probe(h);
    if (!current) {
      previous = candidate = undefined;
      continue;
    }
    if (previous) {
      const { left, right, center, noise } = current;
      const a = 2 * left - previous.left,
        b = 2 * right - previous.right;
      const tolerance = 1e-7 * Math.max(1, Math.abs(a), Math.abs(b));
      const spread = Math.max(
        Math.abs(a - b),
        Math.abs(previous.center - center),
      );
      const slope = center + (center - previous.center) / 3;
      // Check both sides for corners, gaps and vertical tangents. Retain a
      // coarser estimate only while the finer probes keep supporting it.
      if (
        !Number.isFinite(slope) ||
        spread > tolerance + 8 * noise ||
        (candidate !== undefined &&
          Math.abs(slope - candidate) > tolerance + 8 * noise)
      )
        candidate = undefined;
      if (
        Number.isFinite(slope) &&
        spread < tolerance &&
        noise < 10 * tolerance &&
        Math.abs(a - b) <=
          1e-7 * Math.max(Math.abs(a), Math.abs(b)) + 1e-11 + 8 * noise
      )
        candidate = slope;
      if (h <= local && candidate !== undefined) {
        // A periodic function may coincide with every dyadic sample.
        const check = probe(h * Math.SQRT1_2);
        if (
          check &&
          Math.abs(check.center - candidate) <= tolerance + 8 * check.noise
        )
          return candidate;
        candidate = undefined;
      }
    }
    previous = current;
  }
  throw Error(
    "No stable two-sided derivative. Check for a corner, gap, vertical tangent or large constant offset.",
  );
}

export function integral(fn, a, b) {
  finite(a);
  finite(b);
  if (a === b) {
    finite(point(fn, a));
    return 0;
  }
  if (a > b) return -integral(fn, b, a);
  const span = interval(a, b);
  let budget = 24000;
  const f = (x) => {
    if (--budget < 0)
      throw Error("Integration did not converge. Try shorter bounds.");
    return finite(point(fn, x));
  };
  const simpson = (a, b, u, m, v) => finite(((b - a) / 6) * (u + 4 * m + v));
  function part(a, b, u, m, v, whole, tol, depth) {
    const c = midpoint(a, b),
      l = f(midpoint(a, c)),
      r = f(midpoint(c, b));
    const left = simpson(a, c, u, l, m),
      right = simpson(c, b, m, r, v);
    const delta = finite(left + right - whole);
    if (Math.abs(delta) <= 15 * Math.max(tol, 1e-14))
      return finite(left + right + delta / 15);
    if (depth === 0 || c === a || c === b)
      throw Error("Integration did not converge. Check for a discontinuity.");
    return finite(
      part(a, c, u, l, m, left, tol / 2, depth - 1) +
        part(c, b, m, r, v, right, tol / 2, depth - 1),
    );
  }
  // Vary the initial partition so a periodic function such as cos(120x)
  // cannot align every Simpson sample on a full cycle. Keep the midpoint.
  let sum = 0,
    u = f(a),
    from = a;
  for (let i = 1; i <= 30; i++) {
    const phase = i === 15 ? 0 : Math.sin(i * 1.618) / 5;
    const to = i === 30 ? b : a + span * ((i + phase) / 30);
    const v = f(to),
      m = f(midpoint(from, to));
    const whole = simpson(from, to, u, m, v);
    sum = finite(
      sum +
        part(from, to, u, m, v, whole, 1e-9 / 30 + 1e-9 * Math.abs(whole), 26),
    );
    u = v;
    from = to;
  }
  return sum;
}
