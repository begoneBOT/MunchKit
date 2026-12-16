import { paint, release } from "../reader/raster.js";
const maxBytes = 48 * 1024 ** 2;
const min = (a, b) => Math.min(a, b);
const clamp = (x, max) => Math.max(0, min(x, max));
export const maxEdits = 250;

export function bounds(rect, view) {
  const { width, height } = view;
  if (
    ![rect.x, rect.y, rect.w, rect.h, width, height].every(Number.isFinite) ||
    rect.w <= 0 ||
    rect.h <= 0 ||
    width <= 0 ||
    height <= 0
  )
    throw Error("Choose a larger box inside the page.");
  const w = min(rect.w, width),
    h = min(rect.h, height);
  return { x: clamp(rect.x, width - w), y: clamp(rect.y, height - h), w, h };
}
export function inside(box, point) {
  return (
    point.x >= box.x &&
    point.x <= box.x + box.w &&
    point.y >= box.y &&
    point.y <= box.y + box.h
  );
}
// PDF.js text coordinates are in PDF user space. Project the baseline and
// both axes into the displayed CropBox, including the page's rotation.
export function textLine(item, style, view) {
  if (
    !item.str?.trim() ||
    item.str.length > 300 ||
    !item.transform ||
    item.dir !== "ltr" ||
    style?.vertical
  )
    return;
  const [a, b, c, d, e, f] = item.transform;
  const [A, B, C, D, E, F] = view.transform;
  const advance = A * a + C * b,
    rise = B * a + D * b;
  const size = -(B * c + D * d);
  if (!(
    advance > 0 &&
    size >= 3 &&
    size <= 180 &&
    Math.abs(rise) < 0.02 * advance &&
    Math.abs(A * c + C * d) < 0.02 * size
  ))
    return;
  const x = A * e + C * f + E,
    baseline = B * e + D * f + F,
    w = item.width * Math.hypot(A, B);
  if (![x, baseline, w].every(Number.isFinite) || w <= 0) return;
  const asc = Math.max(0.78, min(1, style?.ascent || 0.84)) * size;
  const desc = Math.max(0.19, min(0.36, -style?.descent || 0.22)) * size;
  const left = Math.max(0, x - 1.5),
    top = Math.max(0, baseline - asc - 1);
  const right = min(view.width, x + w + 1.5),
    bottom = min(view.height, baseline + desc + 1);
  if (right - left < 3 || bottom - top < 3) return;
  return {
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
    text: item.str,
    size: Math.round(size * 10) / 10,
    font: /mono/i.test(style?.fontFamily)
      ? "Mono"
      : /^serif$/i.test(style?.fontFamily)
        ? "Serif"
        : "Sans",
  };
}

export async function detectLines(doc, n, base) {
  let page;
  try {
    page = await doc.getPage(n);
    const { items, styles } = await page.getTextContent();
    if (items.length > 8000) return [];
    const list = [];
    for (const item of items) {
      const line = textLine(item, styles[item.fontName], base);
      if (line) list.push(line);
      if (list.length >= 1500) break;
    }
    return list;
  } catch {
    return [];
  } finally {
    page?.cleanup?.();
  }
}

