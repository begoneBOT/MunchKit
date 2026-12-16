// Extra models operate on weighted rows. Frequency counts contribute mass,
// never repeated copies of rows or additional frequency-search samples.
const tau = 2 * Math.PI;
const fail = (message) => {
  throw Error(message);
};
const text = (n) => String(n);
const centered = (x, b, offset) =>
  "(" + text(b) + "*(x-(" + text(x) + "))+(" + text(offset) + "))";

function medianLine(rows, n) {
  if (n < 3) fail("Med-Med needs three observations.");
  const sorted = rows.slice().sort((p, q) => p.x - q.x || p.y - q.y);
  const third = Math.round(n / 3);
  let i = 0,
    used = 0;
  const points = [third, n - 2 * third, third].map((size) => {
    const group = [];
    let rest = size;
    while (rest) {
      const row = sorted[i],
        w = Math.min(row.w - used, rest);
      group.push({ ...row, w });
      rest -= w;
      used += w;
      if (used === row.w) {
        i++;
        used = 0;
      }
    }
    function median(key) {
      group.sort((a, b) => a[key] - b[key]);
      function at(k) {
        for (const r of group) {
          if (k < r.w) return r[key];
          k -= r.w;
        }
      }
      return size % 2
        ? at(Math.floor(size / 2))
        : at(size / 2 - 1) / 2 + at(size / 2) / 2;
    }
    return { x: median("x"), y: median("y") };
  });
  const [first, , last] = points;
  if (last.x === first.x)
    fail(
      "The outer groups have the same median x. Choose a wider spread of x values.",
    );
  const a = (last.y - first.y) / (last.x - first.x);
  const offset = points.reduce(
    (s, r) => s + (r.y - a * (r.x - first.x)) / 3,
    0,
  );
  return {
    values: [a, offset - a * first.x],
    points,
    predict: (x) => a * (x - first.x) + offset,
    curve: centered(first.x, a, offset),
    note: "The line uses three median points. Equal x values are sorted by y.",
  };
}

function scale(rows, x, y) {
  const span = x.max - x.min,
    origin = x.min;
  if (!y.ss || !span) fail("Use varying x and y values for this model.");
  const norm = Math.max(Math.abs(y.min), Math.abs(y.max));
  return {
    origin,
    span,
    norm,
    data: rows.map((r) => ({
      z: (r.x - origin) / span,
      v: r.y / norm,
      w: r.w / x.n,
    })),
  };
}

