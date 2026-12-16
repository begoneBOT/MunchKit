import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./helpers.js";

function calculator(t) {
  const { q, open, action } = app(t);
  open("MunchCalc");
  const keys = (...names) => {
    for (const key of names) q('.ck[data-key="' + key + '"]').click();
  };
  return { q, keys, action };
}

test("Units stays open when the angle setting changes and goes back to Apps", async (t) => {
  const { q, keys, action } = calculator(t);
  keys("Apps", "4");
  assert.equal(q(".calc").dataset.mode, "Units");
  q(".calc-angle").click();
  assert.equal(q(".ca-title").textContent, "Units");
  await action("Convert");
  assert.match(q(".ca-value").textContent, /1\.8288/);
  await action("‹ Apps");
  assert.equal(q(".calc").dataset.mode, "Apps");
});

test("Clearing memory removes the displayed answer and the stored value, keeping history", async (t) => {
  const { q, keys, action } = calculator(t);
  keys("7", "Enter", "2nd", "+");
  await action("Clear variables");
  keys("Clear");
  assert.equal(q(".calc-answer").textContent, "");
  assert.match(q(".calc-history").textContent, /7/);
  keys("ON");
  assert.equal(q(".calc-answer").textContent, "");
  keys("Clear", "2nd", "(−)", "Enter");
  assert.equal(q(".calc-answer").textContent, "0");
});

test("An open calculator app reads the cleared Ans and keeps the program source", async (t) => {
  const { q, keys, action } = calculator(t);
  keys("9", "Enter", "Prgm");
  const code = q(".ca-code");
  code.value = "Disp Ans";
  code.oninput();
  keys("2nd", "+");
  await action("Clear variables");
  keys("Clear");
  assert.equal(q(".ca-code").value, "Disp Ans");
  await action("Run");
  assert.equal(q(".ca-console").textContent.trim(), "0");
});
