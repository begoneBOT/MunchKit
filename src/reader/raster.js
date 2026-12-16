import { zipSync } from "fflate";
import { pageList } from "./text.js";
const outputLimit = 48 * 1024 ** 2;
export function release(canvas) {
  canvas.width = canvas.height = 0;
}

export async function paint(doc, n, dpi, job, autoFit = false) {
  job.check();
  const page = await doc.getPage(n);
  const canvas = document.createElement("canvas");
  try {
    job.check();
    const base = page.getViewport({ scale: 1 });
    if (!(
      base.width > 0 &&
      base.height > 0 &&
      base.width <= 14400 &&
      base.height <= 14400
    ))
      throw Error("Unsupported page dimensions on page " + n + ".");
    // Raster PDFs choose their own resolution. Large sheets can exceed the
    // canvas budget before the compression loop ever tries a smaller profile.
    if (autoFit)
      dpi = Math.floor(
        Math.min(
          dpi,
          (72 * 6999) / base.width,
          (72 * 6999) / base.height,
          72 * Math.sqrt(9_900_000 / (base.width * base.height)),
        ),
      );
    const scale = dpi
      ? dpi / 72
      : Math.min(2000 / base.width, 3600 / base.height);
    const viewport = page.getViewport({ scale });
    const w = Math.ceil(viewport.width),
      h = Math.ceil(viewport.height);
    if (w > 7000 || h > 7000 || w * h > 10_000_000)
      throw Error("Page " + n + " is too large. Reduce the resolution.");
    canvas.width = w;
    canvas.height = h;
    const canvasContext = canvas.getContext("2d", { alpha: false });
    if (!canvasContext) throw Error("Canvas is unavailable.");
    const task = page.render({
      canvas,
      canvasContext,
      viewport,
      background: "#fff",
    });
    job.task = task;
    await task.promise;
    job.check();
    return { base, canvas, dpi };
  } catch (e) {
    release(canvas);
    throw e;
  } finally {
    job.task = null;
    page.cleanup?.();
  }
}

export function applyMasks(canvas, masks) {
  const ctx = canvas.getContext("2d"),
    { width, height } = canvas;
  ctx.save();
  ctx.resetTransform();
  ctx.fillStyle = "#000";
  for (const { x, y, w, h } of masks) {
    // Cover fractional edge pixels too, since output DPI can differ from preview.
    const l = Math.floor(x * width) - 1,
      t = Math.floor(y * height) - 1;
    ctx.fillRect(
      l,
      t,
      Math.ceil((x + w) * width) + 1 - l,
      Math.ceil((y + h) * height) + 1 - t,
    );
  }
  ctx.restore();
}

async function encode(canvas, mime, quality, job) {
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, mime, quality),
  );
  job.check();
  if (!blob || blob.type !== mime)
    throw Error(
      "This browser could not encode " +
        mime +
        ". Try another format or a smaller resolution.",
    );
  return blob;
}

export async function images(doc, range, format, dpi, quality, job) {
  const list = pageList(doc, range, 60);
  const mime = "image/" + (format === "jpg" ? "jpeg" : format);
  const archive = {};
  let bytes = 0,
    pixels = 0;
  for (const [i, n] of list.entries()) {
    job.progress("Rendering " + (i + 1) + " of " + list.length + "…");
    const { canvas } = await paint(doc, n, dpi, job);
    try {
      pixels += canvas.width * canvas.height;
      if (pixels > 120_000_000)
        throw Error(
          "Keep exports below 120 megapixels. Choose fewer pages or a lower resolution.",
        );
      const blob = await encode(canvas, mime, quality, job);
      bytes += blob.size;
      if (bytes > outputLimit)
        throw Error("Choose fewer pages to stay below 48 MiB.");
      const name = "page-" + String(n).padStart(3, "0") + "." + format;
      if (list.length === 1) return { name, blob };
      archive[String(i + 1).padStart(3, "0") + "-" + name] = new Uint8Array(
        await blob.arrayBuffer(),
      );
      job.check();
    } finally {
      release(canvas);
    }
  }
  return {
    name: "MunchKit-pages.zip",
    blob: new Blob([zipSync(archive, { level: 0 })], {
      type: "application/zip",
    }),
  };
}

export async function rasterPDF(doc, job, { masks, limit }) {
  if (!doc.numPages || doc.numPages > 40)
    throw Error("Choose a PDF with 1 to 40 pages.");
  const { PDFDocument } = await import("../pdf-engine.js");
  const profiles = masks
    ? [[144, 0.94]]
    : [
        [144, 0.84],
        [108, 0.72],
        [82, 0.55],
        [60, 0.39],
        [42, 0.28],
      ];
  for (const [dpi, q] of profiles) {
    job.check();
    const pdf = await PDFDocument.create();
    let lowestDpi = dpi;
    let bytes = 0,
      skip = false;
    for (let n = 1; n <= doc.numPages; n++) {
      job.progress(
        dpi + " dpi • Rendering page " + n + " of " + doc.numPages + "…",
      );
      const { base, canvas, dpi: used } = await paint(doc, n, dpi, job, true);
      lowestDpi = Math.min(lowestDpi, used);
      try {
        if (masks)
          applyMasks(
            canvas,
            masks.filter((m) => m.page === n),
          );
        const img = await encode(canvas, "image/jpeg", q, job);
        bytes += img.size;
        if (bytes > (limit || outputLimit)) {
          skip = true;
          break;
        }
        const jpg = await pdf.embedJpg(await img.arrayBuffer());
        pdf.addPage([base.width, base.height]).drawImage(jpg, {
          x: 0,
          y: 0,
          width: base.width,
          height: base.height,
        });
      } finally {
        release(canvas);
      }
    }
    if (skip) continue;
    const data = await pdf.save();
    job.check();
    if (data.length <= (limit || outputLimit))
      return {
        dpi: lowestDpi,
        blob: new Blob([data], { type: "application/pdf" }),
      };
  }
  throw Error(
    masks
      ? "The masked PDF exceeds 48 MiB. Split the original into smaller files."
      : "Could not meet that target. Increase the size or split the file.",
  );
}