// For a fixed frequency, solve y = u sin(t) + v cos(t) + d by weighted
// least squares. Search cycles across the observed domain, then refine the
// strongest local minima without optimizing the phase as a separate variable.
function sine(rows, x, y, distinct) {
  if (distinct < 4) fail("SinReg needs at least four distinct x values.");
  const { origin, span, norm, data } = scale(rows, x, y);
  const low = 0.25,
    high = Math.min(32, (distinct - 1) / 2);
  const mean = y.mean / norm,
    sines = new Float64Array(data.length),
    cosines = sines.slice();
  function solve(f) {
    const w = tau * f;
    let s = 0,
      c = 0,
      ss = 0,
      cc = 0,
      sc = 0,
      sy = 0,
      cy = 0;
    for (let i = 0; i < data.length; i++) {
      const row = data[i],
        u = Math.sin(w * row.z),
        v = Math.cos(w * row.z);
      sines[i] = u;
      cosines[i] = v;
      s += row.w * u;
      c += row.w * v;
      ss += row.w * u * u;
      cc += row.w * v * v;
      sc += row.w * u * v;
      sy += row.w * u * (row.v - mean);
      cy += row.w * v * (row.v - mean);
    }
    ss -= s * s;
    cc -= c * c;
    sc -= s * c;
    const determinant = ss * cc - sc * sc;
    if (!(determinant > 1e-11)) return { f, loss: Infinity };
    const u = (cc * sy - sc * cy) / determinant,
      v = (ss * cy - sc * sy) / determinant;
    const d = mean - u * s - v * c;
    let loss = 0;
    for (let i = 0; i < data.length; i++)
      loss += data[i].w * (data[i].v - u * sines[i] - v * cosines[i] - d) ** 2;
    return { f, loss, u, v, d };
  }
  const steps = Math.ceil((high - low) * 16);
  const scan = Array.from({ length: steps + 1 }, (_, i) =>
    solve(low + ((high - low) * i) / steps),
  );
  const candidates = scan
    .map((p, i) => ({ ...p, i }))
    .filter(
      (p) =>
        Number.isFinite(p.loss) &&
        (!p.i || p.loss <= scan[p.i - 1].loss) &&
        (p.i === steps || p.loss <= scan[p.i + 1].loss),
    )
    .sort((a, b) => a.loss - b.loss);
  if (!candidates.length) fail("Cannot identify a period for these x values.");
  let best = candidates[0];
  const phi = (Math.sqrt(5) - 1) / 2;
  for (const item of candidates.slice(0, 4)) {
    let a = scan[Math.max(0, item.i - 1)].f,
      b = scan[Math.min(steps, item.i + 1)].f;
    let l = solve(b - (b - a) * phi),
      r = solve(a + (b - a) * phi);
    for (let j = 0; j < 60; j++) {
      if (l.loss <= r.loss) {
        b = r.f;
        r = l;
        l = solve(b - (b - a) * phi);
      } else {
        a = l.f;
        l = r;
        r = solve(a + (b - a) * phi);
      }
    }
    for (const p of [l, r]) if (p.loss < best.loss) best = p;
  }
  const { f, u, v, d } = best;
  const amplitude = Math.hypot(u, v) * norm,
    phase = Math.atan2(v, u),
    b = (tau * f) / span;
  const offset = d * norm;
  if (
    amplitude < y.population * 1e-9 ||
    !Number.isFinite(b) ||
    b === 0 ||
    Math.abs(b * origin) > 1e12
  )
    fail("Cannot resolve the phase. Shift or rescale x and try again.");
  const c = Math.atan2(
    Math.sin(phase - b * origin),
    Math.cos(phase - b * origin),
  );
  const warnings = [];
  if (f - low < 1e-6 || high - f < 1e-6)
    warnings.push(
      "Frequency reached the search limit. Check the period against the data.",
    );
  if (f < 1)
    warnings.push(
      "Less than one cycle is visible. Extrapolation is uncertain.",
    );
  const zs = data.map((r) => r.z).sort((a, b) => a - b);
  if (
    f > 0.4 * (distinct - 1) ||
    zs.some((z, i) => i > 0 && (z - zs[i - 1]) * f > 0.5)
  )
    warnings.push("Sparse sampling can make different periods look alike.");
  return {
    values: [amplitude, b, c, offset],
    period: span / f,
    predict: (q) => amplitude * Math.sin(b * (q - origin) + phase) + offset,
    // The explicit radian suffix makes the same Y1 portable across angle modes.
    curve:
      text(amplitude) +
      "*sin(" +
      centered(origin, b, phase) +
      "ʳ)+(" +
      text(offset) +
      ")",
    note:
      "Angles in radians. Search covers ¼ to " +
      high +
      " cycles across the x range.",
    warning: warnings.join(" "),
  };
}

function sigmoid(t) {
  const a = Math.exp(-Math.abs(t));
  return (t >= 0 ? 1 : a) / (1 + a);
}

