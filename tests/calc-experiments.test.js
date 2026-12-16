import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import {
  experiment,
  simulate,
  mountExperiments,
} from "../src/calc/experiments.js";

const close = (x, y) =>
  assert.ok(Math.abs(x - y) < 1e-12, x + " expected " + y);
const check = (dist, expected) => {
  assert.equal(dist.length, expected.length);
  dist.forEach((x, i) => close(x, expected[i]));
};
const dice = experiment({ mode: "Dice", count: 2, sides: 6 });
test("Coin flips, convolved dice and weighted sectors have exact reference distributions", () => {
  const coin = experiment({ mode: "Coins", count: 3, p: 0.25 });
  check(coin.probabilities, [27 / 64, 27 / 64, 9 / 64, 1 / 64]);
  check(
    dice.probabilities,
    [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1].map((k) => k / 36),
  );
  const wheel = experiment({ mode: "Spinner", weights: "1,2,3,4" });
  check(wheel.probabilities, [0.1, 0.2, 0.3, 0.4]);
  assert.deepEqual(
    [0, 0.11, 0.32, 0.68].map((v) => wheel.draw(() => v)),
    [1, 2, 3, 4],
  );
  assert.deepEqual(simulate(coin, 3, [], () => 0.05).outcomes, [3, 3, 3]);
  assert.deepEqual(simulate(coin, 2, [], () => 0.5).outcomes, [0, 0]);
});
test("Card hands distinguish hypergeometric counts from draws with replacement", () => {
  const settings = { mode: "Cards", count: 2, matches: "Aces", replace: false };
  const hand = experiment(settings);
  check(
    hand.probabilities,
    [48 * 47, 2 * 4 * 48, 4 * 3].map((n) => n / (52 * 51)),
  );
  check(experiment({ ...settings, replace: true }).probabilities, [
    144 / 169,
    24 / 169,
    1 / 169,
  ]);
  const eight = experiment({ ...settings, count: 8 });
  assert.equal(
    eight.draw(() => 0),
    4,
  );
  assert.deepEqual(eight.probabilities.slice(5), [0, 0, 0, 0]);
  close(
    eight.probabilities.reduce((s, p, k) => s + k * p, 0),
    8 / 13,
  );
});
test("Replaying all 36 die pairs verifies the draw function, tally and append semantics", () => {
  const stream = [];
  for (let a = 0; a < 6; a++)
    for (let b = 0; b < 6; b++) stream.push((a + 0.5) / 6, (b + 0.5) / 6);
  const first = simulate(dice, 10, [], () => stream.shift());
  const merged = simulate(dice, 26, first.outcomes, () => stream.shift());
  assert.equal(first.outcomes.length, 10);
  assert.equal(merged.mean, 7);
  check(merged.frequencies, [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1]);
  assert.throws(() => simulate(dice, 10000, merged.outcomes));
  assert.throws(() => simulate(dice, -1));
  assert.throws(() => simulate(dice, 1.5));
  for (const args of [
    { mode: "Coins", p: 1.1, count: 1 },
    { mode: "Dice", count: 4, sides: 6 },
    { mode: "Spinner", weights: "1,0" },
    { mode: "Cards", count: 3, matches: "unknown" },
  ])
    assert.throws(() => experiment(args));
});
test("Simulator preserves per-mode runs, exports full trials and explicitly limits list transfers", async (t) => {
  const { window } = new JSDOM("<main/>"),
    doc = window.document,
    prior = globalThis.document;
  globalThis.document = doc;
  t.after(() => {
    window.close();
    if (prior) globalThis.document = prior;
    else delete globalThis.document;
  });
  const state = { lists: Array.from({ length: 6 }, () => []) };
  let csv;
  const panel = mountExperiments(doc.querySelector("main"), {
    state,
    button(parent, label, fn, cls) {
      const b = doc.createElement("button");
      b.textContent = label;
      b.onclick = fn;
      b.className = cls || "";
      parent.append(b);
      return b;
    },
    download: (_name, blob) => (csv = blob),
    setList: (i, v) => (state.lists[i] = v),
  });
  const btn = (text) =>
    [...doc.querySelectorAll("button")].find((b) =>
      b.textContent.startsWith(text),
    );
  const inputs = doc.querySelectorAll("input");
  inputs[0].value = "1000";
  inputs[0].oninput();
  inputs[2].value = "1";
  inputs[2].oninput();
  panel.press("Enter");
  btn("Add trials").click();
  btn("Trials CSV").click();
  const rows = (await csv.text()).trim().split("\r\n");
  assert.equal(rows.length, 2001);
  assert.equal(rows.at(-1), "2000,1");
  btn("Save to L1").click();
  assert.deepEqual(state.lists[0], Array(999).fill(1));
  btn("Dice").click();
  btn("Coins").click();
  assert.equal(state.experimentUI.settings.Coins.result.outcomes.length, 2000);
  btn("Reset").click();
  assert.equal(state.experimentUI.settings.Coins.result, null);
  panel.dispose();
});
