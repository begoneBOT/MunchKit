import { numeric, parseTable } from "./data-stats.js";
export const matrixNames = Array.from("ABCDEFGHIJ");
export const maxDim = 20;
export const matrixOps = {
  rref: "rref(A)",
  ref: "ref(A)",
  inverse: "A⁻¹",
  det: "det(A)",
  transpose: "Aᵀ",
  multiply: "A × B",
  add: "A + B",
  subtract: "A − B",
  solve: "Solve AX = B",
  augment: "augment(A, B)",
  scale: "k × A",
  power: "Aⁿ",
  identity: "Identity",
};
export function readMatrix(data) {
  if (!Array.isArray(data) || !data.length || !data[0]?.length)
    throw Error("Enter a matrix first.");
  const n = data[0].length;
  if (data.length > maxDim || n > maxDim)
    throw Error("Use up to 20 rows and 20 columns.");
  if (!data.every((row) => Array.isArray(row) && row.length === n))
    throw Error("Use the same number of entries in every row.");
  return data.map((row, i) =>
    row.map((v, j) => {
      try {
        return numeric(v);
      } catch {
        throw Error(
          "Check entry at row " + (i + 1) + ", column " + (j + 1) + ".",
        );
      }
    }),
  );
}
export const parseMatrix = (text) => readMatrix(parseTable(text));
export const identity = (n) =>
  Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => +(i === j)),
  );
function finite(x) {
  if (!Number.isFinite(x))
    throw Error("Matrix result exceeds the numeric range.");
  return x;
}

function reduce(
  data,
  count,
  reduced = true,
  tolerance = 32 * Number.EPSILON * count,
) {
  const rows = data.map((row) => row.slice());
  const scales = rows.map((row) =>
    Math.max(...row.slice(0, count).map(Math.abs)),
  );
  let rank = 0,
    sign = 1;
  const pivots = [];
  for (let c = 0; c < count && rank < rows.length; c++) {
    // Scaled partial pivoting preserves small independent rows.
    let pick = -1,
      best = tolerance;
    for (let i = rank; i < rows.length; i++) {
      const rel = scales[i] ? Math.abs(rows[i][c]) / scales[i] : 0;
      if (rel > best) {
        best = rel;
        pick = i;
      }
    }
    if (pick < 0) {
      for (let i = rank; i < rows.length; i++) rows[i][c] = 0;
      continue;
    }
    if (pick !== rank) {
      [rows[pick], rows[rank]] = [rows[rank], rows[pick]];
      [scales[pick], scales[rank]] = [scales[rank], scales[pick]];
      sign *= -1;
    }
    const pivot = rows[rank],
      factor = pivot[c];
    pivots.push(factor);
    for (let j = c; j < pivot.length; j++) pivot[j] = finite(pivot[j] / factor);
    for (let i = reduced ? 0 : rank + 1; i < rows.length; i++) {
      if (i === rank) continue;
      const mult = rows[i][c];
      if (!mult) continue;
      for (let j = c + 1; j < pivot.length; j++)
        rows[i][j] = finite(rows[i][j] - pivot[j] * mult);
      rows[i][c] = 0;
    }
    rank++;
  }
  return { rows, rank, sign, pivots };
}
function multiply(a, b) {
  if (a[0].length !== b.length)
    throw Error(
      "The first matrix’s columns must match the second matrix’s rows.",
    );
  return a.map((row) =>
    b[0].map((_, j) =>
      finite(row.reduce((v, entry, k) => v + entry * b[k][j], 0)),
    ),
  );
}
function solve(a, b) {
  const n = a.length;
  if (n !== b.length) throw Error("Use matrices with matching row counts.");
  const { rows, rank } = reduce(
    a.map((row, i) => row.concat(b[i])),
    n,
  );
  if (rank !== n)
    throw Error(
      "Matrix is singular or too close to singular for a reliable solution.",
    );
  return rows.map((row) => row.slice(n));
}
// Fraction-free Bareiss elimination keeps small singular integer matrices
// from returning a spurious near-zero determinant after rounded division.
// Each intermediate is a minor, bounded here by 20 rows of safe integers.
function integerDeterminant(data) {
  const rows = data.map((row) => row.map(BigInt)),
    n = rows.length;
  let sign = 1n,
    previous = 1n;
  for (let k = 0; k < n - 1; k++) {
    let pivot = k;
    while (pivot < n && rows[pivot][k] === 0n) pivot++;
    if (pivot === n) return 0;
    if (pivot !== k) {
      [rows[k], rows[pivot]] = [rows[pivot], rows[k]];
      sign = -sign;
    }
    const value = rows[k][k];
    for (let i = k + 1; i < n; i++)
      for (let j = k + 1; j < n; j++)
        rows[i][j] = (value * rows[i][j] - rows[i][k] * rows[k][j]) / previous;
    previous = value;
  }
  return finite(Number(sign * rows[n - 1][n - 1]));
}
export function matrixOperation(op, left, right, scalar) {
  const a = readMatrix(left),
    m = a.length,
    n = a[0].length;
  if (["det", "inverse", "solve", "power", "identity"].includes(op) && m !== n)
    throw Error("Choose a square first matrix.");
  if (op === "rref" || op === "ref") return reduce(a, n, op === "rref").rows;
  if (op === "transpose") return a[0].map((_, i) => a.map((row) => row[i]));
  if (op === "det") {
    if (a.every((row) => row.every(Number.isSafeInteger)))
      return integerDeterminant(a);
    const { rank, pivots, sign } = reduce(a, n, false, 0);
    if (rank < n) return 0;
    const result = pivots.reduce((s, v) => s * v, sign);
    if (result === 0) throw Error("Determinant is below the numeric range.");
    return finite(result);
  }
  if (op === "identity") return identity(n);
  if (op === "inverse") return solve(a, identity(n));
  if (op === "scale") {
    const k = numeric(scalar);
    return a.map((row) => row.map((x) => finite(k * x)));
  }
  if (op === "power") {
    const k = numeric(scalar);
    if (!Number.isInteger(k) || Math.abs(k) > 100)
      throw Error("Use an integer power from −100 to 100.");
    let x = k < 0 ? solve(a, identity(n)) : a,
      result = identity(n);
    for (let p = Math.abs(k); p; p >>= 1) {
      if (p & 1) result = multiply(result, x);
      if (p > 1) x = multiply(x, x);
    }
    return result;
  }
  const b = readMatrix(right);
  if (op === "solve") return solve(a, b);
  if (op === "multiply") return multiply(a, b);
  if (op === "augment") {
    if (m !== b.length) throw Error("Use matrices with matching row counts.");
    if (n + b[0].length > maxDim)
      throw Error("The result would exceed 20 columns.");
    return a.map((row, i) => row.concat(b[i]));
  }
  if (op !== "add" && op !== "subtract")
    throw Error("Choose a matrix operation.");
  if (m !== b.length || n !== b[0].length)
    throw Error("Use matrices of equal dimensions.");
  return a.map((row, i) =>
    row.map((v, j) => finite(v + (op === "subtract" ? -1 : 1) * b[i][j])),
  );
}
