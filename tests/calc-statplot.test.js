import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { mountData } from "../src/calc/data.js";
import { rowsFor } from "../src/calc/data-stats.js";
import {
  normalScores,
  newStatPlots,
  plotNames,
  validateStatPlots,
} from "../src/calc/data-plot.js";
import { newSession, exportMemory, readMemory } from "../src/calc/session.js";

function close(actual, expected) {
  assert.ok(
    Math.abs(actual - expected) < 1e-12,
    actual + " versus " + expected,
  );
}

// Independent Python reference using statistics.NormalDist().inv_cdf((i+.5)/n).
// Plotting positions follow David Rose, Applications of Normal Quantile Plots,
// https://apstatsmonkey.com/StatsMonkey/ReadBestPractice_files/Rose_Applications%20of%20Normal%20Quantile%20Plots%20Slides.pdf#page=2
test("Normal probability uses ordered midpoint quantiles, ties, frequencies and both axis directions", () => {
  const rows = rowsFor([5, 2, 0, 2, 6], undefined, [1, 2, 0, 1, 1]);
  const before = structuredClone(rows);
  const points = normalScores(rows),
    swapped = normalScores(rows, "Y");
  assert.deepEqual(rows, before);
  assert.deepEqual(
    points.map((p) => p.x),
    [2, 2, 2, 5, 6],
  );
  assert.deepEqual(
    points.map((p) => p.index),
    [1, 1, 3, 0, 4],
  );
  const ref = [
    -1.2815515655446006, -0.5244005127080408, 0, 0.5244005127080407,
    1.2815515655446006,
  ];
  points.forEach((p, i) => {
    assert.equal(p.rank, i + 1);
    close(p.y, ref[i]);
    assert.deepEqual(swapped[i], { ...p, x: p.y, y: p.x });
  });
});
test("Normal probability bounds work before expanding frequency counts", () => {
  const points = normalScores(rowsFor([4], undefined, [999]));
  assert.equal(points.length, 999);
  close(points[0].y, -3.290245237308716);
  close(points[1].y, -2.9674303617294098);
  close(points.at(-1).y, 3.290245237308691);
  assert.equal(points[0].y, -points.at(-1).y);
  assert.equal(points[499].y, 0);
  for (const w of [1, 1000, 1e9])
    assert.throws(() => normalScores(rowsFor([4], undefined, [w])), /2 to 999/);
  assert.throws(() => normalScores([{ x: 1, w: 1.1 }]), /frequency/);
  assert.throws(() => normalScores([], "Z"), /axis/);
});
test("All six plot styles and three definitions round-trip. Invalid settings are rejected", () => {
  assert.equal(plotNames.length, 6);
  const original = newStatPlots();
  const { plots } = original;
  for (const plot of plotNames) {
    plots[1].plot = plot;
    const stored = validateStatPlots(original);
    assert.deepEqual(stored, original);
    assert.notEqual(stored.plots[1], plots[1]);
    assert.equal(plots[0].plot, "Scatter");
  }
  for (const override of [
    { index: 3 },
    { index: -1 },
    { index: "1" },
    { plots: [] },
    { plots: Array(3) },
    { plots: null },
  ]) {
    assert.throws(
      () => validateStatPlots({ ...original, ...override }),
      /Stat Plot/,
    );
  }
  for (const override of [
    { x: "L0" },
    { y: "Height" },
    { freq: "L7" },
    { plot: "Line" },
    { axis: "y" },
    { bins: "0" },
    { bins: "61" },
    { bins: 6 },
    { overlay: "unknown" },
  ]) {
    assert.throws(
      () =>
        validateStatPlots({
          index: 1,
          plots: [...plots.slice(0, 2), { ...plots[2], ...override }],
        }),
      /Stat Plot/,
    );
  }
});

