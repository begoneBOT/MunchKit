import assert from "node:assert/strict";
import test from "node:test";
import { app } from "./helpers.js";
import { packDeck, unpackDeck } from "../src/study/engine.js";
import {
  answer,
  deckOf,
  loadStudyFile,
  sample,
  start,
} from "../src/study/session.js";
import { packRecovery, readRecovery } from "../src/study/recovery.js";

test("A recovery file restores only the active set including its pending written answer", async () => {
  const deck = deckOf(sample.slice(0, 3), "Foundations");
  const prefs = { mode: "write", reverse: false, shuffle: false };
  start(deck, prefs);
  answer(deck, false);
  deck.round.pendingAnswer = "partial response";
  const state = {
    id: "browser-only",
    deck,
    prefs,
    subject: "Algorithms",
    otherNotes: "private-other-set",
  };
  const backup = packRecovery(state);
  const data = await backup.text();
  assert.ok(
    !data.includes("browser-only") && !data.includes("private-other-set"),
  );
  assert.throws(() => unpackDeck(data), /study file/);
  assert.ok(!packDeck(deck).includes("partial response"));
  const { recovery } = await loadStudyFile(new File([backup], "recovery.json"));
  assert.equal(recovery.deck.round.pendingAnswer, "partial response");
  assert.deepEqual(recovery.deck.round.answers, [false]);
  assert.deepEqual(recovery.prefs, prefs);
  assert.equal(recovery.subject, "Algorithms");
  assert.equal(recovery.id, undefined);
});
test("Incomplete cards and custom Quizlet separators survive without a completed deck", async () => {
  const state = {
    settings: {
      quizlet: true,
      side: "custom",
      sideText: " => ",
      row: "custom",
      rowText: "///",
    },
    draft: {
      index: 0,
      card: {
        front: "writing…",
        back: "",
        frontImage: "data:image/png;base64,AAAA",
      },
    },
    paste: "a => b///unfinished => ",
  };
  const parsed = JSON.parse(await packRecovery(state).text());
  const copy = readRecovery(parsed);
  for (const k of ["draft", "settings", "paste"])
    assert.deepEqual(copy[k], state[k]);
  parsed.progress.draft.card.backImage = "https://example.invalid/private.jpg";
  assert.throws(() => readRecovery(parsed), /valid/);
  delete parsed.progress.draft.card.backImage;
  parsed.progress.draft.index = 8;
  assert.throws(() => readRecovery(parsed), /valid/);
  assert.throws(
    () =>
      readRecovery({ format: "munchkit-recovery", version: 1, progress: {} }),
    /valid/,
  );
  assert.throws(() => packRecovery({}), /no unfinished/);
});
test("When storage is unavailable, an incomplete draft can be downloaded and restored in the UI", async (t) => {
  const { q, action, open, downloads, input, files } = app(t);
  open("MunchRecall");
  assert.equal(q(".sr-recovery button.primary").hidden, true);
  await input("textarea", "private partly written list");
  assert.equal(q(".sr-recovery button.secondary").hidden, false);
  await action("Download private recovery");
  const { blob, name } = downloads.at(-1);
  assert.equal(name, "MunchRecall-private.json");
  await input("textarea", "different draft");
  await action("New set");
  await action("Open file");
  await files(new File([blob], name)).onchange();
  assert.equal(q(".recall textarea").value, "private partly written list");
  assert.equal(q(".set-list").querySelectorAll(".set-link").length, 2);
  q("#close").click();
  q("#offline").click();
  const html = await downloads.at(-1).blob.text();
  assert.ok(
    !html.includes("private partly written list") &&
      !html.includes("different draft"),
  );
});