// Profile out the positive asymptote for each intercept and slope in the
// logit. Project the two remaining derivatives off the fitted sigmoid, then
// apply Levenberg–Marquardt damping to this two-column least-squares step.
function logistic(rows, x, y, distinct) {
  if (distinct < 3) fail("Logistic needs at least three distinct x values.");
  if (y.min < 0)
    fail("Use nonnegative y values for positive logistic growth or decay.");
  const { origin, span, norm, data } = scale(rows, x, y);
  const s = new Float64Array(data.length);
  function evaluate(k, u) {
    if (Math.abs(k) > 500 || Math.abs(u) > 500) return null;
    let ss = 0,
      sy = 0;
    for (let i = 0; i < data.length; i++) {
      const row = data[i],
        p = sigmoid(k + u * row.z);
      s[i] = p;
      ss += row.w * p * p;
      sy += row.w * row.v * p;
    }
    const h = sy / ss;
    if (!(h > 0 && h <= 1000)) return null;
    let loss = 0,
      g = 0,
      j = 0,
      a = 0,
      b = 0,
      c = 0,
      v = 0,
      t = 0;
    for (let i = 0; i < data.length; i++) {
      const { z, w, v: target } = data[i],
        p = s[i],
        err = h * p - target,
        d = h * p * (1 - p);
      loss += w * err * err;
      g += w * err * d;
      j += w * err * d * z;
      a += w * d * d;
      b += w * d * d * z;
      c += w * d * d * z * z;
      v += w * d * p;
      t += w * d * z * p;
    }
    a -= (v * v) / ss;
    b -= (v * t) / ss;
    c -= (t * t) / ss;
    return { k, u, h, loss, a, b, c, g, j };
  }
  const seeds = [];
  for (const strength of [1, 4, 12, 36, 96])
    for (const sign of [1, -1])
      for (const mid of [-0.25, 0, 0.25, 0.5, 0.75, 1, 1.25]) {
        const u = sign * strength,
          point = evaluate(-mid * u, u);
        if (point) seeds.push(point);
      }
  let best = null;
  for (let p of seeds.sort((a, b) => a.loss - b.loss).slice(0, 6)) {
    let lambda = 1e-3;
    for (let i = 0; i < 72; i++) {
      const { a, b, c, g, j, k, u } = p;
      if (!(a > 0 && c > 0 && a * c - b * b > 1e-12 * a * c)) break;
      if (
        p.loss < 1e-25 ||
        Math.hypot(g / Math.sqrt(a), j / Math.sqrt(c)) < 1e-11
      ) {
        if (!best || p.loss < best.loss) best = p;
        break;
      }
      const aa = a * (1 + lambda),
        cc = c * (1 + lambda),
        det = aa * cc - b * b;
      const dk = (j * b - g * cc) / det,
        du = (g * b - j * aa) / det;
      const trial = evaluate(k + dk, u + du);
      if (trial && trial.loss < p.loss) {
        p = trial;
        lambda = Math.max(1e-12, lambda / 3);
        if (
          Math.hypot(dk, du) < 1e-10 * (1 + Math.hypot(k, u)) &&
          lambda < 0.1
        ) {
          if (!best || p.loss < best.loss) best = p;
          break;
        }
      } else if ((lambda *= 10) > 1e12) break;
    }
  }
  if (
    !best ||
    Math.abs(best.u) < 1e-6 ||
    best.h > 999 ||
    Math.abs(best.u) > 499 ||
    Math.abs(best.k) > 499
  )
    fail(
      "Logistic did not converge to a stable fit. Use data spanning the bend and plateau.",
    );
  const { k, u, h } = best,
    b = u / span,
    a = Math.exp(b * origin - k),
    c = h * norm;
  if (!(a > 0 && Number.isFinite(a) && b && Number.isFinite(b)))
    fail(
      "Shift x closer to zero or rescale it to represent the logistic coefficients.",
    );
  const arg = centered(origin, b, k);
  const curve = text(c) + "*exp(min(0," + arg + "))/(1+exp(-abs(" + arg + ")))";
  return {
    values: [a, b, c],
    curve,
    predict: (q) => c * sigmoid(b * (q - origin) + k),
    note: "Positive logistic growth or decay. Nonlinear least squares can find a local fit.",
    warning:
      k * (k + u) > 0 || h > 2
        ? "The midpoint or plateau lies beyond much of the observed data. Extrapolate cautiously."
        : "",
  };
}

export function extraFit(rows, model, x, y) {
  if (rows.length > 999) fail("Use up to 999 rows.");
  const distinct = new Set(rows.map((r) => r.x)).size;
  const fit =
    model === "Med-Med"
      ? medianLine(rows, x.n)
      : model === "SinReg"
        ? sine(rows, x, y, distinct)
        : logistic(rows, x, y, distinct);
  if (!fit.values.every(Number.isFinite) || fit.curve.length > 256)
    fail("Rescale the data before fitting.");
  const ss = rows.reduce((s, r) => s + r.w * (r.y - fit.predict(r.x)) ** 2, 0);
  if (!Number.isFinite(ss)) fail("Residuals exceed the numeric range.");
  const r2 = y.ss ? 1 - ss / y.ss : null;
  if (r2 !== null && r2 < 0.1)
    fit.warning = [
      fit.warning,
      "Weak fit. Check the plotted data before predicting.",
    ]
      .filter(Boolean)
      .join(" ");
  return { ...fit, r2, n: x.n, r: null, logY: false };
}
