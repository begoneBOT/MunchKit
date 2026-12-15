// Counts use Unicode code points. Combining marks and joiners aren't punctuation.
// Preserve MunchKit's whitespace-separated word rule, including standalone emoji.
export function countText(text) {
  const chars = new Map();
  let words = 0,
    characters = 0,
    spaces = 0,
    whitespace = 0,
    letters = 0,
    digits = 0,
    special = 0,
    lines = text ? 1 : 0,
    paragraphs = 0,
    inWord = false,
    hasText = false,
    inParagraph = false,
    prev = "";
  for (const c of text) {
    characters++;
    if (c === "\n" && prev === "\r") {
      whitespace++;
      prev = c;
      continue;
    }
    if (c === "\n" || c === "\r") {
      lines++;
      if (!hasText) inParagraph = false;
      hasText = false;
    }
    if (/\s/u.test(c)) {
      if (c === " ") spaces++;
      whitespace++;
      inWord = false;
    } else {
      if (!inWord) words++;
      inWord = true;
      if (!inParagraph) paragraphs++;
      hasText = inParagraph = true;
      if (/\p{L}/u.test(c)) letters++;
      else if (/\p{Nd}/u.test(c)) digits++;
      else if (/[\p{P}\p{S}]/u.test(c)) {
        special++;
        chars.set(c, (chars.get(c) || 0) + 1);
      }
    }
    prev = c;
  }
  let sentences = 0;
  if (text.trim()) {
    if (typeof Intl.Segmenter === "function" && text.length <= 50000) {
      for (const { segment } of new Intl.Segmenter(undefined, {
        granularity: "sentence",
      }).segment(text)) {
        if (segment.trim()) sentences++;
      }
    } else {
      for (const [part] of text.matchAll(/[^.!?。！？]+/gu))
        if (part.trim()) sentences++;
    }
  }
  return {
    words,
    characters,
    spaces,
    whitespace,
    letters,
    digits,
    special,
    lines,
    paragraphs,
    sentences,
    nonSpace: characters - whitespace,
    minutes: Math.ceil(words / 220),
    symbols: [...chars].sort((a, b) => b[1] - a[1]).slice(0, 24),
  };
}
export function report(s) {
  const line = (n, label) => n + " " + label + (n === 1 ? "" : "s");
  return [
    line(s.words, "word"),
    line(s.characters, "character"),
    line(s.nonSpace, "non-space character"),
    line(s.lines, "line"),
    line(s.spaces, "space"),
    line(s.whitespace, "whitespace character"),
    line(s.letters, "letter"),
    line(s.digits, "digit"),
    line(s.special, "special character"),
    line(s.sentences, "sentence"),
    line(s.paragraphs, "paragraph"),
    s.minutes + " min read",
    ...s.symbols.map(([symbol, n]) => symbol + " × " + n),
  ].join("\n");
}
export const wordStats = (text) => report(countText(text));
