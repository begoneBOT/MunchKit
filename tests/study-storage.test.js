import test from "node:test";
import assert from "node:assert/strict";
import {
  metadata,
  restoreState,
  writer,
  unavailable,
} from "../src/study/storage.js";
import {
  answer,
  deckOf,
  reviewFirst,
  sample,
  score,
  start,
} from "../src/study/session.js";
import { packDeck, unpackDeck } from "../src/study/engine.js";
import { nextReview } from "../src/study/review.js";

test("Each checkpoint keeps its own grade prefix without cloning pictures", () => {
  const deck = deckOf(sample.slice(0, 2));
  const prefs = { mode: "write", shuffle: false, reverse: true };
  start(deck, prefs);
  answer(deck, false);
  const progress = metadata({ deck, prefs });
  answer(deck, true);
  assert.ok(!("cards" in progress.deck));
  assert.equal(metadata({ paste: "" }), null);
  const restored = restoreState({ cards: deck.cards, progress });
  assert.deepEqual(restored.prefs, prefs);
  assert.deepEqual(restored.deck.round.answers, [false]);
  assert.equal(restored.deck.firstMisses, null);
  assert.equal(restored.deck.round.reverse, true);
  assert.throws(() => restoreState({ cards: [], progress }));
});

test("A draft keeps incomplete text and embedded images but cannot load remote images", () => {
  const draft = {
    index: 0,
    card: {
      front: " unfinished ",
      back: "",
      frontImage: "data:image/jpeg;base64,AAAA",
    },
  };
  const progress = metadata({ draft, paste: "one :: two" });
  const restored = restoreState({ progress });
  assert.deepEqual(restored.draft, draft);
  assert.equal(restored.paste, "one :: two");
  progress.draft.card.frontImage = "https://example.org/track.jpg";
  assert.throws(() => restoreState({ progress }));
});

test("A burst of edits commits the latest value before reporting success", async () => {
  const written = [],
    reports = [];
  let release;
  const block = new Promise((resolve) => (release = resolve));
  const save = writer(
    async ({ paste }) => {
      written.push(paste);
      await block;
    },
    (m) => reports.push(m),
  );
  const task = save({ paste: "a" });
  save({ paste: "ab" });
  save({ paste: "abc" });
  assert.ok(reports.every((m) => m === "Saving…"));
  release();
  await task;
  assert.deepEqual(written, ["a", "abc"]);
  assert.equal(reports.at(-1), "Saved in this browser");
});

test("Failed writes warn and subsequent successful writes recover", async () => {
  const reports = [];
  const save = writer(
    async ({ paste }) => {
      if (paste === "a") throw Error("quota");
    },
    (...args) => reports.push(args),
  );
  await save({ paste: "a" });
  assert.deepEqual(reports.at(-1), [unavailable, true]);
  await save({ paste: "b" });
  assert.deepEqual(reports.at(-1), ["Saved in this browser"]);
});

test("Tomorrow's review survives a perfect early retry and a JSON round trip", () => {
  const deck = deckOf(sample);
  start(deck, { mode: "flip" });
  for (const grade of [true, false, false, true, true, true])
    answer(deck, grade);
  reviewFirst(deck);
  answer(deck, true);
  answer(deck, true);
  const restored = unpackDeck(packDeck(deck));
  assert.equal(restored.reviewOn, nextReview());
  restored.reviewOn = "2000-01-01";
  reviewFirst(restored);
  assert.deepEqual(restored.round.order, [1, 2]);
  answer(restored, true);
  answer(restored, false);
  assert.equal(restored.reviewOn, nextReview());
  restored.reviewOn = "2000-01-01";
  reviewFirst(restored);
  answer(restored, true);
  answer(restored, true);
  assert.equal(restored.reviewOn, undefined);
  assert.deepEqual(score(restored), { first: 4, recovered: 2, remaining: [] });
  start(restored, { mode: "write" });
  assert.equal(restored.firstMisses, null);
  assert.equal(restored.reviewOn, undefined);
});
