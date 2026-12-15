import test from "node:test";
import assert from "node:assert/strict";
import { countText } from "../src/words.js";
import { app } from "./helpers.js";

test("Counter distinguishes symbols, letters, digits and whitespace across scripts", () => {
  const s = countText("Hi, 42!\r\n\r\n東京\t🌏$!");
  assert.equal(s.lines, 3);
  assert.equal(s.words, 4);
  assert.equal(s.paragraphs, 2);
  assert.equal(s.spaces, 1);
  assert.equal(s.whitespace, 6);
  assert.equal(s.letters, 4);
  assert.equal(s.digits, 2);
  assert.equal(s.special, 5);
  assert.deepEqual(s.symbols[0], ["!", 2]);
  assert.equal(s.nonSpace, 11);
  assert.equal(countText("Hello. How are you? Fine!").sentences, 3);
  assert.equal(countText(" \n  ").paragraphs, 0);
  assert.equal(countText("a ".repeat(221)).minutes, 2);
});

test("Selecting text scopes the report and Clear resets the whole counter", async (t) => {
  const { open, input, q, result, action } = app(t);
  open("Word counter");
  await input("textarea", "First second 😀!");
  const area = q("#work textarea");
  area.setSelectionRange(0, 5);
  area.onselect();
  assert.match(result(), /^1 word\n5 characters/);
  assert.equal(q(".words-breakdown").textContent, "");
  await action("Clear");
  assert.equal(area.value, "");
  assert.match(result(), /^0 words/);
});
