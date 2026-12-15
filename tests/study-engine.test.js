import test from "node:test";
import assert from "node:assert/strict";
import {
  parsePairs,
  startRound,
  grade,
  missed,
  matches,
  choices,
  playable,
  packDeck,
  unpackDeck,
} from "../src/study/engine.js";

const cards = parsePairs(
  "A :: Alpha\nB :: Beta\nC :: Gamma\nD :: Delta\nE :: Epsilon",
);

test("Import two-column decks, quoted cells, optional headers and mixed line endings", () => {
  assert.deepEqual(
    parsePairs(
      '\ufeffQuestion,Answer\r\n"One, two","A ""quote""\nand line"\r東京,Tokyo\n',
    ),
    [
      { front: "One, two", back: 'A "quote"\nand line' },
      { front: "東京", back: "Tokyo" },
    ],
  );
  assert.deepEqual(parsePairs("Term\tDefinition\r\nfirst\tx, y\n\nsecond\t0"), [
    { front: "first", back: "x, y" },
    { front: "second", back: "0" },
  ]);
  assert.deepEqual(
    parsePairs("front :: back\n A :: Alpha\nB :: Beta "),
    cards.slice(0, 2),
  );
  assert.deepEqual(parsePairs("1, 2 :: one, two"), [
    { front: "1, 2", back: "one, two" },
  ]);
});

test("Reject incomplete, malformed and over-limit imports before returning any cards", () => {
  for (const invalid of [
    "",
    "term,definition",
    "A,B\nbroken",
    "A,B\nx,",
    "A,B,C",
    "x\t\ny\tz",
    'a,"missing quote',
    "a :: b :: c",
    "a," + "z".repeat(4001),
    "a,b\n".repeat(501),
  ])
    assert.throws(() => parsePairs(invalid));
  assert.equal(parsePairs("a,b\n".repeat(500)).length, 500);
  assert.throws(() => parsePairs("abc,def\nbad"), /row 2/i);
});

test("Retry rounds preserve original card indexes and never count pending cards as mistakes", () => {
  const state = startRound(cards, {
    mode: "write",
    reverse: true,
    indices: [3, 1, 4],
  });
  assert.throws(() => grade(state, 1));
  grade(state, false);
  assert.deepEqual(missed(state), [3]);
  grade(state, true);
  grade(state, false);
  assert.throws(() => grade(state, true), /complete/);
  const first = missed(state);
  const retry = startRound(cards, { indices: first, shuffle: true });
  assert.deepEqual(first, [3, 4]);
  assert.deepEqual([...retry.order].sort(), first);
  grade(retry, true);
  grade(retry, true);
  assert.deepEqual(missed(retry), []);
  assert.deepEqual(missed(state), [3, 4]);
  assert.deepEqual(state.answers, [false, true, false]);
});

test("Short answer comparison preserves accents, math and punctuation", () => {
  assert.equal(matches("  CAFÉ\n  au  lait ", "Cafe\u0301 au lait"), true);
  for (const [a, b] of [
    ["cafe", "café"],
    ["-5", "5"],
    ["x + 1", "x - 1"],
    ["C++", "C"],
    [" ", ""],
  ])
    assert.equal(matches(a, b), false);
});

test("Multiple choice respects direction, includes the answer and avoids equivalent distractors", () => {
  const input = [
    ...cards,
    { front: "F", back: "alpha " },
    { front: "G", back: "", backImage: "image" },
  ];
  for (let i = 0; i < 10; i++) {
    const options = choices(input, 0);
    assert.equal(options.length, 4);
    assert.ok(options.includes("Alpha"));
    assert.ok(!options.includes("alpha ") && !options.includes(""));
    assert.ok(choices(input, 3, true).includes("D"));
  }
  assert.deepEqual(choices(input, 6), []);
  assert.deepEqual(choices([input[0], input[5]], 0), ["Alpha"]);
});

