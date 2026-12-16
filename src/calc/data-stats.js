import { extraFit } from "./data-regression.js";
export const listNames = Array.from({ length: 6 }, (_, i) => "L" + (i + 1));
export const regressions = [
  "LinReg(ax+b)",
  "QuadReg",
  "CubicReg",
  "QuartReg",
  "LnReg",
  "ExpReg",
  "PwrReg",
  "LinReg(a+bx)",
  "Med-Med",
  "SinReg",
  "Logistic",
];
export const fmt = (value) =>
  Number.isSafeInteger(value)
    ? String(value)
    : Number.isFinite(value)
      ? String(+value.toPrecision(11))
      : "—";

export function numeric(value) {
  const s = String(value).trim().replace(/[−–]/g, "-");
  if (
    !/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ||
    !Number.isFinite(Number(s))
  )
    throw Error("Enter a finite number.");
  if (Number(s) === 0 && /[1-9]/.test(s.split(/e/i)[0]))
    throw Error("Number is too small to represent.");
  return Number(s);
}

export function readList(values, label = "List") {
  let length = values.length;
  while (length && String(values[length - 1] ?? "").trim() === "") length--;
  if (length > 999) throw Error("Use up to 999 rows per list.");
  return Array.from({ length }, (_, i) => {
    try {
      return numeric(values[i]);
    } catch {
      throw Error(
        label +
          " row " +
          (i + 1) +
          " needs a number. Fill gaps or delete the cell.",
      );
    }
  });
}

export function parseTable(text) {
  if (!text.trim() || text.length > 150000)
    throw Error("Paste up to 150,000 characters of numeric data.");
  // Keep leading tab cells so empty columns cannot silently shift left.
  let data = text.replace(/^[ \r\n]+|[ \r\n]+$/g, "");
  if (data.startsWith("[[") && data.endsWith("]]")) data = data.slice(1, -1);
  if (data.startsWith("[") && data.endsWith("]"))
    data = data.slice(1, -1).replace(/\]\s*,?\s*\[/g, "\n");
  if (data.startsWith("{") && data.endsWith("}")) data = data.slice(1, -1);
  if (/[\[\]{}]/.test(data))
    throw Error("Use plain numbers or a complete bracketed list or matrix.");
  const rows = data
    .split(/\r\n?|\n|;/)
    .map((line) =>
      line.includes("\t")
        ? line.split("\t")
        : line.includes(",")
          ? line.split(",")
          : line.trim().split(/\s+/),
    );
  if (rows[0]?.every((x, i) => x.trim() === listNames[i])) rows.shift();
  if (!rows.length || rows.length > 999) throw Error("Use 1 to 999 rows.");
  return rows;
}

export function rowsFor(x, y, frequency) {
  if (!Array.isArray(x) || !x.length)
    throw Error("Add values to the x list first.");
  if (y && y.length !== x.length)
    throw Error("Choose x and y lists of the same length.");
  if (frequency && frequency.length !== x.length)
    throw Error("The frequency list must match the x list in length.");
  let n = 0;
  const rows = [];
  for (let i = 0; i < x.length; i++) {
    const w = frequency ? frequency[i] : 1;
    if (!Number.isSafeInteger(w) || w < 0)
      throw Error("Frequencies must be nonnegative whole counts.");
    if (!Number.isFinite(x[i]) || (y && !Number.isFinite(y[i])))
      throw Error("Use finite values in both lists.");
    if (!w) continue;
    n += w;
    if (n > 1e9)
      throw Error("Keep the total frequency at or below one billion.");
    rows.push({ x: x[i], y: y?.[i], w, index: i });
  }
  if (!n) throw Error("Include a positive frequency.");
  return rows;
}

// Sum centered terms and retain the low bits lost by adding values of
// different sizes. The list remains compact even for very large counts.
export function sum(rows, term) {
  let total = 0,
    carry = 0;
  for (const r of rows) {
    const add = term(r) * r.w;
    const next = total + add;
    carry +=
      Math.abs(total) >= Math.abs(add)
        ? total - next + add
        : add - next + total;
    total = next;
  }
  const value = total + carry;
  if (!Number.isFinite(value))
    throw Error("Values exceed the numeric range. Rescale the lists.");
  return value;
}

