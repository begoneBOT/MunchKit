import { indexBelow } from "./phrase.js";
import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import Papa from "papaparse";
// esbuild inlines this module in the offline file, but initializes it on demand.
const pdfEngine = () => import("./pdf-engine.js");
export function pages(input, total) {
  if (!input.trim()) input = "1-" + total;
  const out = [];
  for (const part of input.split(",")) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw Error("Try a page list like 1, 3-5.");
    const a = +match[1],
      b = +(match[2] || a);
    if (a < 1 || b < a || b > total)
      throw Error(
        "Choose pages between 1 and " + total + " in ascending ranges.",
      );
    if (out.length + b - a + 1 > 10000)
      throw Error("Select at most 10,000 pages per export.");
    for (let n = a; n <= b; n++) out.push(n - 1);
  }
  return out;
}
// Reuse the parse done to show the page count while this File is selected.
const inspected = new WeakMap();
async function loadPDF(file) {
  const { PDFDocument } = await pdfEngine();
  try {
    return await PDFDocument.load(await file.arrayBuffer());
  } catch {
    throw Error(
      "Cannot open " +
        (file.name || "this file") +
        ". Choose a valid, unencrypted PDF.",
    );
  }
}
export async function pdfPageCount(file) {
  const loaded = loadPDF(file);
  inspected.set(file, loaded);
  return (await loaded).getPageCount();
}

export async function pdfWork(action, files, setting, progress = () => {}) {
  const { PDFDocument, degrees } = await pdfEngine();
  const doc = await PDFDocument.create();
  for (const [index, f] of files.entries()) {
    progress(index, files.length);
    if (action === "images") {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let img;
      try {
        img =
          bytes[0] === 137 && bytes[1] === 80
            ? await doc.embedPng(bytes)
            : await doc.embedJpg(bytes);
      } catch {
        throw Error(
          "Cannot open " + (f.name || "this photo") + ". Choose a JPG or PNG.",
        );
      }
      const { width, height } = img.scaleToFit(540, 720);
      doc.addPage([612, 792]).drawImage(img, {
        width,
        height,
        x: (612 - width) / 2,
        y: (792 - height) / 2,
      });
    } else {
      const src = await (inspected.get(f) || loadPDF(f));
      const which =
        action === "extract"
          ? pages(setting, src.getPageCount())
          : src.getPageIndices();
      for (const p of await doc.copyPages(src, which)) {
        if (action === "rotate")
          p.setRotation(
            degrees((p.getRotation().angle + Number(setting)) % 360),
          );
        doc.addPage(p);
      }
    }
  }
  if (!doc.getPageCount()) throw Error("Select at least one page.");
  progress(files.length, files.length);
  return doc.save();
}

// Repeated headers and indentation can amplify small inputs by thousands of
// times. Stop pathological expansion before creating a giant textarea value.
const maxResultChars = 32 * 1024 ** 2;

