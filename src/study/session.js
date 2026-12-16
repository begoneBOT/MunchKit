import { readRecovery } from "./recovery.js";
import { nextReview } from "./review.js";
import Papa from "papaparse";
import {
  playable,
  startRound,
  grade,
  missed,
  MAX_CARDS,
  MAX_IMAGES,
  isColumnHeading,
  parsePairs,
  readDeck,
  parseStudyJSON,
  MAX_DECK_CHARS,
} from "./engine.js";

export { playable };
export const modes = {
  flip: "Flashcards",
  write: "Written",
  choice: "Multiple choice",
};
export const sample = [
  ["Which data structure uses first in, first out?", "Queue"],
  ["Which data structure uses last in, first out?", "Stack"],
  ["How many bits make a byte?", "8"],
  ["What is the decimal value of binary 1010?", "10"],
  ["Which search halves a sorted list each step?", "Binary search"],
  ["What does CPU stand for?", "Central processing unit"],
].map(([front, back]) => ({ front, back }));

export function deckOf(cards, title = "My study set") {
  return { title, cards, round: null, firstMisses: null };
}
export function start(deck, options, retry = false) {
  if (!playable(deck.cards, options.reverse)[options.mode])
    throw Error("Choose a mode available for these cards.");
  const indices = retry ? missed(deck.round) : undefined;
  const round = startRound(deck.cards, { ...options, indices });
  if (!retry) {
    deck.firstMisses = null;
    delete deck.reviewOn;
  }
  deck.round = round;
}
export function reviewFirst(deck) {
  if (!done(deck) || !deck.firstMisses?.length)
    throw Error("Finish the round first.");
  deck.round = startRound(deck.cards, {
    mode: deck.round.mode,
    reverse: deck.round.reverse,
    indices: deck.firstMisses,
  });
}
export function answer(deck, correct) {
  grade(deck.round, correct);
  delete deck.round.pendingAnswer;
  if (!done(deck)) return;
  if (!deck.firstMisses) {
    deck.firstMisses = missed(deck.round);
    if (deck.firstMisses.length) deck.reviewOn = nextReview();
  } else if (
    deck.firstMisses.length &&
    deck.round.order.length === deck.firstMisses.length &&
    (!deck.reviewOn || deck.reviewOn < nextReview())
  ) {
    // Early retries never cancel tomorrow's check.
    if (missed(deck.round).length) deck.reviewOn = nextReview();
    else delete deck.reviewOn;
  }
}
export const done = (deck) =>
  !!deck.round && deck.round.order.length === deck.round.answers.length;
export function score(deck) {
  const remaining = missed(deck.round);
  return {
    first: deck.cards.length - deck.firstMisses.length,
    recovered: deck.firstMisses.length - remaining.length,
    remaining,
  };
}
export function retryFile(deck) {
  return deckOf(
    deck.firstMisses.map((i) => deck.cards[i]),
    deck.title.slice(0, 105) + " · Retry",
  );
}
export function retryCSV(deck) {
  const cards = retryFile(deck).cards;
  if (cards.some((c) => c.frontImage || c.backImage))
    throw Error("Choose the study file to keep images.");
  const rows = cards.map((c) => [c.front, c.back]);
  // Quizlet allows a literal Term / Definition card. An explicit heading
  // prevents our CSV reader from dropping that first question on reimport.
  if (rows.length && isColumnHeading(...rows[0]))
    rows.unshift(["Question", "Answer"]);
  return Papa.unparse(rows, { quotes: true, escapeFormulae: true });
}
export async function loadStudyFile(file) {
  const backup = /\.json$/i.test(file.name);
  // 500 cards × 2 sides × 4,000 UTF-16 units can require 12,000,000
  // UTF-8 bytes plus CSV separators. parsePairs still validates every row.
  if (file.size > (backup ? MAX_DECK_CHARS : 12 * 1024 ** 2))
    throw Error("That file is too large. Try a smaller set.");
  const text = await file.text();
  if (backup) {
    const data = parseStudyJSON(text);
    return data?.format === "munchkit-recovery"
      ? { recovery: readRecovery(data) }
      : readDeck(data);
  }
  return deckOf(
    parsePairs(text),
    file.name
      .replace(/\.[^.]+$/, "")
      .slice(0, 120)
      .trim() || "My study set",
  );
}
export function edited(deck, index, card) {
  const cards = deck.cards.slice();
  if (!card) cards.splice(index, 1);
  else cards[index] = card;
  const next = deckOf(cards, deck.title);
  // Only this editor creates cards. Imports are validated by the engine.
  // Check lengths without serializing all previous screenshots on every edit.
  if (cards.length > MAX_CARDS) throw Error("Use up to 500 cards in one set.");
  const imageSize = cards.reduce(
    (total, item) =>
      total + (item.frontImage?.length || 0) + (item.backImage?.length || 0),
    0,
  );
  if (imageSize > MAX_IMAGES)
    throw Error(
      "Use up to 8 MiB of images. Crop a picture or start a second set.",
    );
  return next;
}
