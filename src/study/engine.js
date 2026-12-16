import { reviewLabel } from "./review.js";
import Papa from "papaparse";

export const MAX_CARDS = 500;
const MAX_SIDE = 4000;
const MiB = 1024 ** 2;
export const MAX_IMAGES = 8 * MiB;
// Includes room for JSON escaping and inline images. Enforce before parsing.
export const MAX_DECK_CHARS = 32 * MiB;
const modes = ["flip", "write", "choice"];

function check(condition, message) {
  if (!condition) throw Error(message);
}

// Detect delimiters in the first logical row, skipping quoted fields.
function delimiterFor(text) {
  let quoted = false,
    comma = false,
    colon = false,
    spaced = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    if (quoted) continue;
    if (c === "\n" || c === "\r") {
      if (comma || colon) break;
    } else if (c === "\t") return "\t";
    else if (c === ",") comma = true;
    else if (c === ":" && text[i + 1] === ":") {
      colon = true;
      spaced ||= text[i - 1] === " " && text[i + 2] === " ";
    }
  }
  return spaced || (colon && !comma) ? "::" : ",";
}

export function isColumnHeading(front, back) {
  return ["term,definition", "question,answer", "front,back"].includes(
    (front.trim() + "," + back.trim()).toLowerCase(),
  );
}

export function parsePairs(text) {
  check(
    typeof text === "string" && text.length <= 8 * MiB,
    "Use up to 8 MiB of text.",
  );
  const cards = [];
  let row = 0,
    header = false;
  Papa.parse(text.replace(/\r\n?/g, "\n"), {
    delimiter: delimiterFor(text),
    newline: "\n",
    fastMode: false,
    step({ data, errors }) {
      row++;
      check(!errors.length, "Check the quotation marks in row " + row + ".");
      if (data.length === 1 && !data[0].trim()) return;
      check(
        data.length === 2,
        "Use two columns in row " +
          row +
          ". Separate them with a tab, comma or ::.",
      );
      const [front, back] = data.map((value) => value.trim());
      if (!cards.length && !header && isColumnHeading(front, back)) {
        header = true;
        return;
      }
      check(front && back, "Fill in both sides of row " + row + ".");
      check(
        front.length <= MAX_SIDE && back.length <= MAX_SIDE,
        "Limit each side of row " + row + " to 4,000 characters.",
      );
      check(
        cards.length < MAX_CARDS,
        "Split your set into decks of up to 500 cards.",
      );
      cards.push({ front, back });
    },
  });
  check(cards.length, "Add a question and answer to begin.");
  return cards;
}