// Validate using the browser parser, but retain number spellings, duplicate
// keys and the input key order. JSON.stringify(JSON.parse(s)) can lose all three.
export function formatJSON(input, mode) {
  const s = input.replace(/^\uFEFF/, "");
  JSON.parse(s);
  const pretty = mode !== "Minify";
  let depth = 0,
    previous = "";
  let outputSize = 0;
  const newline = () => "\n" + "  ".repeat(depth);
  return s.replace(
    /"[^"\\]*(?:\\.[^"\\]*)*"|\s+|[\[\]{}:,]|[^\s\[\]{}:,"]+/g,
    (token) => {
      if (/^\s/.test(token)) return "";
      if (!pretty) return token;
      const afterOpen = previous === "{" || previous === "[";
      const closing = token === "]" || token === "}";
      let space = "";
      if (closing) {
        depth--;
        if (!afterOpen) space = newline();
      } else if (afterOpen || previous === ",") space = newline();
      else if (previous === ":") space = " ";
      if (token === "{" || token === "[") {
        if (++depth > 512)
          throw Error("Too deeply nested to indent. Try Minify.");
      }
      outputSize += space.length + token.length;
      if (outputSize > maxResultChars)
        throw Error("Indented JSON is too large to display. Try Minify.");
      previous = token;
      return space + token;
    },
  );
}

function checkedNumber(key, value) {
  if (
    typeof value === "number" &&
    (!Number.isFinite(value) ||
      (Number.isInteger(value) && !Number.isSafeInteger(value)))
  )
    throw Error("Quote large numbers in JSON to preserve every digit.");
  return value;
}

export function csv(s, mode) {
  if (mode === "JSON to CSV") {
    const rows = JSON.parse(s.replace(/^\uFEFF/, ""));
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))
    )
      throw Error("Use a JSON array of objects.");
    const columns = new Set();
    for (const row of rows) {
      Object.setPrototypeOf(row, null);
      for (const [key, value] of Object.entries(row)) {
        columns.add(key);
        row[key] =
          value && typeof value === "object"
            ? JSON.stringify(value, checkedNumber)
            : checkedNumber(key, value);
      }
    }
    if (!columns.size || [...columns].some((key) => !key.trim()))
      throw Error("Use non-empty column names.");
    // Sparse rows can expand into a table many times larger than the input.
    if (columns.size * rows.length > 5000000)
      throw Error(
        "Too many cells for a single export. Split the table into smaller files.",
      );
    // Quote even missing single-column cells so a final blank row survives.
    if (columns.size === 1) {
      const [key] = columns;
      for (const row of rows) row[key] ??= "";
    }
    return Papa.unparse(rows, {
      columns: [...columns],
      escapeFormulae: true,
      quotes: (value) => value === "",
    });
  }
  // When a CSV mixes platform line endings, normalize only record breaks.
  // Embedded CRLF in a quoted cell is part of the data.
  if (s.includes("\r") && /\r(?!\n)|(^|[^\r])\n/.test(s))
    s = s.replace(/"[^"]*"|\r\n?/g, (token) =>
      token[0] === '"' ? token : "\n",
    );
  // Parse rows incrementally to avoid retaining both the complete table and a
  // second array of objects. Never let the parser silently rename headers.
  const rows = [];
  let headers,
    line = 0,
    length = 4,
    cursor = -1;
  Papa.parse(s, {
    delimiter: ",",
    // Papa's fast path splits the entire file into lines before the first callback.
    fastMode: false,
    step({ data: values, errors, meta }) {
      if (errors.length) throw Error(errors[0].message);
      // A trailing newline emits one synthetic row without advancing the cursor.
      if (meta.cursor === cursor) return;
      cursor = meta.cursor;
      line++;
      if (!headers) {
        if (
          values.some((h) => !h.trim()) ||
          new Set(values).size !== values.length
        )
          throw Error("Give each column a distinct, non-empty header.");
        headers = values;
        return;
      }
      if (values.length === 1 && values[0] === "" && headers.length > 1) return;
      if (values.length !== headers.length)
        throw Error(
          `Row ${line} has ${values.length} fields. Expected ${headers.length}.`,
        );
      const row = Object.create(null);
      for (let j = 0; j < headers.length; j++) row[headers[j]] = values[j];
      const text = JSON.stringify([row], null, 2).slice(2, -2);
      length += text.length + 2;
      if (length > maxResultChars)
        throw Error(
          "The JSON result is too large to display. Split the table into smaller files.",
        );
      rows.push(text);
    },
  });
  if (!headers) throw Error("Give each column a distinct, non-empty header.");
  return rows.length ? "[\n" + rows.join(",\n") + "\n]" : "[]";
}
export function base64(s, mode) {
  if (mode === "Decode") {
    try {
      let bytes;
      if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(s);
      else {
        const raw = atob(s);
        bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      }
      return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
        bytes,
      );
    } catch {
      throw Error("Enter valid Base64 containing UTF-8 text.");
    }
  }
  const bytes = new TextEncoder().encode(s);
  if (bytes.toBase64) return bytes.toBase64();
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}

export function wordStats(s) {
  let words = 0,
    chars = 0,
    nonSpace = 0,
    lines = s ? 1 : 0;
  let inWord = false,
    previous = "";
  for (const c of s) {
    chars++;
    if (c === "\r" || (c === "\n" && previous !== "\r")) lines++;
    if (/\s/u.test(c)) inWord = false;
    else {
      nonSpace++;
      if (!inWord) words++;
      inWord = true;
    }
    previous = c;
  }
  const count = (n, label) => n + " " + label + (n === 1 ? "" : "s");
  return [
    count(words, "word"),
    count(chars, "character"),
    count(nonSpace, "non-space character"),
    count(lines, "line"),
    Math.ceil(words / 220) + " min read",
  ].join("\n");
}

export function timestamp(input, mode) {
  const s = input.trim();
  const numeric = /^[+-]?\d+(?:\.\d+)?$/.test(s);
  let d;
  if (numeric) {
    const seconds =
      mode === "Seconds" || (mode !== "Milliseconds" && Math.abs(+s) < 1e11);
    // Multiplying a float (e.g. 1.001) can truncate an entire millisecond.
    d = new Date(seconds ? Number(s + "e3") : +s);
  } else {
    const match = s.match(/^((?:\d{4}|[+-]\d{6})-\d\d-\d\d)(?:[T ](.+))?$/i);
    if (match) {
      const date = new Date(match[1]);
      if (Number.isFinite(+date) && date.toISOString().startsWith(match[1]))
        d = match[2] ? new Date(match[1] + "T" + match[2]) : date;
    }
  }
  if (!d || !Number.isFinite(+d))
    throw Error("Try a Unix timestamp or ISO date.");
  return [
    d.toISOString(),
    d.toLocaleString(),
    +d / 1000 + " seconds",
    +d + " milliseconds",
  ].join("\n");
}

