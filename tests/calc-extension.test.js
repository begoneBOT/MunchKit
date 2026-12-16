import test from "node:test";
import assert from "node:assert/strict";
import { newSession, readMemory, exportMemory } from "../src/calc/session.js";
import { installPlots, buildSeries, relations } from "../src/calc/equations.js";
import { pieceFields, buildPieces } from "../src/calc/pieces.js";
import { compile } from "../src/calc/math.js";
import { elements, formulaMass, findElements } from "../src/calc/elements.js";

import {
  rowOperation,
  columnsToMatrix,
  matrixColumn,
} from "../src/calc/matrix-tools.js";
import { solveContext, solverLetters } from "../src/calc/solver.js";
import { evaluate } from "../src/calc/formula.js";
import { frame } from "../src/calc/plot-geometry.js";
import { zeros } from "../src/calc/plot-numeric.js";

test("The most recent list remains Ans across keypad arithmetic, list edits and a memory round trip", () => {
  const s = newSession();
  evaluate("9", s);
  assert.deepEqual(evaluate("{1,2}", s), [1, 2]);
  assert.deepEqual(evaluate("Ans×2", s), [2, 4]);
  assert.deepEqual(evaluate("Ans→L1", s), [2, 4]);
  s.lists[0][0] = 8;
  assert.deepEqual(s.ans, [2, 4]);
  assert.deepEqual(evaluate("L1+Ans²", s), [12, 20]);
  const restored = readMemory(exportMemory(s));
  assert.deepEqual(evaluate("Ans", restored), [12, 20]);
  for (const invalid of [
    "Ans+{1}",
    "Ans/0",
    "{{1},2}",
    "{L1}",
    "Ans→X",
    "Ans→[B]",
  ]) {
    assert.throws(() => evaluate(invalid, restored), invalid);
    assert.deepEqual(restored.ans, [12, 20]);
  }
  assert.equal(evaluate("mean(Ans)+Ans(1)", restored), 28);
  assert.deepEqual(evaluate("2×{1+2,sin(π/2),2}−{1,2,3}", restored), [5, 0, 1]);
  assert.equal(evaluate("sum(Ans)", restored), 6);
  assert.deepEqual(evaluate("seq(n,n,1,999)", restored).length, 999);
  assert.equal(evaluate("Ans/100", restored).at(-1), 9.99);
});

test("Matrix Ans keeps its shape and cannot silently become the previous number", () => {
  const s = newSession();
  s.matrices.A = [
    [1, 2],
    [3, 4],
  ];
  evaluate("5", s);
  evaluate("[A]", s);
  s.matrices.A[0][1] = 0;
  const restored = readMemory(exportMemory(s));
  assert.deepEqual(evaluate("Ans×2→[B]", restored), [
    [2, 4],
    [6, 8],
  ]);
  assert.deepEqual(evaluate("Ans²", restored), [
    [28, 40],
    [60, 88],
  ]);
  assert.deepEqual(evaluate("Ans−[B]", restored), [
    [26, 36],
    [54, 80],
  ]);
  assert.throws(() => evaluate("Ans+2", restored));
  assert.throws(() => evaluate("sin(Ans)", restored));
  assert.equal(evaluate("det(Ans)", restored), 136);
  assert.deepEqual(evaluate("[B]*[A]", restored), [
    [14, 16],
    [30, 32],
  ]);
  for (const ans of [
    [],
    [[]],
    [[1], [2, 3]],
    [false],
    [1, null],
    [[1], 2],
    Array(1000).fill(1),
    [Array(21).fill(1)],
  ])
    assert.throws(() =>
      readMemory(JSON.stringify({ ...JSON.parse(exportMemory(s)), ans })),
    );
});

