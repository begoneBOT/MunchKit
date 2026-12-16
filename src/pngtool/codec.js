import { zlibSync } from "fflate";
import { crc32 } from "../bench/archive.js";

export const maxBytes = 24 * 1024 ** 2;
const signature = Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10);
const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
function check(ok, message = "Damaged or invalid PNG.") {
  if (!ok) throw Error(message);
}
function join(parts) {
  const out = new Uint8Array(parts.reduce((total, p) => total + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
function chunk(name, data = new Uint8Array()) {
  const out = new Uint8Array(data.length + 12),
    view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(name), 4);
  out.set(data, 8);
  view.setUint32(data.length + 8, crc32(out.subarray(4, -4)));
  return out;
}
function parse(bytes) {
  check(bytes.length <= maxBytes, "Choose a PNG up to 24 MiB.");
  check(
    signature.every((b, i) => bytes[i] === b),
    "Choose a PNG file.",
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ids = [],
    keep = [];
  let width,
    height,
    depth,
    type,
    palette,
    alpha,
    closed = false,
    count = 0;
  for (let pos = 8; pos + 12 <= bytes.length;) {
    const size = view.getUint32(pos),
      end = pos + 12 + size;
    check(end <= bytes.length && ++count <= 8192);
    const name = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    check(/^[a-zA-Z]{2}[A-Z][a-zA-Z]$/.test(name));
    check(
      crc32(bytes.subarray(pos + 4, end - 4)) === view.getUint32(end - 4),
      "Damaged PNG chunk. Checksum mismatch.",
    );
    const data = bytes.subarray(pos + 8, end - 4);
    if (name === "IHDR") {
      check(pos === 8 && size === 13);
      width = view.getUint32(pos + 8);
      height = view.getUint32(pos + 12);
      depth = data[8];
      type = data[9];
      check(
        width &&
          height &&
          width <= 16384 &&
          height <= 16384 &&
          width * height <= 6000000,
        "Choose up to 6 million pixels and 16,384 pixels per side.",
      );
      check(channels[type] && data[10] === 0 && data[11] === 0);
      check(
        depth === 8 || ([0, 3].includes(type) && [1, 2, 4].includes(depth)),
        "Choose an 8-bit or lower PNG. 16-bit samples are unsupported.",
      );
      check(!data[12], "Choose a non-interlaced PNG.");
    } else {
      check(width);
      if (ids.length && name !== "IDAT") closed = true;
      if (name === "PLTE") {
        check(
          !ids.length &&
            !palette &&
            !alpha &&
            ![0, 4].includes(type) &&
            size &&
            size % 3 === 0 &&
            size <= 768,
        );
        if (type === 3) check(size <= 3 * (1 << depth));
        palette = data;
      } else if (name === "tRNS") {
        check(!ids.length && !alpha);
        if (type === 3) check(palette && size && size <= palette.length / 3);
        else if (type === 0)
          check(size === 2 && !data[0] && data[1] < 1 << depth);
        else
          check(type === 2 && size === 6 && !data[0] && !data[2] && !data[4]);
        alpha = data;
      } else if (name === "IDAT") {
        check(!closed && (type !== 3 || palette));
        ids.push(data);
      } else if (name === "IEND") {
        check(ids.length && size === 0 && end === bytes.length);
        return { width, height, depth, type, palette, alpha, keep, ids };
      } else if (["acTL", "fcTL", "fdAT"].includes(name)) {
        throw Error("Choose a still PNG. Animated PNGs are unsupported.");
      } else if (
        [
          "sRGB",
          "iCCP",
          "gAMA",
          "cHRM",
          "pHYs",
          "eXIf",
          "cICP",
          "mDCV",
          "cLLI",
        ].includes(name)
      ) {
        // Preserve color interpretation, density and embedded orientation.
        keep.push(bytes.subarray(pos, end));
      } else
        check(name[0] === name[0].toLowerCase(), "Unknown critical PNG chunk.");
    }
    pos = end;
  }
  throw Error("Incomplete PNG.");
}

// Bound inflation to the exact number of scanline bytes in the validated header.
async function inflate(parts, size, active) {
  check(
    globalThis.DecompressionStream,
    "Open this tool in a browser with deflate decompression.",
  );
  const output = new Uint8Array(size);
  const reader = new Blob(parts)
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let offset = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!active() || offset + value.length > size) throw Error();
      output.set(value, offset);
      offset += value.length;
    }
    check(offset === size);
    return output;
  } catch {
    await reader.cancel().catch(() => {});
    throw Error("Invalid PNG data or unexpected scanline length.");
  }
}

