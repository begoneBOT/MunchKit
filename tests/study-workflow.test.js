import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./helpers.js";
import { unpackDeck, packDeck, parsePairs } from "../src/study/engine.js";
import {
  deckOf,
  start,
  answer,
  score,
  retryFile,
  retryCSV,
  edited,
} from "../src/study/session.js";

test("A 40-card set keeps its original nine misses after six corrections", () => {
  const d = deckOf(
    Array.from({ length: 40 }, (_, i) => ({
      front: "Prompt " + i,
      back: String(i),
    })),
  );
  const options = { mode: "write", reverse: false };
  start(d, options);
  for (let i = 0; i < 40; i++) answer(d, i < 31);
  start(d, options, true);
  for (let i = 0; i < 9; i++) answer(d, i < 6);
  const saved = unpackDeck(packDeck(d));
  assert.deepEqual(score(saved), {
    first: 31,
    recovered: 6,
    remaining: [37, 38, 39],
  });
  assert.deepEqual(parsePairs(retryCSV(saved)), d.cards.slice(31));
  assert.deepEqual(retryFile(saved).cards, d.cards.slice(31));
  assert.equal(retryFile(saved).round, null);
  start(saved, options, true);
  assert.deepEqual(saved.round.order, [37, 38, 39]);
  const changed = edited(saved, 0, { front: "New", back: "Different" });
  assert.equal(changed.firstMisses, null);
  assert.equal(changed.round, null);
  assert.equal(saved.cards[0].front, "Prompt 0");
});

test("Bundled flashcards stay private, reopen and export the original misses", async (t) => {
  const { w, q, open, input, action, downloads } = app(t);
  open("MunchRecall");
  await input(
    "textarea",
    "<b>Example</b> :: FIRST_PRIVATE\nQ2 :: SECOND_PRIVATE",
  );
  await action("Create set");
  await action("Start studying");
  assert.equal(q(".sr-short").textContent, "<b>Example</b>");
  assert.equal(q(".sr-short b"), null);
  assert.ok(!q(".recall").textContent.includes("FIRST_PRIVATE"));
  await action("Show answer");
  await action("Missed it");
  q("#close").click();
  open("MunchRecall");
  await action("Resume");
  assert.equal(q(".sr-short").textContent, "Q2");
  await action("Show answer");
  await action("Got it");
  await action("Retry 1 missed");
  await action("Show answer");
  await action("Got it");
  await action("Save missed set");
  const result = unpackDeck(await downloads[0].blob.text());
  assert.equal(result.cards.length, 1);
  assert.equal(result.cards[0].back, "FIRST_PRIVATE");
  q("#close").click();
  q("#offline").click();
  assert.ok(!(await downloads[1].blob.text()).includes("FIRST_PRIVATE"));
  assert.ok(!JSON.stringify(w.localStorage).includes("PRIVATE"));
  assert.ok(!w.location.href.includes("PRIVATE"));
});

test("A long study session only renders the current question or ten editor rows", async (t) => {
  const { q, all, open, input, action } = app(t);
  open("MunchRecall");
  await input(
    "textarea",
    Array.from({ length: 500 }, (_, i) => "Term " + i + "\tMeaning " + i).join(
      "\n",
    ),
  );
  await action("Create set");
  await action("Edit cards");
  assert.equal(all(".sr-line").length, 10);
  await action("Next 10");
  assert.equal(q(".sr-line b").textContent, "Term 10");
  await action("‹ Study set");
  await action("Multiple choice");
  await action("Start studying");
  assert.equal(all(".sr-pick").length, 4);
  assert.equal(all(".sr-face").length, 1);
  assert.ok(all(".recall *").length < 55);
});

test("Late file reads cannot replace a new study session", async (t) => {
  const { q, open, action, files } = app(t);
  open("MunchRecall");
  await action("Open file");
  let resolveText;
  const wait = new Promise((resolve) => (resolveText = resolve));
  const picker = files({ name: "late.txt", size: 15, text: () => wait });
  const pending = picker.onchange();
  await action("Try 6 cards");
  resolveText("Stale :: Data");
  await pending;
  assert.equal(
    q(".recall input[type=text]").value,
    "Computer science · Basics",
  );
});

test("The written mode allows self-correction and records only the final grade", async (t) => {
  const { q, open, input, action, downloads } = app(t);
  open("MunchRecall");
  await input("textarea", "Capital of Japan :: Tokyo");
  await action("Create set");
  await action("Written");
  await action("Start studying");
  q(".recall input[type=text]").value = "東京";
  await action("Check answer");
  assert.equal(q(".sr-bad b").textContent, "Review this one");
  await action("Count as correct");
  await action("Save set");
  const session = await downloads[0].blob.text();
  assert.ok(!session.includes("東京"));
  assert.deepEqual(unpackDeck(session).round.answers, [true]);
});