test("Θ and θ share one variable across memory, calculus and the solver", () => {
  const s = newSession();
  evaluate("23→Θ", s);
  assert.deepEqual(s.variables, { theta: 23 });
  const restored = readMemory(exportMemory(s));
  assert.equal(evaluate("θ+Θ", restored), 46);
  assert.ok(Math.abs(evaluate("nDeriv(Θ²,Θ,3)", restored) - 6) < 1e-7);
  assert.deepEqual(solverLetters("2Θ+θ=A"), ["theta", "a"]);
  const legacy = JSON.parse(exportMemory(s));
  legacy.variables = { θ: 42 };
  assert.deepEqual(readMemory(JSON.stringify(legacy)).variables, { theta: 42 });
  legacy.variables.theta = 23;
  assert.throws(() => readMemory(JSON.stringify(legacy)));
});

test("Adjacent pieces are lazy, select the first match, and expose missing domains", () => {
  const s = newSession();
  s.graphs.Func.entries[0].a = "piecewise(sqrt(-x),x≤0,sqrt(x),0<x<3)";
  const [a] = buildSeries(s);
  assert.equal(a.piecewise, true);
  assert.equal(a.relation, "=");
  assert.equal(a.branch(-1), 0);
  assert.equal(a.branch(0), 0);
  assert.equal(a.branch(1), 1);
  assert.equal(a.branch(3), -1);
  assert.equal(a.fn(-4), 2);
  assert.equal(a.fn(2), Math.sqrt(2));
  assert.ok(Number.isNaN(a.fn(3)));
  let called = 0;
  const fn = compile("piecewise(2,x<0,later(),x<1,8)", {
    comparison: true,
    functions: {
      later: [
        0,
        () => {
          called++;
          return 5;
        },
      ],
    },
  });
  assert.equal(fn(-1), 2);
  assert.equal(fn(1), 8);
  assert.equal(called, 0);
  assert.equal(fn(0), 5);
  assert.equal(called, 1);
  for (const t of [
    "piecewise()",
    "piecewise(1)",
    "piecewise(" + Array(22).fill(1).join(",") + ")",
  ])
    assert.throws(() => compile(t));
});
test("Piecewise editor round-trips nested commas and refuses malformed or circular inputs without changing Y1", () => {
  const session = newSession();
  const text = "piecewise(max(x,1),x≤1,piecewise(1,x<4,3),x<5,9)";
  assert.equal(buildPieces(session, 0, pieceFields(text)), text);
  const before = exportMemory(session);
  for (const [expr, condition, otherwise] of [
    ["x", " ", ""],
    ["Y1(x)", "x>0", ""],
    ["x,2", "1", ""],
    ["2", "x<3", "x,2"],
    ["bad(", "1", ""],
  ]) {
    assert.throws(() =>
      buildPieces(session, 0, {
        rows: [[expr, condition]],
        fallback: otherwise,
      }),
    );
  }
  assert.equal(exportMemory(session), before);
});
test("Relation metadata survives saved memory and does not alter the underlying y value", () => {
  const s = newSession();
  for (const relation of relations) {
    s.graphs.Func.entries[0].relation = relation;
    const [line] = buildSeries(readMemory(exportMemory(s)));
    assert.equal(line.relation, relation);
    assert.equal(line.fn(3), 5);
  }
  s.graphs.Func.entries[0].relation = "javascript:0";
  assert.throws(() => readMemory(exportMemory(s)));
  delete s.graphs.Func.entries[0].relation;
  assert.equal(buildSeries(readMemory(exportMemory(s)))[0].relation, "=");
  s.graphs.Seq.entries[0].relation = "<";
  assert.throws(() => readMemory(exportMemory(s)));
});
test("Graph imports stage complete function and parametric banks before replacing the view", () => {
  const s = newSession();
  const func = s.graphs.Func,
    param = s.graphs.Param;
  const before = exportMemory(s);
  for (const args of [
    ["Func", ["1", "sqrt("]],
    ["Func", ["Y1(x)"]],
    ["Param", [["sin(t)"]], [0, 5, 1]],
    ["Param", [["1", "t"]], [0, 1, 0]],
    ["Func", ["2x"], null, [0, 0, 1, 2]],
  ])
    assert.throws(() => installPlots(s, ...args));
  assert.equal(exportMemory(s), before);
  assert.equal(s.previousGraphs, undefined);
  installPlots(s, "Func", ["x^2", "3x"], null, [-5, 5, -10, 10]);
  assert.deepEqual(
    buildSeries(s).map((c) => c.fn(2)),
    [4, 6],
  );
  assert.equal(s.graphs.Func.view.bounds.ymax, 10);
  installPlots(s, "Func", ["x+1"]);
  assert.equal(s.previousGraphs.Func, func);
  installPlots(s, "Param", [["cos(t)", "sin(t)"]], [0, 2 * Math.PI, 0.02]);
  assert.equal(s.previousGraphs.Param, param);
  assert.deepEqual(buildSeries(s)[0].param(0), { x: 1, y: 0 });
  assert.equal(s.previousGraphs.Func, func);
});
test("118 unique elements occupy distinct positions and use tabulated weights only when defined", () => {
  assert.equal(elements.length, 118);
  assert.equal(new Set(elements.map((e) => e.symbol)).size, 118);
  assert.equal(
    new Set(elements.map((e) => [e.row, e.column].join(","))).size,
    118,
  );
  assert.equal(elements.filter((e) => e.weight).length, 84);
  assert.deepEqual(
    elements.filter((e) => e.group === 18).map((e) => e.symbol),
    ["He", "Ne", "Ar", "Kr", "Xe", "Rn", "Og"],
  );
  for (const e of elements) {
    assert.equal(findElements(e.symbol.toLowerCase())[0], e);
    assert.equal(findElements(e.name)[0], e);
    assert.equal(findElements(String(e.z))[0], e);
    if (e.weight) {
      assert.ok(Number(e.weight) > 0 && Number(e.uncertainty) > 0);
      assert.equal(formulaMass(e.symbol).total, +e.weight);
    } else assert.throws(() => formulaMass(e.symbol), /No standard/);
  }
  assert.equal(findElements("aluminum")[0].symbol, "Al");
  assert.equal(findElements("007")[0].symbol, "N");
  assert.equal(findElements("Foo").length, 0);
});
test("Molar masses retain subscript counts, hydrate coefficients, and nested groups with a bounded grammar", () => {
  for (const [text, expected] of [
    ["H₂O", 18.015],
    ["Ca(OH)2", 74.092],
    ["CuSO₄·5H₂O", 249.677],
    ["CO2", 44.009],
    ["Co", 58.933],
    ["C6H12O6", 180.156],
  ]) {
    const result = formulaMass(text);
    assert.ok(Math.abs(result.total - expected) < 1e-7, text);
    assert.ok(
      Math.abs(result.parts.reduce((sum, p) => sum + p.percent, 0) - 100) <
        1e-7,
    );
  }
  assert.deepEqual(
    formulaMass("K4[Fe(CN)6]").parts.map((p) => p.count),
    [4, 1, 6, 6],
  );
  for (const bad of [
    "H0",
    "H.2O",
    "co2",
    "H(Cl]",
    "2H2",
    "MeX",
    "Xx",
    "H+",
    "()",
    "H·",
    "H·0H",
    "H 2O",
    "O0003",
    "(H99999)99999",
    "(".repeat(9) + "H" + ")".repeat(9),
    "H".repeat(121),
  ])
    assert.throws(() => formulaMass(bad), bad);
});