test("Save and restore a retry with a screenshot, hidden answer and no extra fields", () => {
  const round = startRound(cards, { indices: [3, 1], mode: "choice" });
  grade(round, true);
  const deck = {
    title: "Practice",
    cards: [
      ...cards,
      {
        front: "",
        frontImage: "data:image/png;base64,iVBORw0KGgo=",
        back: "Diagram",
      },
    ],
    round,
    firstMisses: [3, 1],
  };
  const saved = packDeck({ ...deck, unused: "ignore" });
  assert.deepEqual(unpackDeck(saved), deck);
  assert.deepEqual(unpackDeck(packDeck({ title: "", cards })), {
    title: "",
    cards,
    round: null,
    firstMisses: null,
  });
  grade(round, false);
  assert.deepEqual(unpackDeck(saved).round.answers, [true]);
});

test("Reject malformed decks, remote images, out-of-range grades and excessive inline image data", () => {
  const base = JSON.parse(
    packDeck({ title: "Check", cards, round: startRound(cards) }),
  );
  const restore = (patch) => unpackDeck(JSON.stringify({ ...base, ...patch }));
  assert.throws(() => unpackDeck("no JSON"));
  for (const patch of [
    { format: "other" },
    { version: 2 },
    { title: "x".repeat(121) },
    { cards: [] },
    { cards: [null] },
    { firstMisses: [-1] },
    { firstMisses: [3, 3] },
    { firstMisses: [5] },
    { cards: [{ front: "", back: "" }] },
  ])
    assert.throws(() => restore(patch));
  for (const patch of [
    { mode: "other" },
    { order: [1, 1] },
    { order: [] },
    { order: [1.5] },
    { order: [0], answers: [true, false] },
    { answers: ["false"] },
    { reverse: 1 },
  ])
    assert.throws(() => restore({ round: { ...base.round, ...patch } }));
  for (const frontImage of [
    "https://example.com/photo.png",
    "data:image/svg+xml;base64,AAAA",
    "data:image/png;base64,!",
    "data:image/jpeg;base64," + "Q".repeat(2 * 1024 ** 2),
  ])
    assert.throws(() =>
      packDeck({ ...base, cards: [{ ...cards[0], frontImage }] }),
    );
  const big = "data:image/jpeg;base64," + "A".repeat(1024 ** 2);
  assert.throws(
    () =>
      packDeck({
        ...base,
        cards: cards.map((c) => ({ ...c, frontImage: big, backImage: big })),
      }),
    /8 MiB/,
  );
});

test("Quoted separators and multiline terms do not change file format", () => {
  assert.deepEqual(parsePairs('"A\tB","one :: two"'), [
    { front: "A\tB", back: "one :: two" },
  ]);
  assert.deepEqual(parsePairs('"A, B\nC"\tvalue'), [
    { front: "A, B\nC", back: "value" },
  ]);
});

test("A mode stays playable only when a meaningful answer is available", () => {
  const both = [
    { front: "A", back: "x y" },
    { front: "B", back: "X  Y" },
  ];
  assert.equal(playable(both).choice, false);
  assert.equal(playable(both, true).choice, true);
  both[0].backImage = "data:image/png;base64,iVBORw0KGgo=";
  assert.deepEqual(playable(both), { flip: true, write: false, choice: false });
  assert.equal(playable(both, true).write, true);
});

test("Resumable progress rejects impossible scores but allows a full retry after missing everything", () => {
  const deck = {
    title: "Test",
    cards,
    round: startRound(cards),
    firstMisses: null,
  };
  const save = () => unpackDeck(packDeck(deck));
  grade(deck.round, false);
  assert.deepEqual(save(), deck);
  for (let i = 1; i < cards.length; i++) grade(deck.round, true);
  deck.firstMisses = [0];
  assert.deepEqual(save(), deck);
  deck.firstMisses = [2];
  assert.throws(save, /scores/);
  deck.round = startRound(cards, { indices: [3] });
  assert.throws(save, /scores/);
  deck.firstMisses = cards.map((_, i) => i);
  deck.round = startRound(cards, { indices: deck.firstMisses, shuffle: true });
  for (const c of cards) grade(deck.round, true);
  assert.deepEqual(save(), deck);
});
