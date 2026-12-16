import { pages } from "../core.js";
export const MAX_PAGES = 12;
export function pageList(input, total) {
  if (!Number.isInteger(total) || total < 1) throw Error("No readable pages.");
  if (!input.trim() && total > MAX_PAGES)
    throw Error(
      "This PDF has " +
        total +
        " pages. Choose up to " +
        MAX_PAGES +
        " at once.",
    );
  const list = pages(input, total);
  if (list.length > MAX_PAGES)
    throw Error("Choose up to " + MAX_PAGES + " pages at once.");
  return list.map((i) => i + 1);
}
export function rasterSize(width, height, pdf) {
  if (!Number.isFinite(width * height) || Math.min(width, height) <= 0)
    throw Error("Invalid page dimensions.");
  if (!pdf && (width * height > 32000000 || Math.max(width, height) > 16000))
    throw Error("Use up to 32 megapixels and 16,000 pixels per side.");
  // Target approximately 216 DPI for standard PDF pages. Enlarge modest
  // photos to help small printed characters, and cap the worker's memory.
  const scale = Math.min(
    pdf ? 3 : Math.min(2, Math.max(1, 1600 / Math.max(width, height))),
    Math.sqrt(4000000 / (width * height)),
    2600 / Math.max(width, height),
  );
  const w = Math.floor(width * scale),
    h = Math.floor(height * scale);
  if (Math.min(w, h) < 16) throw Error("Page is too narrow to scan.");
  return { width: w, height: h, scale };
}
export function graySamples(source) {
  const gray = new Uint8Array(source.length / 4);
  for (let i = 0; i < gray.length; i++) {
    const p = i * 4;
    gray[i] =
      (source[p] * 77 + source[p + 1] * 150 + source[p + 2] * 29 + 128) >> 8;
  }
  return gray;
}
export async function readPage(job, file, num, decodePhoto) {
  let bitmap, page;
  const canvas = document.createElement("canvas");
  try {
    let source;
    if (job.pdf) {
      page = await job.pdf.getPage(num);
      source = page.getViewport({ scale: 1 });
    } else {
      try {
        bitmap = await decodePhoto(file);
      } catch {
        throw Error("Choose readable JPEG, PNG or WebP images.");
      }
      source = bitmap;
    }
    job.check();
    const { width, height, scale } = rasterSize(
      source.width,
      source.height,
      !!page,
    );
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Could not draw the page. Use a smaller image.");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    if (page) {
      job.paint = page.render({
        canvasContext: ctx,
        viewport: page.getViewport({ scale }),
        background: "rgb(255,255,255)",
      });
      await job.paint.promise;
    } else {
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, width, height);
    }
    job.check();
    return {
      width,
      height,
      gray: graySamples(ctx.getImageData(0, 0, width, height).data),
    };
  } finally {
    job.paint = null;
    page?.cleanup();
    bitmap?.close?.();
    canvas.width = 0;
  }
}
