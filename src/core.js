import Papa from "papaparse";
import { PDFDocument, degrees } from "pdf-lib";
export function pages(input, total) {
  if (!input.trim()) return Array.from({ length: total }, (_, i) => i);
  const out = [];
  for (const part of input.split(",")) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) throw Error("Try a page list like 1, 3-5.");
    const a = +match[1],
      b = +(match[2] || a);
    if (a < 1 || b < a || b > total || out.length + b - a > 9999)
      throw Error(
        "Choose pages between 1 and " + total + " in ascending ranges.",
      );
    for (let n = a; n <= b; n++) out.push(n - 1);
  }
  return out;
}
export async function pdfWork(action, files, setting) {
  const doc = await PDFDocument.create();
  for (const f of files) {
    const bytes = await f.arrayBuffer();
    if (action === "images") {
      const img =
        f.type === "image/png"
          ? await doc.embedPng(bytes)
          : await doc.embedJpg(bytes);
      const { width, height } = img.scaleToFit(540, 720);
      doc
        .addPage([612, 792])
        .drawImage(img, {
          width,
          height,
          x: (612 - width) / 2,
          y: (792 - height) / 2,
        });
    } else {
      const src = await PDFDocument.load(bytes);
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
  return doc.save();
}
export function csv(s, mode) {
  if (mode === "JSON to CSV") {
    let rows = JSON.parse(s);
    if (
      !Array.isArray(rows) ||
      !rows.length ||
      rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))
    )
      throw Error("Use a JSON array of objects.");
    return Papa.unparse(rows, {
      columns: [...new Set(rows.flatMap(Object.keys))],
      escapeFormulae: true,
    });
  }
  const data = Papa.parse(s, {
    header: true,
    skipEmptyLines: true,
    delimiter: ",",
  });
  if (data.errors.length) throw Error(data.errors[0].message);
  return JSON.stringify(data.data, null, 2);
}
export function base64(s, mode) {
  if (mode === "Decode")
    return new TextDecoder("utf-8", { fatal: true }).decode(
      Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
    );
  const bytes = new TextEncoder().encode(s);
  let raw = "";
  for (let i = 0; i < bytes.length; i += 8192)
    raw += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(raw);
}
export function wordStats(s) {
  const n = s.trim() ? s.trim().split(/\s+/u).length : 0;
  return [
    n + " words",
    Array.from(s).length + " characters",
    Array.from(s.replace(/\s/g, "")).length + " non-space characters",
    (s ? s.split("\n").length : 0) + " lines",
    Math.ceil(n / 220) + " min read",
  ].join("\n");
}
export function password(n, mode) {
  if (!Number.isInteger(n) || n < 8 || n > 256)
    throw Error("Choose 8–256 characters.");
  const chars =
    "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789" +
    (mode === "All characters" ? "!@#$%^&*-_+=" : "");
  let s = "";
  while (s.length < n)
    for (const x of crypto.getRandomValues(new Uint8Array(n)))
      if (x < 256 - (256 % chars.length) && s.length < n)
        s += chars[x % chars.length];
  return s;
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
