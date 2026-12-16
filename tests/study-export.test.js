import assert from "node:assert/strict";
import test from "node:test";
import { parsePairs } from "../src/study/engine.js";
import { readExport } from "../src/study/import.js";
import {
  deckOf,
  start,
  answer,
  retryCSV,
  loadStudyFile,
} from "../src/study/session.js";

function missedFile(cards) {
  const deck = deckOf(cards);
  start(deck, { mode: "flip" });
  for (const _ of cards) answer(deck, false);
  return new File([retryCSV(deck)], "MunchRecall-missed.csv", {
    type: "text/csv",
  });
}

test("Missed CSV reimports a literal Quizlet heading as a card", async () => {
  for (const first of ["Term\tDefinition", "Front\tBack", "Question\tAnswer"]) {
    const cards = readExport(first + "\nLine 2\tOther");
    const file = missedFile(cards);
    assert.deepEqual((await loadStudyFile(file)).cards, cards);
    assert.deepEqual(parsePairs(await file.text()), cards);
  }
  assert.deepEqual(parsePairs("Term,Definition\nX,Y"), [
    { front: "X", back: "Y" },
  ]);
});

test("Missed CSV reloads valid UTF-8 text above 5 MiB within existing card limits", async () => {
  const cards = Array.from({ length: 225 }, () => ({
    front: "問".repeat(4000),
    back: "答".repeat(4000),
  }));
  const file = missedFile(cards);
  assert.ok(file.size > 5 * 1024 ** 2);
  const restored = await loadStudyFile(file);
  assert.equal(restored.cards.length, cards.length);
  assert.deepEqual(restored.cards.at(-1), cards.at(-1));
  await assert.rejects(
    loadStudyFile({ name: "invalid.csv", size: 13 * 1024 ** 2 }),
    /too large/,
  );
});