export function summary(rows, axis = "x") {
  const ordered = rows.slice().sort((a, b) => a[axis] - b[axis]),
    n = sum(ordered, () => 1);
  const first = ordered[0][axis],
    last = ordered.at(-1)[axis];
  const offset = sum(ordered, (r) => r[axis] - first) / n;
  const centered = (r) => r[axis] - first - offset;
  const ss = sum(ordered, (r) => centered(r) ** 2);
  function at(index) {
    for (const row of ordered) {
      if (index < row.w) return row[axis];
      index -= row.w;
    }
    return last;
  }
  function mid(start, count) {
    const j = start + Math.floor(count / 2);
    return count % 2 ? at(j) : at(j - 1) / 2 + at(j) / 2;
  }
  const half = Math.floor(n / 2);
  return {
    n,
    mean: first + offset,
    total: sum(ordered, (r) => r[axis]),
    squares: sum(ordered, (r) => r[axis] ** 2),
    sample: n > 1 ? Math.sqrt(ss / (n - 1)) : null,
    population: Math.sqrt(ss / n),
    min: first,
    q1: half ? mid(0, half) : first,
    median: mid(0, n),
    q3: half ? mid(n - half, half) : last,
    max: last,
    ss,
    centered,
  };
}
export function paired(rows) {
  const x = summary(rows),
    y = summary(rows, "y");
  const cross = sum(rows, (r) => x.centered(r) * y.centered(r));
  const correlation =
    x.ss && y.ss
      ? Math.max(-1, Math.min(1, cross / Math.sqrt(x.ss) / Math.sqrt(y.ss)))
      : null;
  return {
    x,
    y,
    xy: sum(rows, (r) => r.x * r.y),
    covariance: x.n > 1 ? cross / (x.n - 1) : null,
    r: correlation,
  };
}

// Twice-reorthogonalized modified Gram–Schmidt on a weighted Vandermonde
// matrix. Centering x before QR avoids normal equations and their squared
// condition number, especially for dates and other offset coordinates.
function polynomial(rows, degree) {
  const { x, y } = paired(rows);
  const scale = Math.max(...rows.map((r) => Math.abs(r.x - x.mean)));
  if (!scale || new Set(rows.map((r) => r.x)).size <= degree)
    throw Error(
      "This model needs at least " + (degree + 1) + " distinct x values.",
    );
  const q = [],
    upper = [],
    b = [];
  const root = rows.map((r) => Math.sqrt(r.w));
  const dot = (u, v) => u.reduce((s, a, i) => s + a * v[i], 0);
  const target = rows.map((r, i) => y.centered(r) * root[i]);
  for (let j = 0; j <= degree; j++) {
    const col = rows.map((r, i) => root[i] * ((r.x - x.mean) / scale) ** j);
    upper[j] = [];
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < j; k++) {
        const coeff = dot(q[k], col);
        upper[k][j] = (upper[k][j] ?? 0) + coeff;
        for (let i = 0; i < rows.length; i++) col[i] -= coeff * q[k][i];
      }
    const norm = Math.hypot(...col);
    if (norm < Math.sqrt(x.n) * 1e-12)
      throw Error("The x values are too close together to fit reliably.");
    upper[j][j] = norm;
    q[j] = col.map((v) => v / norm);
    b[j] = dot(q[j], target);
  }
  const coefficients = [];
  for (let j = degree; j >= 0; j--) {
    let value = b[j];
    for (let k = j + 1; k <= degree; k++)
      value -= upper[j][k] * coefficients[k];
    coefficients[j] = value / upper[j][j];
  }
  coefficients[0] += y.mean;
  // Convert Horner's polynomial in (x−mean)/scale to descending powers of x.
  let standard = [coefficients[degree]];
  for (let i = degree - 1; i >= 0; i--) {
    const next = Array(standard.length + 1).fill(0);
    for (let k = 0; k < standard.length; k++) {
      next[k] += standard[k] / scale;
      next[k + 1] -= (standard[k] * x.mean) / scale;
    }
    next[next.length - 1] += coefficients[i];
    standard = next;
  }
  const predict = (value) =>
    coefficients.reduceRight((s, c) => s * ((value - x.mean) / scale) + c, 0);
  const rss = sum(rows, (r) => (r.y - predict(r.x)) ** 2);
  const r2 = y.ss ? Math.max(0, Math.min(1, 1 - rss / y.ss)) : null;
  return { standard, predict, r2, n: x.n, center: x.mean, scale, coefficients };
}