export class EditHistory {
  items = [];
  past = [];
  future = [];
  group = null;
  record(items, page, id, key) {
    if (items.length > maxEdits)
      throw Error("Use up to " + maxEdits + " edits.");
    if (!key || key !== this.group) {
      this.past.push({ items: this.items, page, id });
      if (this.past.length > 100) this.past.shift();
    }
    this.items = items;
    this.group = key;
    this.future = [];
  }
  step(redo) {
    const src = redo ? this.future : this.past,
      dst = redo ? this.past : this.future;
    const prev = src.pop();
    if (!prev) return;
    dst.push({ ...prev, items: this.items });
    this.items = prev.items;
    this.group = null;
    return prev;
  }
}
const families = {
  Sans: "Arial, sans-serif",
  Serif: '"Times New Roman", serif',
  Mono: "monospace",
};
// One drawing routine for the editor canvas and every exported page. Box
// coordinates refer to the displayed page in points, never the CSS zoom.
export function drawEdits(ctx, view, n, edits) {
  const scales = [
    ctx.canvas.width / view.width,
    ctx.canvas.height / view.height,
  ];
  const fitted = new Map();
  ctx.save();
  try {
    ctx.setTransform(scales[0], 0, 0, scales[1], 0, 0);
    for (const mark of edits) {
      if (mark.page !== n) continue;
      const { x, y, w, h } = bounds(mark, view);
      ctx.save();
      try {
        ctx.beginPath();
        ctx.rect(x, y, w, h);
        ctx.clip();
        if (mark.fill !== "None") {
          ctx.fillStyle = mark.bg;
          ctx.fillRect(x, y, w, h);
        }
        if (!mark.text) continue;
        const pad = min(1.5, w * 0.04);
        const font = (s) =>
          (mark.bold === "Bold" ? "bold " : "") +
          s +
          "px " +
          families[mark.font];
        ctx.font = font(mark.size);
        const info = ctx.measureText(mark.text);
        const actualHeight =
          info.actualBoundingBoxAscent + info.actualBoundingBoxDescent ||
          mark.size;
        const width = Math.max(
          info.width,
          info.actualBoundingBoxLeft + info.actualBoundingBoxRight || 0,
          1,
        );
        const size =
          mark.size *
          Math.min(
            1,
            (w - 2 * pad) / width,
            (h * 0.92) / actualHeight,
            h / (mark.size * 1.08),
          );
        fitted.set(mark.id, size);
        ctx.font = font(size);
        const measured = ctx.measureText(mark.text);
        const tx =
          mark.align === "Right"
            ? x + w - pad - measured.width
            : mark.align === "Center"
              ? x + (w - measured.width) / 2
              : x + pad;
        const ty =
          y +
          h / 2 +
          (measured.actualBoundingBoxAscent -
            measured.actualBoundingBoxDescent || size * 0.68) /
            2;
        ctx.textBaseline = "alphabetic";
        ctx.fillStyle = mark.color;
        ctx.fillText(mark.text, tx, ty, w - 2 * pad);
      } finally {
        ctx.restore();
      }
    }
  } finally {
    ctx.restore();
  }
  return fitted;
}

export async function flatten(doc, items, job) {
  if (!doc.numPages || doc.numPages > 40)
    throw Error("Choose a PDF with 1 to 40 pages.");
  if (!items.length || items.length > maxEdits)
    throw Error("Place at least one line before exporting.");
  const blank = items.find((i) => !i.text.trim());
  if (blank)
    throw Error("Type in or delete the empty box on page " + blank.page + ".");
  const { PDFDocument } = await import("../pdf-engine.js");
  const pdf = await PDFDocument.create();
  let bytes = 0,
    resolution = 144;
  for (let n = 1; n <= doc.numPages; n++) {
    job.check();
    job.progress("Saving page " + n + " of " + doc.numPages + "…");
    const { canvas, base, dpi } = await paint(doc, n, 144, job, true);
    try {
      resolution = min(resolution, dpi);
      drawEdits(canvas.getContext("2d"), base, n, items);
      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.95),
      );
      job.check();
      if (!blob?.size || blob.type !== "image/jpeg")
        throw Error("Could not save page " + n + ".");
      bytes += blob.size;
      if (bytes > maxBytes)
        throw Error("Output exceeds 48 MiB. Split the original PDF first.");
      const jpg = await pdf.embedJpg(await blob.arrayBuffer());
      const { width, height } = base;
      pdf
        .addPage([width, height])
        .drawImage(jpg, { x: 0, y: 0, width, height });
    } finally {
      release(canvas);
    }
  }
  job.check();
  const data = await pdf.save();
  job.check();
  if (data.length > maxBytes)
    throw Error("Output exceeds 48 MiB. Split the original PDF first.");
  return { blob: new Blob([data], { type: "application/pdf" }), resolution };
}
