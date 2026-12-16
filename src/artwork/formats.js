import { kind, ascii } from "../tag/images.js";

export function physicalPixels(value, unit, dpi) {
  const px = Math.round(
    (value * dpi) / { mm: 25.4, cm: 2.54, in: 1, px: dpi }[unit],
  );
  if (!Number.isSafeInteger(px) || px < 1 || px > 8192)
    throw Error("Each side must be 1–8,192 pixels. Check the size and DPI.");
  return px;
}
export function pageGrid(w, h, paper, dpi) {
  const mm = (v) => physicalPixels(v, "mm", dpi);
  const [width, height] =
    paper === "A4"
      ? [mm(210), mm(297)]
      : [Math.round(8.5 * dpi), Math.round(11 * dpi)];
  const gap = mm(3),
    margin = mm(8);
  const fit = (side, tile) =>
    Math.floor((side - 2 * margin + gap) / (tile + gap));
  const cols = fit(width, w),
    rows = fit(height, h);
  if (!cols || !rows)
    throw Error("The photo must fit on the selected page with 8 mm margins.");
  if (rows * cols > 100)
    throw Error("Use a larger picture to fit up to 100 copies.");
  return {
    width,
    height,
    cols,
    rows,
    gap,
    x: Math.floor((width - cols * (w + gap) + gap) / 2),
    y: Math.floor((height - rows * (h + gap) + gap) / 2),
  };
}
// Replace any browser-supplied physical resolution before the first IDAT.
// Only freshly encoded canvas PNG files reach this helper.
export function withDensity(bytes, dpi) {
  if (kind(bytes) !== "PNG" || !Number.isInteger(dpi) || dpi < 36 || dpi > 1200)
    throw Error("Use a PNG with 36–1,200 DPI.");
  const chunk = new Uint8Array(21),
    view = new DataView(chunk.buffer),
    ppm = Math.round(dpi / 0.0254);
  view.setUint32(0, 9);
  chunk.set([112, 72, 89, 115], 4);
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1;
  let crc = -1;
  for (let i = 4; i < 17; i++) {
    crc ^= chunk[i];
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(17, ~crc);
  const source = new DataView(bytes.buffer, bytes.byteOffset, bytes.length),
    parts = [bytes.subarray(0, 8)];
  for (let p = 8; p + 12 <= bytes.length;) {
    const end = p + source.getUint32(p) + 12,
      type = ascii(bytes, p + 4, 4);
    if (end > bytes.length) break;
    if (type === "IDAT")
      return new Blob([...parts, chunk, bytes.subarray(p)], {
        type: "image/png",
      });
    if (type !== "pHYs") parts.push(bytes.subarray(p, end));
    p = end;
  }
  throw Error("Missing PNG image data.");
}
// ICO files may store independent PNG frames, including a 256 px frame
// whose width and height are represented as zero in the directory.
export function ico(frames) {
  const header = new Uint8Array(6 + frames.length * 16),
    view = new DataView(header.buffer);
  view.setUint16(2, 1, true);
  view.setUint16(4, frames.length, true);
  let offset = header.length;
  frames.forEach(({ size, blob }, i) => {
    const p = 6 + 16 * i;
    header[p] = header[p + 1] = size % 256;
    view.setUint16(p + 4, 1, true);
    view.setUint16(p + 6, 32, true);
    view.setUint32(p + 8, blob.size, true);
    view.setUint32(p + 12, offset, true);
    offset += blob.size;
  });
  return new Blob([header, ...frames.map((f) => f.blob)], {
    type: "image/x-icon",
  });
}

const max = 4 * 1024 ** 2;
export function media(bytes) {
  if (!bytes.length || bytes.length > max)
    throw Error("Use a non-empty image up to 4 MiB.");
  const type = { PNG: "png", JPEG: "jpeg", WebP: "webp" }[kind(bytes)];
  if (!type) throw Error("Use a PNG, JPEG or WebP picture.");
  return "image/" + type;
}
export function toData(bytes) {
  const mime = media(bytes);
  let s = "";
  for (let p = 0; p < bytes.length; p += 32768)
    s += String.fromCharCode(...bytes.subarray(p, p + 32768));
  return "data:" + mime + ";base64," + btoa(s);
}
export function fromData(value) {
  if (value.length > 6000000)
    throw Error("Use a Base64 string up to 6 million characters.");
  const data = value
    .trim()
    .replace(/^data:image\/(png|jpe?g|webp);base64,/i, "");
  let s;
  try {
    s = atob(data);
  } catch {
    throw Error("Paste raw Base64 or an image data URL.");
  }
  const bytes = Uint8Array.from(s, (x) => x.charCodeAt(0));
  return new Blob([bytes], { type: media(bytes) });
}

// Machado, Oliveira & Fernandes (2009), severity 1.0, linear RGB.
// https://multicolorfits.readthedocs.io/en/master/_modules/multicolorfits/core/colormix.html
export const matrices = {
  Deuteranopia: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182,
    0.04294, 0.968881,
  ],
  Protanopia: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882,
    -0.048116, 1.051998,
  ],
  Tritanopia: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733,
    0.691367, 0.3039,
  ],
  Monochrome: Array(3).fill([0.2126, 0.7152, 0.0722]).flat(),
};
const linear = Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});
export function simulate(d, mode) {
  const m = matrices[mode];
  for (let i = 0; i < d.length; i += 4) {
    const r = linear[d[i]],
      g = linear[d[i + 1]],
      b = linear[d[i + 2]];
    for (let j = 0; j < 3; j++) {
      const p = j * 3,
        x = m[p] * r + m[p + 1] * g + m[p + 2] * b;
      d[i + j] =
        255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
    }
  }
}
export function isolateInk(d, hex, cutoff) {
  const [r, g, b] = hex
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
  for (let i = 0; i < d.length; i += 4) {
    const light = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
    d[i + 3] *= Math.min(1, Math.max(0, (cutoff - light) / 50));
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
}