function setup(t) {
  const { window } = new JSDOM("<main></main>"),
    doc = window.document;
  const prior = globalThis.document;
  globalThis.document = doc;
  const state = newSession();
  let panel;
  t.after(() => {
    panel?.dispose();
    window.close();
    if (prior) globalThis.document = prior;
    else delete globalThis.document;
  });
  function open(mode) {
    panel?.dispose();
    panel = mountData(doc.querySelector("main"), {
      mode,
      state,
      open,
      button(parent, label, fn, cls = "") {
        const b = doc.createElement("button");
        b.textContent = label;
        b.onclick = fn;
        b.className = cls;
        parent.append(b);
        return b;
      },
    });
    return panel;
  }
  function click(label) {
    const b = [...doc.querySelectorAll("button")].find(
      (b) => b.textContent === label || b.getAttribute("aria-label") === label,
    );
    assert.ok(b, label);
    b.click();
  }
  function field(label, value) {
    const node =
      doc.querySelector('[aria-label="' + label + '"]') ??
      [...doc.querySelectorAll("label")]
        .find((l) => l.firstChild.textContent === label)
        ?.querySelector("input");
    assert.ok(node, label);
    if (value !== undefined) {
      node.value = value;
      if (node.tagName === "INPUT") node.oninput();
      else node.onchange();
    }
    return node;
  }
  return { doc, state, open, click, field };
}
test("The selected slot retains its own source lists, histogram bins, overlay and axis after saving memory", (t) => {
  const { state, doc, open, click, field } = setup(t);
  open("List");
  click("Load sample");
  click("Stat plots");
  field("Type", "Normal probability");
  field("Frequency", "L3");
  field("Data axis", "Y");
  assert.equal(doc.querySelectorAll(".cd-plot circle").length, 11);
  assert.match(
    doc.querySelector(".cd-readout").textContent,
    /Rank 1 · #1  \(-1\.64485/,
  );
  click("Previous point");
  assert.match(doc.querySelector(".cd-readout").textContent, /Rank 10 · #6/);
  click("Plot 2");
  field("Type", "Histogram");
  field("X list", "L2");
  field("Bins", "61");
  click("Draw plot");
  assert.match(doc.querySelector(".cd-error").textContent, /60/);
  assert.equal(state.statPlots.plots[1].bins, "6");
  field("Bins", "3");
  click("Draw plot");
  assert.equal(doc.querySelectorAll(".cd-plot rect").length, 3);
  click("Plot 3");
  click("Statistics");
  assert.equal(field("X list").value, "L1");
  assert.equal(field("Frequency").value, "None");
  field("Calculation", "LinReg(a+bx)");
  click("Calculate");
  click("Plot with data");
  assert.equal(field("Overlay").value, "LinReg(a+bx)");
  assert.ok(doc.querySelector(".cd-plot polyline"));
  assert.equal(
    doc.querySelector('[aria-pressed="true"]').textContent,
    "Plot 3",
  );
  const memory = readMemory(exportMemory(state));
  assert.deepEqual(memory.statPlots, state.statPlots);
  assert.equal(memory.statPlots.index, 2);
  click("Plot 1");
  assert.equal(field("Data axis").value, "Y");
  assert.equal(field("Frequency").value, "L3");
  click("Plot 2");
  assert.equal(field("Bins").value, "3");
  assert.equal(field("X list").value, "L2");
});
test("List aliases are optional, unique, case-normalized and leave the original L1–L6 values intact", (t) => {
  const { state, doc, open, click, field } = setup(t);
  open("List");
  click("Load sample");
  const original = structuredClone(state.lists);
  const input = field("List name", "height");
  input.focus();
  input.dispatchEvent(
    new doc.defaultView.KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
    }),
  );
  assert.equal(state.listNames[0], "HEIGHT");
  assert.equal(doc.querySelector(".cd-alias").textContent, "HEIGHT");
  field("List to name", "L2");
  for (const name of ["height", "L6", "1NUM", "Å", "A-BC", "LONGER888"]) {
    field("List name", name);
    click("Save name");
    assert.ok(doc.querySelector(".cd-error"));
    assert.equal(state.listNames[1], "");
  }
  field("List name", "WEIGHT2");
  click("Save name");
  assert.deepEqual(readMemory(exportMemory(state)).listNames, state.listNames);
  click("Statistics");
  const label = field("X list").selectedOptions[0];
  assert.equal(label.textContent, "L1 · HEIGHT");
  assert.equal(label.value, "L1");
  click("List editor");
  field("List to name", "L1");
  click("Remove name");
  assert.equal(state.listNames[0], "");
  assert.equal(state.listNames[1], "WEIGHT2");
  assert.deepEqual(state.lists, original);
});

test("Opening the name editor follows the selected cell without resetting a subsequent destination", async (t) => {
  const { doc, state, open, field, click } = setup(t);
  open("List");
  field("L3 row 2").focus();
  const summary = [...doc.querySelectorAll("summary")].find(
    (s) => s.textContent === "Name a list",
  );
  const settled = new Promise((resolve) =>
    summary.parentElement.addEventListener("toggle", resolve, { once: true }),
  );
  summary.click();
  assert.equal(field("List to name").value, "L3");
  field("List to name", "L4");
  field("List name", "mass");
  await settled;
  assert.equal(field("List to name").value, "L4");
  click("Save name");
  assert.deepEqual(state.listNames, ["", "", "", "MASS", "", ""]);
});