const numberText = (n) => String(+n.toPrecision(15));
function expression(coefficients, symbol) {
  return coefficients
    .map((v, i) => {
      const p = coefficients.length - i - 1;
      return (
        (v < 0 ? "-" : i ? "+" : "") +
        numberText(Math.abs(v)) +
        (p ? "*" + symbol + (p > 1 ? "^" + p : "") : "")
      );
    })
    .join("");
}
export function fit(rows, model) {
  const id = regressions.indexOf(model);
  if (id < 0) throw Error("Choose a regression model.");
  if (model === "LinReg(a+bx)") {
    const line = fit(rows, regressions[0]);
    return { ...line, values: line.values.slice().reverse() };
  }
  if (id > 7) return extraFit(rows, model, summary(rows), summary(rows, "y"));
  const logX = id === 4 || id === 6,
    logY = id === 5 || id === 6;
  if (logX && rows.some((r) => r.x <= 0))
    throw Error("This regression requires positive x values.");
  if (logY && rows.some((r) => r.y <= 0))
    throw Error("This regression requires positive y values.");
  const transformed = rows.map((r) => ({
    ...r,
    x: logX ? Math.log(r.x) : r.x,
    y: logY ? Math.log(r.y) : r.y,
  }));
  const degree = id <= 3 ? id + 1 : 1;
  const poly = polynomial(transformed, degree);
  const { standard, predict, n } = poly;
  const [m, b] = standard;
  let values = standard,
    curve = expression(standard, "x");
  // ln regression y=a+b ln(x), exponential y=a b^x, power y=a x^b.
  if (id === 4) {
    values = [b, m];
    curve = expression([m, b], "ln(x)");
  } else if (id === 5) {
    values = [Math.exp(b), Math.exp(m)];
    curve = numberText(values[0]) + "*(" + numberText(values[1]) + ")^x";
  } else if (id === 6) {
    values = [Math.exp(b), m];
    curve = numberText(values[0]) + "*x^(" + numberText(m) + ")";
  } else if (Math.abs(poly.center) > poly.scale * 100) {
    // Reuse the very same representable center in fitting, prediction and the graph.
    // This is especially important for dates or x near 10^15.
    const z = "(x-(" + String(poly.center) + "))";
    const centered = poly.coefficients.map((c, i) => c / poly.scale ** i);
    if (!centered.every(Number.isFinite))
      throw Error("Rescale the lists before graphing.");
    curve = centered.reduceRight(
      (s, c) =>
        s ? "(" + s + "*" + z + "+(" + numberText(c) + "))" : numberText(c),
      "",
    );
    if (curve.length > 256) throw Error("Rescale x before graphing.");
  }
  if (
    !values.every(Number.isFinite) ||
    (logY && (!values[0] || (id === 5 && !values[1])))
  )
    throw Error("Regression coefficients exceed the numeric range.");
  return {
    values,
    n,
    curve,
    r: degree === 1 ? paired(transformed).r : null,
    r2: poly.r2,
    logY,
    predict: (x) => {
      if (logX && x <= 0) return NaN;
      const v = predict(logX ? Math.log(x) : x);
      return logY ? Math.exp(v) : v;
    },
  };
}

// Transform one list into a separately chosen destination. A sorted copy
// leaves paired observations in the original lists in their entered order.
export const transforms = {
  ascending: "Sort ascending",
  descending: "Sort descending",
  cumulative: "cumSum",
  difference: "ΔList",
  square: "Square",
  standardize: "z scores (sample)",
  residual: "Regression residuals",
};
export function transformList(name, values, model, y) {
  if (!values.length) throw Error("Enter the source list first.");
  const copy = values.slice();
  switch (name) {
    case "ascending":
      return copy.sort((a, b) => a - b);
    case "descending":
      return copy.sort((a, b) => b - a);
    case "difference":
      if (copy.length < 2) throw Error("Enter at least two values for ΔList.");
      return readList(copy.slice(1).map((v, i) => v - copy[i]));
    case "cumulative": {
      let sum = 0;
      return readList(copy.map((v) => (sum += v)));
    }
    case "square":
      return readList(copy.map((v) => v * v));
    case "standardize": {
      const s = summary(rowsFor(copy));
      if (!s.sample) throw Error("Enter at least two distinct values.");
      return copy.map((x) => s.centered({ x }) / s.sample);
    }
    case "residual": {
      const result = fit(rowsFor(copy, y), model);
      return readList(copy.map((x, i) => y[i] - result.predict(x)));
    }
    default:
      throw Error("Choose a list operation.");
  }
}
