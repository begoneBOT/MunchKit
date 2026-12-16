import { unzlibSync } from "fflate";
export function limitImage(width, height) {
  if (
    ![width, height].every(
      (v) => Number.isSafeInteger(v) && v >= 1 && v <= 16000,
    ) ||
    width * height > 32000000
  )
    throw Error(
      "Use HEIC or TIFF up to 32 megapixels and 16,000 pixels per side.",
    );
}
function check(ok) {
  if (!ok) throw Error("Incomplete or unsupported TIFF.");
}

// A TIFF LZW stream packs the most significant bits first and raises the
// code width one dictionary slot earlier than the GIF convention.
function lzw(bytes, n) {
  const prefix = new Uint16Array(4096),
    suffix = new Uint8Array(4096);
  const out = new Uint8Array(n),
    stack = new Uint8Array(4097);
  let pos = 0,
    bit = 0,
    next = 258,
    width = 9,
    last = -1,
    first;
  while (pos < n) {
    check(bit + width <= bytes.length * 8);
    const p = bit >>> 3;
    let value =
      (((bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2]) >>>
        (24 - width - (bit & 7))) &
      ((1 << width) - 1);
    bit += width;
    if (value === 256) {
      next = 258;
      width = 9;
      last = -1;
      continue;
    }
    check(value !== 257 && value <= next);
    const code = value;
    let depth = 0;
    if (value === next) {
      check(last >= 0);
      stack[depth++] = first;
      value = last;
    }
    while (value >= 258) {
      stack[depth++] = suffix[value];
      value = prefix[value];
    }
    check(value < 256 && pos + depth < n);
    out[pos++] = first = value;
    while (depth) out[pos++] = stack[--depth];
    if (last >= 0 && next < 4096) {
      prefix[next] = last;
      suffix[next++] = first;
      if (next === (1 << width) - 1 && width < 12) width++;
    }
    last = code;
  }
  return out;
}
function strip(bytes, compression, n) {
  if (compression === 1) {
    check(bytes.length >= n);
    return bytes.subarray(0, n);
  }
  if (compression === 5) return lzw(bytes, n);
  if (compression === 8 || compression === 32946) {
    const output = unzlibSync(bytes, { out: new Uint8Array(n + 1) });
    check(output.length === n);
    return output;
  }
  check(compression === 32773);
  const out = new Uint8Array(n);
  let i = 0,
    j = 0;
  while (j < n) {
    check(i < bytes.length);
    const k = bytes[i++];
    if (k === 128) continue;
    const count = k < 128 ? k + 1 : 257 - k;
    check(j + count <= n);
    if (k < 128) {
      check(i + count <= bytes.length);
      out.set(bytes.subarray(i, i + count), j);
      i += count;
    } else {
      check(i < bytes.length);
      out.fill(bytes[i++], j, j + count);
    }
    j += count;
  }
  return out;
}

// Read the first image directory only. Ignore unrelated metadata and dereference
// only bounded arrays of unsigned SHORT/LONG values from the required tags.
export function decodeTiff(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const le = v.getUint16(0) === 0x4949;
  const u16 = (i) => v.getUint16(i, le),
    u32 = (i) => v.getUint32(i, le);
  check((le || u16(0) === 0x4d4d) && u16(2) === 42);
  const start = u32(4),
    count = u16(start),
    fields = new Map();
  check(start >= 8 && count <= 4096 && start + 2 + 12 * count <= bytes.length);
  for (let i = 0; i < count; i++) {
    const p = start + 2 + i * 12;
    fields.set(u16(p), p);
  }
  function read(tag, length = 1, fallback) {
    if (!fields.has(tag)) return fallback;
    const p = fields.get(tag),
      type = u16(p + 2),
      size = type === 3 ? 2 : 4;
    check((type === 3 || type === 4) && u32(p + 4) === length);
    const ptr = length * size > 4 ? u32(p + 8) : p + 8;
    const get = (i) => (size === 2 ? u16(ptr + 2 * i) : u32(ptr + 4 * i));
    return length === 1 ? get(0) : Array.from({ length }, (_, i) => get(i));
  }
  const w = read(256),
    h = read(257);
  limitImage(w, h);
  const photo = read(262),
    comps = photo === 2 ? 3 : 1,
    channels = read(277, 1, 1);
  const orientation = read(274, 1, 1),
    rows = read(278, 1, h),
    compression = read(259, 1, 1);
  const predictor = read(317, 1, 1),
    extra = read(338);
  check(
    photo <= 2 &&
      (channels === comps || channels === comps + 1) &&
      rows > 0 &&
      orientation >= 1 &&
      orientation <= 8 &&
      read(284, 1, 1) === 1 &&
      read(266, 1, 1) === 1 &&
      (predictor === 1 || predictor === 2),
  );
  const bits = [read(258, channels)].flat();
  check(
    (bits[0] === 8 || bits[0] === 16) &&
      bits.every((b) => b === bits[0]) &&
      [read(339, channels, 1)].flat().every((v) => v === 1),
  );
  const unit = bits[0] / 8,
    mask = unit === 1 ? 255 : 65535;
  const strips = Math.ceil(h / rows);
  const offsets = [read(273, strips)].flat(),
    sizes = [read(279, strips)].flat();
  const width = orientation > 4 ? h : w,
    height = orientation > 4 ? w : h;
  const data = new Uint8ClampedArray(w * h * 4),
    pixel = new Uint16Array(4);
  let consumed = 0;
  for (let i = 0; i < strips; i++) {
    const n = Math.min(rows, h - i * rows);
    const pos = offsets[i],
      len = sizes[i];
    consumed += len;
    check(pos + len <= bytes.length && consumed <= bytes.length);
    const body = strip(
      bytes.subarray(pos, pos + len),
      compression,
      n * w * channels * unit,
    );
    const s = new DataView(body.buffer, body.byteOffset, body.byteLength);
    let offset = 0;
    for (let r = 0; r < n; r++) {
      const y = i * rows + r;
      for (let x = 0; x < w; x++) {
        for (let c = 0; c < channels; c++) {
          const value = unit === 1 ? body[offset] : s.getUint16(offset, le);
          pixel[c] = (value + (predictor === 2 && x ? pixel[c] : 0)) & mask;
          offset += unit;
        }
        const a = channels > comps ? pixel[comps] : mask;
        const m = extra === 1 ? (a ? 255 / a : 0) : 255 / mask;
        const sx =
          orientation === 2 ||
          orientation === 3 ||
          orientation === 7 ||
          orientation === 8
            ? w - 1 - x
            : x;
        const sy =
          orientation === 3 ||
          orientation === 4 ||
          orientation === 6 ||
          orientation === 7
            ? h - 1 - y
            : y;
        const dst = 4 * (orientation > 4 ? sx * h + sy : sy * w + sx);
        data[dst] = (photo === 0 ? mask - pixel[0] : pixel[0]) * m;
        data[dst + 1] = photo === 2 ? pixel[1] * m : data[dst];
        data[dst + 2] = photo === 2 ? pixel[2] * m : data[dst];
        data[dst + 3] = (a * 255) / mask;
      }
    }
  }
  return { width, height, data };
}