function shuffleInPlace(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function indicesFor(list, count) {
  check(
    Array.isArray(list) &&
      list.length <= count &&
      list.every((i) => Number.isInteger(i) && i >= 0 && i < count) &&
      new Set(list).size === list.length,
    "Check the saved card numbers.",
  );
  return list.slice();
}

export function startRound(
  cards,
  { mode = "flip", shuffle = false, reverse = false, indices } = {},
) {
  check(
    Array.isArray(cards) && cards.length > 0 && cards.length <= MAX_CARDS,
    "Use 1 to 500 cards.",
  );
  check(
    modes.includes(mode) && typeof reverse === "boolean",
    "Choose a valid study mode.",
  );
  const order =
    indices === undefined
      ? Array.from(cards.keys())
      : indicesFor(indices, cards.length);
  check(order.length, "No cards to review.");
  if (shuffle) shuffleInPlace(order);
  return { mode, reverse, order, answers: [] };
}

// Keep an ordered prefix of grades. No attempt text is needed to resume.
export function grade(state, correct) {
  check(state.answers.length < state.order.length, "This round is complete.");
  check(typeof correct === "boolean", "Choose whether the answer was correct.");
  state.answers.push(correct);
  return state;
}

export function missed(state) {
  return state.order.filter((_, i) => state.answers[i] === false);
}

function normalized(value) {
  return value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}
export function playable(cards, reverse = false) {
  // Only the question side can use an image in automatically graded modes.
  const side = reverse ? "front" : "back";
  const write = cards.every((c) => c[side].trim() && !c[side + "Image"]);
  const choice = write && cards.some((c) => !matches(c[side], cards[0][side]));
  return { flip: true, write, choice };
}
export function matches(input, answer) {
  return !!input.trim() && normalized(input) === normalized(answer);
}

export function choices(cards, index, reverse = false) {
  const side = reverse ? "front" : "back";
  const answer = cards[index][side];
  if (!answer.trim()) return [];
  const values = new Map([[normalized(answer), answer]]);
  for (const i of shuffleInPlace(Array.from(cards.keys()))) {
    const value = cards[i][side],
      key = normalized(value);
    if (key && !values.has(key)) values.set(key, value);
    if (values.size === 4) break;
  }
  return shuffleInPlace([...values.values()]);
}

// Reconstruct from known fields only. Never restore markup, external URLs or handlers.
export function validateDeck({
  title,
  cards,
  round = null,
  firstMisses = null,
  reviewOn,
  subject,
}) {
  check(
    typeof title === "string" && title.length <= 120,
    "Use a deck title up to 120 characters.",
  );
  check(
    Array.isArray(cards) && cards.length > 0 && cards.length <= MAX_CARDS,
    "Use 1 to 500 cards.",
  );
  let total = 0;
  const clean = cards.map((card, i) => {
    const item = {};
    for (const side of ["front", "back"]) {
      const value = card?.[side] ?? "";
      const image = card?.[side + "Image"] ?? "";
      check(
        typeof value === "string" &&
          value.length <= MAX_SIDE &&
          (value.trim() || image),
        "Check the " + side + " of card " + (i + 1) + ".",
      );
      item[side] = value;
      if (image === "") continue;
      check(
        typeof image === "string" && image.length <= 2 * MiB,
        "Use images under 2 MiB each.",
      );
      total += image.length;
      check(total <= MAX_IMAGES, "Use up to 8 MiB of images per deck.");
      check(
        /^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) &&
          (image.length - image.indexOf(",") - 1) % 4 === 0,
        "Use embedded PNG or JPEG images.",
      );
      item[side + "Image"] = image;
    }
    return item;
  });
  let progress = null;
  const initial =
    firstMisses === null ? null : indicesFor(firstMisses, clean.length);
  const mismatch = "The saved scores do not match this deck.";
  if (round !== null) {
    const { mode, reverse, order, answers } = round;
    check(
      modes.includes(mode) &&
        typeof reverse === "boolean" &&
        Array.isArray(order),
      "Check the saved study mode.",
    );
    progress = startRound(clean, { mode, reverse, indices: order });
    check(
      playable(clean, reverse)[mode],
      "This deck cannot use the saved study mode.",
    );
    check(
      Array.isArray(answers) &&
        answers.length <= order.length &&
        answers.every((a) => typeof a === "boolean"),
      "Check the saved answers.",
    );
    progress.answers = answers.slice();
    // A retry may only use first-round misses. The first round itself
    // contains every card and records its misses as soon as it finishes.
    const done = answers.length === order.length;
    if (!initial) {
      check(!done && order.length === clean.length, mismatch);
    } else if (order.length === clean.length && initial.length < clean.length) {
      const wrong = new Set(missed(progress));
      check(
        done &&
          initial.length === wrong.size &&
          initial.every((i) => wrong.has(i)),
        mismatch,
      );
    } else {
      const allowed = new Set(initial);
      check(
        order.every((i) => allowed.has(i)),
        mismatch,
      );
    }
  } else {
    check(!initial, mismatch);
  }
  return {
    title,
    cards: clean,
    round: progress,
    firstMisses: initial,
    ...(typeof subject === "string" && subject.trim()
      ? { subject: subject.trim().slice(0, 80) }
      : {}),
    ...(initial?.length && reviewLabel(reviewOn) ? { reviewOn } : {}),
  };
}

export function packDeck(deck) {
  return JSON.stringify({
    format: "munchkit-study",
    version: 1,
    ...validateDeck(deck),
  });
}
export function parseStudyJSON(text) {
  check(
    typeof text === "string" && text.length <= MAX_DECK_CHARS,
    "Choose a smaller study file.",
  );
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw Error("Choose a valid MunchKit study file.");
  }
  return data;
}
export function readDeck(data) {
  check(
    data?.format === "munchkit-study" && data.version === 1,
    "Choose a MunchKit study file (version 1).",
  );
  return validateDeck(data);
}
export function unpackDeck(text) {
  return readDeck(parseStudyJSON(text));
}
