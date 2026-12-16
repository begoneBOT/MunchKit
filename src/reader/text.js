import { pages } from "../core.js";
const maxText = 2_000_000;

export function pageList(doc, range = "", limit = 500) {
  if (range.length > 4096) throw Error("Use a shorter page list.");
  const list = pages(range, doc.numPages);
  if (list.length > limit) throw Error("Choose at most " + limit + " pages.");
  return list.map((i) => i + 1);
}

// PDF.js supplies word spaces and line breaks. Preserve adjacent glyph runs,
// including words split across font changes, unless a visible gap separates them.
function textItems(items) {
  let prev,
    result = "";
  for (const item of items) {
    if (typeof item.str !== "string") continue;
    const a = prev?.transform,
      b = item.transform;
    if (
      a &&
      b &&
      !prev.hasEOL &&
      prev.dir === "ltr" &&
      item.dir === "ltr" &&
      a[0] > 0 &&
      b[0] > 0 &&
      a[1] === 0 &&
      b[1] === 0
    ) {
      if (Math.abs(a[5] - b[5]) > Math.max(a[0], b[0]) * 0.8) result += "\n";
      else if (
        b[4] - a[4] - prev.width > Math.min(a[0], b[0]) * 0.2 &&
        !/\s$/.test(prev.str) &&
        !/^\s/.test(item.str)
      )
        result += " ";
    }
    result += item.str + (item.hasEOL ? "\n" : "");
    if (result.length > maxText)
      throw Error("Page text exceeds two million characters.");
    prev = item;
  }
  return result.replaceAll("\0", "").trim();
}

async function read(doc, n, check) {
  check();
  const page = await doc.getPage(n);
  try {
    check();
    const content = await page.getTextContent();
    check();
    return textItems(content.items);
  } finally {
    page.cleanup?.();
  }
}

export async function extractPages(doc, range = "", check = () => {}) {
  const rows = [];
  let length = 0;
  for (const page of pageList(doc, range)) {
    const text = await read(doc, page, check);
    length += text.length;
    if (length > maxText)
      throw Error("Choose fewer pages. Limit of two million characters.");
    rows.push({ page, text });
  }
  return rows;
}

export async function excerpt(doc, range = "", limit = 4000, check = () => {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > maxText)
    throw Error("Invalid excerpt length.");
  let result = "";
  for (const n of pageList(doc, range)) {
    const part = await read(doc, n, check);
    if (part) result += (result ? "\n\n" : "") + part;
    if (result.length >= limit) break;
  }
  return result.slice(0, limit).replace(/[\uD800-\uDBFF]$/, "");
}

const escape = (s) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
export function textHTML(rows, title) {
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    "<title>" +
    escape(title) +
    "</title><style>body{max-width:68ch;margin:auto;padding:2rem;font:18px/1.6 system-ui}section+section{break-before:page;border-top:1px solid #999;margin-top:2em}h2{font-size:.85em}p{white-space:pre-wrap;overflow-wrap:anywhere}</style></head><body>" +
    "<h1>" +
    escape(title) +
    "</h1>" +
    rows
      .map(
        ({ page, text }) =>
          "<section><h2>Page " +
          page +
          '</h2><p dir="auto">' +
          escape(text) +
          "</p></section>",
      )
      .join("\n") +
    "</body></html>"
  );
}

export function wordReport(rows) {
  let words = 0,
    characters = 0;
  const body = rows.map(({ text, page }) => {
    let n = 0;
    for (const _ of text.matchAll(/\S+/gu)) n++;
    for (const _ of text) characters++;
    words += n;
    return "Page " + page + "   " + n + " words";
  });
  return (
    words.toLocaleString() +
    " words • " +
    characters.toLocaleString() +
    " characters • " +
    Math.ceil(words / 220) +
    " min read\n\n" +
    body.join("\n")
  );
}

function diffLines(before, after, budget) {
  if (before == null) return ["+ [New page]", after];
  if (after == null) return ["− [Missing page]", before];
  if (before === after) return [];
  const a = before.split("\n"),
    b = after.split("\n");
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (a.length > start && b.length > start && a.at(-1) === b.at(-1)) {
    a.pop();
    b.pop();
  }
  const m = a.length - start,
    n = b.length - start;
  // Bound the longest common subsequence matrix for long or dissimilar pages.
  const cells = (m + 1) * (n + 1);
  if (cells > Math.min(budget.left, 300000) || m + n > 10000)
    return [
      "− Earlier block",
      a.slice(start).join("\n"),
      "+ Later block",
      b.slice(start).join("\n"),
    ];
  budget.left -= cells;
  const width = n + 1,
    score = new Uint16Array(cells);
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--) {
      const k = i * width + j;
      score[k] =
        a[i + start] === b[j + start]
          ? 1 + score[k + width + 1]
          : Math.max(score[k + 1], score[k + width]);
    }
  const edits = [];
  for (let i = 0, j = 0; i < m || j < n;) {
    const k = i * width + j;
    if (i < m && j < n && a[i + start] === b[j + start]) {
      i++;
      j++;
    } else if (i < m && (j === n || score[k + width] >= score[k + 1]))
      edits.push("− " + (start + i + 1) + "  " + a[start + i++]);
    else edits.push("+ " + (start + j + 1) + "  " + b[start + j++]);
  }
  return edits;
}
export function compareRows(a, b, normalize) {
  const budget = { left: 2_000_000 },
    changes = [];
  const get = (r) =>
    normalize ? r?.text.replace(/\s+/gu, " ").trim() : r?.text;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const edits = diffLines(get(a[i]), get(b[i]), budget);
    if (edits.length)
      changes.push("Page " + (a[i] || b[i]).page + "\n" + edits.join("\n"));
  }
  const empty = [...a, ...b].filter((r) => !r.text).length;
  return [
    changes.length + " pages with extracted text or page-count differences.",
    empty ? empty + " pages across both files have no readable text." : "",
    ...changes,
  ]
    .filter(Boolean)
    .join("\n\n");
}
