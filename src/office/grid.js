import { pageList } from "../reader/text.js";
import { records, exportTable } from "../bench/tables.js";

function columns(raw) {
  if (!raw?.trim()) return null;
  const splits = raw.split(",").map(Number);
  if (
    splits.length > 63 ||
    splits.some((n, i) => !(n > 0 && n < 100) || n <= splits[i - 1])
  )
    throw Error(
      "Enter increasing percentages between 0 and 100, such as 25, 60.",
    );
  return splits;
}

// Sort by baseline and group text runs separated by less than the requested
// horizontal gap. A single set of normalized boundaries keeps sparse rows aligned.
export async function infer(
  doc,
  { range = "", gap = 12, top = 0, bottom = 100, breaks = "" },
  check = () => {},
) {
  if (top >= bottom) throw Error("The bottom must be below the top.");
  let cuts = columns(breaks),
    chars = 0,
    runs = 0;
  const lines = [];
  for (const n of pageList(doc, range, 100)) {
    check();
    const page = await doc.getPage(n);
    try {
      const [left, low, right, high] = page.view,
        width = right - left,
        height = high - low;
      const { items } = await page.getTextContent();
      check();
      const cells = [];
      for (const item of items) {
        if (!item.str?.trim() || !item.transform) continue;
        const [a, b, , , x, y] = item.transform;
        const v = ((high - y) / height) * 100;
        if (v < top || v > bottom || a <= 0 || Math.abs(b) > 0.01) continue;
        const text = item.str.replace(/[\u0000-\u001f\ufffe\uffff]+/g, " ");
        chars += text.length;
        if (++runs > 100000 || chars > 1e6)
          throw Error(
            "Use fewer pages. Up to 100,000 text fragments and one million characters.",
          );
        cells.push({ x, end: x + item.width, y, text });
      }
      cells.sort((a, b) => b.y - a.y);
      let line;
      for (const cell of cells) {
        if (!line || Math.abs(line.y - cell.y) > 2) {
          line = { y: cell.y, parts: [], left, width };
          lines.push(line);
        }
        line.parts.push(cell);
      }
    } finally {
      page.cleanup?.();
    }
  }
  if (!lines.length)
    throw Error("No horizontal text found in this area. Scans may need OCR.");
  if (lines.length > 20000) throw Error("Choose up to 20,000 rows.");
  const percent = (x, line) => ((x - line.left) / line.width) * 100;
  const candidates = new Map();
  for (const line of lines) {
    line.parts.sort((a, b) => a.x - b.x);
    if (cuts) continue;
    const bounds = [];
    let end = -Infinity;
    for (const part of line.parts) {
      if (end !== -Infinity && part.x - end >= gap)
        bounds.push(percent((end + part.x) / 2, line));
      end = Math.max(end, part.end);
    }
    if (bounds.length > 0 && bounds.length < 64) {
      if (!candidates.has(bounds.length)) candidates.set(bounds.length, []);
      candidates.get(bounds.length).push(bounds);
    }
  }
  if (!cuts) {
    // The most common multi-cell row suggests the column count. Use median
    // break positions to limit the effect of extra-wide headers and footers.
    const best = [...candidates.values()].sort(
      (a, b) => b.length - a.length || b[0].length - a[0].length,
    )[0];
    cuts = best
      ? best[0].map(
          (_, i) =>
            best.map((row) => row[i]).sort((a, b) => a - b)[
              Math.floor(best.length / 2)
            ],
        )
      : [];
  }
  if (lines.length * (cuts.length + 1) > 100000)
    throw Error("Choose fewer pages or columns. Up to 100,000 cells.");
  const rows = lines.map((line) => {
    const row = Array(cuts.length + 1).fill("");
    let i = 0,
      end = -Infinity;
    for (const part of line.parts) {
      while (i < cuts.length && percent(part.x, line) >= cuts[i]) i++;
      if (
        row[i] &&
        part.x - end > 1.5 &&
        !/\s$/.test(row[i]) &&
        !/^\s/.test(part.text)
      )
        row[i] += " ";
      row[i] += part.text;
      end = part.end;
    }
    return row.map((s) => s.trim());
  });
  return { rows, cuts };
}

export function editedRows(text) {
  const rows = records(text.replace(/[\r\n]+$/, ""));
  if (rows.some((row) => row.length !== rows[0].length))
    throw Error(
      "Match the number of cells in each row. Use consecutive commas for empty cells.",
    );
  return rows;
}

export function csvForDownload(rows) {
  return exportTable(
    rows.map((row) => row.map((s) => (/^\s+[=+@-]/u.test(s) ? "'" + s : s))),
  );
}
