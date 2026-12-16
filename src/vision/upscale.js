import { mergeRGB } from "./detail.js";
// The model accepts 224 × 224 luminance tiles. Discard eight source pixels
// of context on every edge, keeping neighboring tile seams out of the image.
// This function is serialized into the same verified worker as the other models.
export async function enhanceTiles(
  ort,
  session,
  { input, width, height },
  progress,
) {
  const size = 224,
    halo = 8,
    step = size - 2 * halo;
  const output = new Uint8ClampedArray(width * height * 9);
  const tile = new Float32Array(size * size);
  const total = Math.ceil(width / step) * Math.ceil(height / step);
  let done = 0;
  for (let y = 0; y < height; y += step)
    for (let x = 0; x < width; x += step) {
      for (let r = 0; r < size; r++) {
        const src = Math.max(0, Math.min(height - 1, y + r - halo)) * width;
        for (let c = 0; c < size; c++) {
          const col = Math.max(0, Math.min(width - 1, x + c - halo));
          tile[r * size + c] = input[src + col];
        }
      }
      const outputs = await session.run({
        [session.inputNames[0]]: new ort.Tensor("float32", tile, [
          1,
          1,
          size,
          size,
        ]),
      });
      const values = outputs[session.outputNames[0]].data;
      if (values.length !== size * size * 9) throw Error("Invalid tile");
      const rows = 3 * Math.min(step, height - y),
        cols = 3 * Math.min(step, width - x);
      for (let r = 0; r < rows; r++) {
        const dst = (3 * y + r) * 3 * width + 3 * x;
        const src = (3 * halo + r) * 3 * size + 3 * halo;
        for (let c = 0; c < cols; c++) output[dst + c] = 255 * values[src + c];
      }
      progress(++done, total);
    }
  return output;
}

export function luminance(bytes) {
  const input = new Float32Array(bytes.length / 4);
  for (let i = 0; i < input.length; i++) {
    const k = i * 4,
      a = bytes[k + 3] / 255;
    input[i] =
      1 -
      a +
      (a * (0.299 * bytes[k] + 0.587 * bytes[k + 1] + 0.114 * bytes[k + 2])) /
        255;
  }
  return input;
}

// Apply only the predicted brightness residual. Preserve spatially resampled
// chroma and alpha, attenuating detail near transparent boundaries.
export function mergeLuma(rgba, prediction, strength = 1) {
  for (let i = 0; i < prediction.length; i++) {
    const k = 4 * i,
      a = rgba[k + 3] / 255;
    if (!a) continue;
    const y = 0.299 * rgba[k] + 0.587 * rgba[k + 1] + 0.114 * rgba[k + 2];
    const d = (prediction[i] - ((1 - a) * 255 + a * y)) * a * strength;
    rgba[k] += d;
    rgba[k + 1] += d;
    rgba[k + 2] += d;
  }
  return rgba;
}

export function checkDimensions(width, height, factor = 3) {
  const hd = factor === 2;
  const side = hd ? 3200 : 1600;
  if (
    ![2, 3, 4].includes(factor) ||
    ![width, height].every(
      (v) => Number.isSafeInteger(v) && v >= 1 && v <= side,
    ) ||
    width * height > (hd ? 4_000_000 : 1_000_000)
  )
    throw Error(
      hd
        ? "Use a picture up to 4 megapixels with at most 3,200 pixels on each side."
        : "Use a picture up to 1 megapixel with at most 1,600 pixels on each side, or use Vision Max at 2×.",
    );
}
export function prepareLuma(img) {
  const { width, height } = img;
  checkDimensions(width, height);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d");
  if (!ctx) throw Error("Could not prepare the image.");
  try {
    ctx.drawImage(img, 0, 0);
    return {
      input: luminance(ctx.getImageData(0, 0, width, height).data),
      width,
      height,
    };
  } finally {
    c.width = 0;
  }
}
export function enhancedImage(img, prediction, factor = 3) {
  const canvas = document.createElement("canvas");
  const w = (canvas.width = factor * img.width),
    h = (canvas.height = factor * img.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Use a smaller photo.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  const rgba = ctx.getImageData(0, 0, w, h);
  if (factor !== 3) mergeRGB(rgba.data, prediction);
  else mergeLuma(rgba.data, prediction);
  ctx.putImageData(rgba, 0, 0);
  return canvas;
}
export function compareDetail(
  canvas,
  mode,
  original,
  enhanced,
  { x = 50, y = 50, split = 50 } = {},
) {
  const w = enhanced.width,
    h = enhanced.height;
  const factor = Math.min(1, 960 / Math.max(w, h));
  const targetW = (canvas.width =
    mode === 0 ? Math.max(1, Math.round(w * factor)) : Math.min(w, 540));
  const targetH = (canvas.height =
    mode === 0 ? Math.max(1, Math.round(h * factor)) : Math.min(h, 325));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Could not show the enhanced picture.");
  ctx.imageSmoothingQuality = "high";
  if (mode === 0) return ctx.drawImage(enhanced, 0, 0, targetW, targetH);
  const dx = Math.floor(((targetW - w) * (mode === 3 ? x : 50)) / 100),
    dy = Math.floor(((targetH - h) * (mode === 3 ? y : 50)) / 100);
  if (mode !== 3)
    return ctx.drawImage(mode === 1 ? enhanced : original, dx, dy, w, h);
  // Two disjoint clips keep transparent areas from blending. Draw only on
  // the preview surface, never on the full-resolution export.
  const divider = Math.round((targetW * split) / 100);
  for (const [source, left, width] of [
    [original, 0, divider],
    [enhanced, divider, targetW - divider],
  ]) {
    if (!width) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, width, targetH);
    ctx.clip();
    ctx.drawImage(source, dx, dy, w, h);
    ctx.restore();
  }
  if (divider > 0 && divider < targetW) {
    ctx.fillStyle = "#111";
    ctx.fillRect(divider - 1, 0, 2, targetH);
    ctx.fillStyle = "#fff";
    ctx.fillRect(divider, 0, 1, targetH);
  }
}

export function prepareRGB(img, factor = 4) {
  const { width, height } = img;
  checkDimensions(width, height, factor);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  try {
    const ctx = c.getContext("2d");
    if (!ctx) throw Error("Could not open the image.");
    ctx.drawImage(img, 0, 0);
    return {
      width,
      height,
      factor,
      input: ctx.getImageData(0, 0, width, height).data,
    };
  } finally {
    c.width = 0;
  }
}