function paeth(a, b, c) {
  const da = Math.abs(b - c),
    db = Math.abs(a - c),
    dc = Math.abs(a + b - 2 * c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

export async function decodePNG(bytes, active = () => true) {
  const { width, height, depth, type, palette, alpha, keep, ids } =
    parse(bytes);
  const stride = Math.ceil((width * depth * channels[type]) / 8),
    step = channels[type];
  const raw = await inflate(ids, (stride + 1) * height, active);
  const rgba = new Uint8Array(width * height * 4);
  const mask = (1 << depth) - 1;
  let p = 0;
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1) + 1,
      filter = raw[row - 1];
    check(filter <= 4, "Unknown PNG scanline filter.");
    if (filter)
      for (let x = 0; x < stride; x++) {
        const i = row + x;
        const a = x >= step ? raw[i - step] : 0,
          b = y ? raw[i - stride - 1] : 0,
          c = x >= step && y ? raw[i - stride - step - 1] : 0;
        raw[i] +=
          filter === 1
            ? a
            : filter === 2
              ? b
              : filter === 3
                ? (a + b) >> 1
                : paeth(a, b, c);
      }
    for (let x = 0; x < width; x++, p += 4) {
      const i = row + x * step;
      if (type === 3 || type === 0) {
        const k =
          (raw[row + ((x * depth) >> 3)] >> (8 - depth - ((x * depth) & 7))) &
          mask;
        if (type === 3) {
          check(3 * k < palette.length, "Invalid PNG palette index.");
          rgba[p] = palette[3 * k];
          rgba[p + 1] = palette[3 * k + 1];
          rgba[p + 2] = palette[3 * k + 2];
          rgba[p + 3] = alpha?.[k] ?? 255;
        } else {
          rgba[p] = rgba[p + 1] = rgba[p + 2] = (k * 255) / mask;
          rgba[p + 3] = alpha?.[1] === k ? 0 : 255;
        }
      } else if (type === 4) {
        rgba[p] = rgba[p + 1] = rgba[p + 2] = raw[i];
        rgba[p + 3] = raw[i + 1];
      } else {
        rgba[p] = raw[i];
        rgba[p + 1] = raw[i + 1];
        rgba[p + 2] = raw[i + 2];
        rgba[p + 3] =
          type === 6
            ? raw[i + 3]
            : alpha &&
                alpha[1] === raw[i] &&
                alpha[3] === raw[i + 1] &&
                alpha[5] === raw[i + 2]
              ? 0
              : 255;
      }
    }
  }
  return { width, height, rgba, keep, gray: type === 0 || type === 4 };
}

// Choose a predictor independently on each row by summing absolute signed residuals.
function scanlines(samples, stride, step, adaptive) {
  const raw = new Uint8Array(samples.length + samples.length / stride);
  const scores = new Float64Array(5);
  for (
    let i = 0, start = 0;
    i < samples.length;
    i += stride, start += stride + 1
  ) {
    let filter = 0;
    if (adaptive) {
      scores.fill(0);
      for (let x = 0; x < stride; x++) {
        const at = i + x,
          v = samples[at],
          a = x >= step ? samples[at - step] : 0,
          b = i ? samples[at - stride] : 0,
          c = i && x >= step ? samples[at - stride - step] : 0;
        scores[0] += Math.abs((v << 24) >> 24);
        scores[1] += Math.abs(((v - a) << 24) >> 24);
        scores[2] += Math.abs(((v - b) << 24) >> 24);
        scores[3] += Math.abs(((v - ((a + b) >> 1)) << 24) >> 24);
        scores[4] += Math.abs(((v - paeth(a, b, c)) << 24) >> 24);
      }
      for (let f = 1; f < 5; f++) if (scores[f] < scores[filter]) filter = f;
    }
    raw[start] = filter;
    if (!filter) {
      raw.set(samples.subarray(i, i + stride), start + 1);
      continue;
    }
    for (let x = 0; x < stride; x++) {
      const at = i + x,
        a = x >= step ? samples[at - step] : 0,
        b = i ? samples[at - stride] : 0,
        c = i && x >= step ? samples[at - stride - step] : 0;
      raw[start + x + 1] =
        samples[at] -
        (filter === 1
          ? a
          : filter === 2
            ? b
            : filter === 3
              ? (a + b) >> 1
              : paeth(a, b, c));
    }
  }
  return raw;
}