test("Row operations work on copies and matrix columns round-trip to lists", () => {
  const source = [
    [1, 2],
    [3, 4],
  ];
  assert.deepEqual(rowOperation(source, "Swap rows", 1, 2), [
    [3, 4],
    [1, 2],
  ]);
  assert.deepEqual(rowOperation(source, "Multiply row", 2, null, -2), [
    [1, 2],
    [-6, -8],
  ]);
  assert.deepEqual(rowOperation(source, "Add scaled row", 1, 2, -3), [
    [1, 2],
    [0, -2],
  ]);
  assert.deepEqual(rowOperation(source, "Add rows", 2, 1), [
    [4, 6],
    [3, 4],
  ]);
  assert.deepEqual(
    columnsToMatrix([
      ["1", "3", ""],
      [2, 4],
    ]),
    source,
  );
  assert.deepEqual(matrixColumn(source, 2), [2, 4]);
  assert.throws(() => rowOperation(source, "Swap rows", 2, 2), /different/);
  assert.throws(() => rowOperation(source, "Multiply row", 2, 1, 1e308));
  assert.throws(() => matrixColumn(source, 0));
  assert.throws(() => columnsToMatrix([Array(21).fill(1)]));
  assert.throws(() => columnsToMatrix([[2, 3], [7]]));
  assert.deepEqual(source, [
    [1, 2],
    [3, 4],
  ]);
});
test("The selected unknown can change independently of stored variables, scientific notation and nested comparisons", () => {
  const s = newSession();
  s.variables = { x: 7, r: 5 };
  for (const [text, unknown, known, target] of [
    ["V=I×R", "r", { v: "12", i: "2" }, 6],
    ["V=I×R", "i", { v: "12", r: "6" }, 2],
    ["V=I×R", "v", { i: "2" }, 10],
    ["X=Y+2", "y", {}, 5],
    ["1e-3A=0.004", "a", {}, 4],
    ["piecewise(θ²,θ<=0,θ)=1", "theta", {}, 1],
  ]) {
    const { fn, difference } = solveContext(s, text, unknown, known);
    assert.ok(Math.abs(fn(target)) < 1e-12, text);
    assert.ok(
      zeros(fn, -15, 15).some((v) => Math.abs(v - target) < 1e-6),
      text,
    );
    assert.ok(
      Math.abs(compile(difference(), { comparison: true })(target)) < 1e-12,
      text,
    );
  }
  assert.deepEqual(s.variables, { x: 7, r: 5 });
  assert.deepEqual(solverLetters("1e-3*A+Y1(Q)+sin(θ)+atan2(V,7)"), [
    "a",
    "q",
    "theta",
    "v",
  ]);
  assert.throws(() => solveContext(s, "A=B", "a", {}), /Enter a number/);
  assert.throws(() => solveContext(s, "A=2", "b", {}), /Solve for/);
});
test("Named lists, custom graph format and a saved window load as checked calculator data", () => {
  const s = newSession();
  s.listNames[0] = "HEIGHT";
  evaluate("{1,4,6}→∟height", s);
  assert.equal(evaluate("sum(∟HEIGHT)", s), 11);
  assert.throws(() => evaluate("mean(∟OTHER)", s), /Name a list/);
  const g = s.graphs.Func;
  g.view.savedWindow = frame(-11, 8, -9, 10);
  g.view.plotFormat = {
    style: "Thick",
    axes: true,
    grid: "Lines",
    numbers: true,
    gridColor: 14,
    axesColor: 0,
    shading: "Intersection",
  };
  Object.assign(g.entries[0], { relation: "≤", color: 7, style: "Dashed" });
  const memory = exportMemory(s);
  const loaded = readMemory(memory);
  assert.deepEqual(loaded.graphs.Func.view, g.view);
  assert.deepEqual(loaded.graphs.Func.entries, g.entries);
  assert.equal(evaluate("sum(∟HEIGHT)", loaded), 11);
  for (const mutate of [
    (doc) => (doc.entries[0].color = 15),
    (doc) => (doc.entries[0].style = "url(x)"),
    (doc) => (doc.plotFormat.gridColor = -1),
    (doc) => (doc.savedWindow.xmin = 10),
    (doc) => (doc.plotFormat.style = "undefined"),
    (doc) => (doc.plotFormat.axes = 0),
  ]) {
    const doc = JSON.parse(memory);
    mutate(doc.graphs.Func);
    assert.throws(() => readMemory(JSON.stringify(doc)));
  }
});