export function imageLayout(bitmap, frame, width, angle = 0) {
  let w = bitmap.width,
    h = bitmap.height;
  if (frame) {
    const [a, b] = frame.split(":").map(Number);
    w = Math.min(w, (h * a) / b);
    h = Math.min(h, (w * b) / a);
  }
  const ratio = h / w;
  // Start at native crop size, fitting very large photos to the export limits.
  let W =
    width ??
    Math.max(
      1,
      Math.floor(
        Math.min(w, 12000, 16000 / ratio, Math.sqrt(32000000 / ratio)),
      ),
    );
  // Rounding up a fractional height can take a native default over budget.
  if (width == null && W > 1 && W * Math.round(W * ratio) > 32000000) W--;
  const H = Math.max(1, Math.round(W * ratio));
  if (W * H > 32000000 || H > 16000) throw Error("Reduce the output width.");
  const swap = angle % 180 !== 0;
  return { w, h, W, H, angle, width: swap ? H : W, height: swap ? W : H };
}

// Use bounded, sequential reads. Each slice yields to the browser between CPU
// bursts. This also works from a local file with workers disabled by the CSP.
export async function zipFiles(files, progress = () => {}) {
  const names = new Set();
  let total = 0;
  for (const file of files) {
    const { name } = file;
    if (
      !name.trim() ||
      /^\.{1,2}$/.test(name) ||
      /[\\/:\x00-\x1f]/.test(name) ||
      name in Object.prototype
    )
      throw Error("Please choose files with distinct, simple names.");
    const key = name.normalize("NFC").toLowerCase();
    if (names.has(key))
      throw Error(
        "Duplicate filename “" + name + "”. Choose files with distinct names.",
      );
    names.add(key);
    total += file.size;
  }
  const parts = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    parts.push(data);
  });
  let done = 0;
  progress(0, total);
  for (const file of files) {
    const entry =
      /\.(?:zip|gz|7z|rar|jpe?g|png|gif|webp|heic|mp3|mp4|mov|webm|docx|xlsx|pptx)$/i.test(
        file.name,
      )
        ? new ZipPassThrough(file.name)
        : new ZipDeflate(file.name, { level: 3 });
    const modified = new Date(file.lastModified);
    if (modified.getFullYear() >= 1980 && modified.getFullYear() <= 2099)
      entry.mtime = modified;
    zip.add(entry);
    let start = 0;
    do {
      const end = Math.min(file.size, start + 256 * 1024);
      const bytes = await file.slice(start, end).arrayBuffer();
      if (bytes.byteLength !== end - start)
        throw Error(
          "Could not read all of " + file.name + ". Select it again.",
        );
      done += bytes.byteLength;
      progress(done, total);
      entry.push(new Uint8Array(bytes), end === file.size);
      start = end;
    } while (start < file.size);
  }
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}
export function password(n, mode) {
  if (!Number.isInteger(n) || n < 8 || n > 256)
    throw Error("Choose 8–256 characters.");
  const options =
    typeof mode === "object"
      ? mode
      : { symbols: mode === "All characters", exclude: true };
  const {
    upper = true,
    lower = true,
    digits = true,
    symbols = true,
    minDigits = 1,
    minSymbols = 1,
    exclude = false,
  } = options;
  const groups = [
    [upper ? "ABCDEFGHIJKLMNOPQRSTUVWXYZ" : "", 1],
    [lower ? "abcdefghijklmnopqrstuvwxyz" : "", 1],
    [digits ? "0123456789" : "", minDigits],
    [symbols ? "!@#$%^&*-_+=" : "", minSymbols],
  ];
  let pool = "";
  const result = [];
  for (const [alphabet, min] of groups) {
    if (!alphabet) continue;
    const chars = exclude ? alphabet.replace(/[0O1Il]/g, "") : alphabet;
    if (!Number.isInteger(min) || min < 0 || min > n - result.length)
      throw Error("Reduce the minimum counts or increase the length.");
    pool += chars;
    for (let i = 0; i < min; i++) result.push(chars[indexBelow(chars.length)]);
  }
  if (!pool) throw Error("Choose at least one character group.");
  while (result.length < n) result.push(pool[indexBelow(pool.length)]);
  for (let i = n - 1; i > 0; i--) {
    const j = indexBelow(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result.join("");
}
export function color(s) {
  if (!/^#[0-9a-f]{6}$/i.test(s)) throw Error("Enter a six-digit hex color.");
  const rgb = s.match(/\w\w/g).map((c) => parseInt(c, 16));
  const [r, g, b] = rgb.map((n) => n / 255),
    max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min,
    l = (max + min) / 2;
  const h = d
    ? ((max === r
        ? (g - b) / d
        : max === g
          ? (b - r) / d + 2
          : (r - g) / d + 4) *
        60 +
        360) %
      360
    : 0;
  return (
    s.toUpperCase() +
    "\nrgb(" +
    rgb.join(", ") +
    ")\nhsl(" +
    (Math.round(h) % 360) +
    ", " +
    Math.round(d ? (d / (1 - Math.abs(2 * l - 1))) * 100 : 0) +
    "%, " +
    Math.round(100 * l) +
    "%)"
  );
}