function indexed({ width, height, rgba }) {
  // Keep transparent RGB too. Pairing exact RGBA values avoids a canvas
  // premultiplication round trip that would discard hidden color values.
  const keys = new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length / 4);
  const colors = new Map(),
    entries = [];
  for (let p = 0; p < keys.length; p++) {
    if (!colors.has(keys[p])) {
      if (colors.size === 256) return;
      entries.push(p);
      colors.set(keys[p], 0);
    }
  }
  entries.sort((a, b) => rgba[4 * a + 3] - rgba[4 * b + 3]);
  const palette = new Uint8Array(entries.length * 3),
    alpha = new Uint8Array(entries.length);
  let alphas = 0;
  entries.forEach((p, i) => {
    colors.set(keys[p], i);
    palette.set(rgba.subarray(p * 4, p * 4 + 3), 3 * i);
    alpha[i] = rgba[p * 4 + 3];
    if (alpha[i] !== 255) alphas = i + 1;
  });
  const depth =
    entries.length <= 2
      ? 1
      : entries.length <= 4
        ? 2
        : entries.length <= 16
          ? 4
          : 8;
  const stride = Math.ceil((width * depth) / 8),
    samples = new Uint8Array(height * stride);
  let p = 0;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      samples[y * stride + ((x * depth) >> 3)] |=
        colors.get(keys[p++]) << (8 - depth - ((x * depth) & 7));
    }
  const extra = [chunk("PLTE", palette)];
  if (alphas) extra.push(chunk("tRNS", alpha.subarray(0, alphas)));
  return { type: 3, depth, stride, samples, extra, colors: entries.length };
}

function direct({ width, rgba, gray }) {
  let transparent = false;
  for (let i = 3; i < rgba.length; i += 4)
    if (rgba[i] !== 255) {
      transparent = true;
      break;
    }
  const type = (gray ? 0 : 2) + (transparent ? 4 : 0);
  const samples =
    type === 6 ? rgba : new Uint8Array((rgba.length * channels[type]) / 4);
  if (type !== 6)
    for (let p = 0, i = 0; p < rgba.length; p += 4) {
      samples[i++] = rgba[p];
      if (!gray) {
        samples[i++] = rgba[p + 1];
        samples[i++] = rgba[p + 2];
      }
      if (transparent) samples[i++] = rgba[p + 3];
    }
  return { type, depth: 8, stride: width * channels[type], samples, extra: [] };
}

async function deflate(raw) {
  if (!globalThis.CompressionStream) return zlibSync(raw, { level: 8 });
  const stream = new Blob([raw])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  const data = new Uint8Array(await new Response(stream).arrayBuffer());
  if (raw.length > 512000) return data;
  const alternate = zlibSync(raw, { level: 9 });
  return alternate.length < data.length ? alternate : data;
}

export async function encodePNG(image, active) {
  const { width, height, keep, gray } = image;
  let best;
  const palette = !gray && indexed(image);
  for (const rep of [palette, direct(image)]) {
    if (!rep) continue;
    const { type, depth, stride, samples, extra, colors } = rep;
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    header[8] = depth;
    header[9] = type;
    let data;
    for (const adaptive of [true, false]) {
      check(active(), "Cancelled.");
      const bytes = await deflate(
        scanlines(samples, stride, channels[type], adaptive),
      );
      if (!data || bytes.length < data.length) data = bytes;
    }
    const bytes = join([
      signature,
      chunk("IHDR", header),
      ...keep,
      ...extra,
      chunk("IDAT", data),
      chunk("IEND"),
    ]);
    if (!best || bytes.length < best.bytes.length) best = { bytes, colors };
  }
  return best;
}
