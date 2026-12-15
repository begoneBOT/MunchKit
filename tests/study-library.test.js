import test from "node:test";
import assert from "node:assert/strict";
import { readExport } from "../src/study/import.js";
import { describe, metadata, restoreState } from "../src/study/storage.js";
import { app } from "./helpers.js";

test("Quizlet paste preserves literal headers, punctuation and multiline definitions", () => {
  assert.deepEqual(readExport("Term\tDefinition\r\n¿Qué?\twho, why; when\n"), [
    { front: "Term", back: "Definition" },
    { front: "¿Qué?", back: "who, why; when" },
  ]);
  assert.equal(readExport("a - 5-10;b - two", " - ", ";")[0].back, "5-10");
  assert.equal(
    readExport("a::line\ntwo||b::c", "::", "||")[0].back,
    "line\ntwo",
  );
  assert.equal(readExport("a\nb\n\nc\nd", "\n", "\n\n")[1].front, "c");
  assert.throws(() => readExport("bad\nrow"));
  assert.throws(() => readExport("a\tb\n".repeat(501)));
  assert.throws(() => readExport("a - b", "-", "-"));
});
test("Class and separators survive reload without putting card contents into the directory", () => {
  const input = {
    paste: "private#meaning",
    settings: { side: "custom", sideText: "#", quizlet: true },
    subject: "Math",
  };
  const restored = restoreState({ progress: metadata(input) });
  assert.deepEqual(restored.settings, input.settings);
  assert.equal(restored.subject, "Math");
  const item = describe("abc", restored);
  assert.equal(item.subject, "Math");
  assert.ok(!JSON.stringify(item).includes("private"));
});
test("In-memory fallback keeps the previous set and restores a new Quizlet draft", async (t) => {
  const { open, action, input, q, all } = app(t);
  open("MunchRecall");
  await action("Try 6 cards");
  await action("New set");
  await action("Quizlet");
  await input(".recall textarea", "a\t1\nb\t2");
  assert.equal(all(".import-preview>div").length, 2);
  await all(".set-link")[0].onclick();
  assert.match(q(".recall input[type=text]").value, /Computer science/);
  await all(".set-link")[1].onclick();
  await action("Import set");
  assert.equal(q(".sr-kicker").textContent, "2 cards");
});

test("A partial written answer is private to the browser and disappears after grading", async () => {
  const { sample, deckOf, start, answer } =
    await import("../src/study/session.js");
  const { packDeck, unpackDeck } = await import("../src/study/engine.js");
  const deck = deckOf(sample);
  start(deck, { mode: "write" });
  deck.round.pendingAnswer = "unfinished response";
  const stored = restoreState({
    progress: metadata({ deck, subject: "CS" }),
    cards: deck.cards,
  });
  assert.equal(stored.deck.round.pendingAnswer, "unfinished response");
  const backup = packDeck({ ...deck, subject: "CS" });
  assert.ok(!backup.includes("unfinished response"));
  assert.equal(unpackDeck(backup).subject, "CS");
  answer(stored.deck, false);
  assert.equal(stored.deck.round.pendingAnswer, undefined);
});
