import { PDFArray, PDFDict } from "pdf-lib";
import { zlibSync, strToU8 } from "fflate";
import { crc32 } from "../bench/archive.js";
import { pages } from "../core.js";
import {
  load,
  read,
  numeric,
  filter,
  assert,
  boundedBytes,
  MiB,
} from "./common.js";

function chunk(key, bytes) {
  const result = new Uint8Array(bytes.length + 12),
    view = new DataView(result.buffer);
  view.setUint32(0, bytes.length);
  result.set(strToU8(key), 4);
  result.set(bytes, 8);
  view.setUint32(bytes.length + 8, crc32(result.subarray(4, bytes.length + 8)));
  return result;
}

// Build the PNG directly from decoded samples. Avoid a canvas round trip that
// would discard RGB data under transparent pixels or alter low-alpha colors.
function png(w, h, channels, color, alpha) {
  const header = new Uint8Array(13),
    dv = new DataView(header.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  header[8] = 8;
  header[9] = (channels === 3 ? 2 : 0) + (alpha ? 4 : 0);
  const pixels = new Uint8Array(h * (1 + w * (channels + (alpha ? 1 : 0))));
  let i = 0,
    j = 0;
  for (let n = 0; n < w * h; n++) {
    if (n % w === 0) j++;
    for (let c = 0; c < channels; c++) pixels[j++] = color[i++];
    if (alpha) pixels[j++] = alpha[n];
  }
  const sections = [
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
    chunk("IHDR", header),
    chunk("IDAT", zlibSync(pixels, { level: 3 })),
    chunk("IEND", new Uint8Array()),
  ];
  const result = new Uint8Array(
    sections.reduce((n, section) => n + section.length, 0),
  );
  let pos = 0;
  for (const section of sections) {
    result.set(section, pos);
    pos += section.length;
  }
  return result;
}
function paeth(a, b, c) {
  const p = a + b - c,
    da = Math.abs(p - a),
    db = Math.abs(p - b),
    dc = Math.abs(p - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

async function samples(image, w, h, channels) {
  const d = image.dict;
  assert(
    numeric(d, "BitsPerComponent") === 8,
    "Only 8-bit samples can be rebuilt.",
  );
  // A soft mask may explicitly declare the same [0 1] mapping as the default.
  const map = read(d, "Decode");
  assert(
    !map ||
      (map instanceof PDFArray &&
        map.size() === 2 * channels &&
        map.asArray().every((_, i) => map.lookup(i)?.asNumber?.() === i % 2)),
    "Custom sample mapping.",
  );
  let args = read(d, "DecodeParms");
  if (args instanceof PDFArray) args = args.lookup(0);
  const predictor = numeric(args, "Predictor") ?? 1;
  assert(
    predictor === 1 || predictor === 2 || (predictor >= 10 && predictor <= 15),
    "Unsupported predictor.",
  );
  if (predictor !== 1)
    assert(
      (numeric(args, "Columns") ?? 1) === w &&
        (numeric(args, "Colors") ?? 1) === channels &&
        (numeric(args, "BitsPerComponent") ?? 8) === 8,
      "Predictor dimensions differ.",
    );
  const stride = w * channels,
    total = h * (stride + (predictor >= 10 ? 1 : 0));
  const data = await boundedBytes(image, total);
  assert(data.length === total, "Pixel data length does not match dimensions.");
  if (predictor === 1) return data;
  const out = new Uint8Array(h * stride);
  let i = 0,
    j = 0;
  for (let y = 0; y < h; y++) {
    const mode = predictor === 2 ? 1 : data[i++];
    assert(mode <= 4, "Invalid predictor row.");
    for (let x = 0; x < stride; x++, j++) {
      const a = x >= channels ? out[j - channels] : 0,
        b = y ? out[j - stride] : 0,
        c = y && x >= channels ? out[j - stride - channels] : 0;
      const diff =
        mode === 4
          ? paeth(a, b, c)
          : mode === 3
            ? Math.floor((a + b) / 2)
            : mode === 2
              ? b
              : mode === 1
                ? a
                : 0;
      out[j] = data[i++] + diff;
    }
  }
  return out;
}

function jpegSize(data) {
  if (data[0] !== 255 || data[1] !== 216) return;
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  for (let i = 2; i < data.length - 8;) {
    if (data[i++] !== 255) return;
    while (data[i] === 255) i++;
    const marker = data[i++];
    if (marker === 218 || marker === 217 || i + 7 > data.length) return;
    const len = view.getUint16(i);
    if (len < 2 || i + len > data.length) return;
    if (
      marker >= 192 &&
      marker <= 207 &&
      ![196, 200, 204].includes(marker) &&
      len >= 7
    )
      return [view.getUint16(i + 5), view.getUint16(i + 3)];
    i += len;
  }
}

const dimensions = (d) => [numeric(d, "Width"), numeric(d, "Height")];
async function extract(image, w, h, budget) {
  const d = image.dict,
    kind = filter(d);
  assert(
    Number.isSafeInteger(w) && Number.isSafeInteger(h) && w > 0 && h > 0,
    "Invalid image dimensions.",
  );
  assert(!read(d, "ImageMask")?.asBoolean?.(), "Stencil mask.");
  if (kind === "DCTDecode" || kind === "DCT") {
    const size = jpegSize(image.contents);
    assert(
      size && w === size[0] && h === size[1],
      "Incomplete JPEG or mismatched dimensions.",
    );
    return {
      extension: "jpg",
      data: image.contents,
      note:
        "Original JPEG stream" +
        (read(d, "SMask") || read(d, "Mask") || read(d, "Decode")
          ? " • separate mask or color instructions omitted"
          : ""),
    };
  }
  assert(
    ["Raw", "FlateDecode", "Fl"].includes(kind),
    "Unsupported filter • " + kind,
  );
  const cs = read(d, "ColorSpace")?.decodeText?.();
  const channels = cs === "DeviceGray" ? 1 : cs === "DeviceRGB" ? 3 : 0;
  assert(channels, "Unsupported color space • " + (cs || "complex or missing"));
  assert(!read(d, "Mask"), "Explicit or color-key mask.");
  assert(
    w * h <= 8000000 && w <= 32000 && h <= 32000,
    "Over the 8 MP or 32,000-pixel side limit.",
  );
  assert(budget.pixels + w * h <= 40000000, "Run limit of 40 MP reached.");
  budget.pixels += w * h;
  const soft = read(d, "SMask");
  let alpha;
  if (soft) {
    assert(
      soft.dict &&
        read(soft.dict, "ColorSpace")?.decodeText?.() === "DeviceGray" &&
        !read(soft.dict, "Matte") &&
        numeric(soft.dict, "Width") === w &&
        numeric(soft.dict, "Height") === h,
      "Unsupported transparency mask.",
    );
    alpha = await samples(soft, w, h, 1);
  }
  const data = await samples(image, w, h, channels);
  return {
    extension: "png",
    data: png(w, h, channels, data, alpha),
    note: "PNG from " + cs + " samples" + (alpha ? " and alpha mask" : ""),
  };
}

export async function imageAssets(bytes, range = "", check = () => {}) {
  const doc = await load(bytes);
  assert(range.length < 4096, "Use a shorter page range.");
  const indices = new Set(pages(range, doc.getPageCount()));
  assert(indices.size <= 500, "Choose up to 500 pages.");
  const found = new Map();
  let visited = 0;
  for (const index of indices) {
    const seen = new Set();
    const resources = doc.getPage(index).node.Resources();
    function walk(dict, depth) {
      if (!dict || seen.has(dict)) return;
      seen.add(dict);
      assert(depth <= 24, "Nested form limit reached.");
      const objects = read(dict, "XObject");
      if (!(objects instanceof PDFDict)) return;
      for (const key of objects.keys()) {
        assert(++visited <= 60000, "Choose fewer pages or a simpler PDF.");
        const object = objects.lookup(key);
        const type = read(object?.dict, "Subtype")?.decodeText?.();
        if (type === "Image") {
          if (!found.has(object)) found.set(object, new Set());
          found.get(object).add(index + 1);
          assert(
            found.size <= 200,
            "Select fewer pages. Up to 200 distinct images per run.",
          );
        } else if (type === "Form")
          walk(read(object.dict, "Resources"), depth + 1);
      }
    }
    walk(resources, 0);
  }
  const assets = [],
    budget = { pixels: 0 };
  let total = 0;
  for (const [image, locations] of found) {
    check();
    const [w, h] = dimensions(image.dict);
    const item = { id: assets.length + 1, w, h, pages: [...locations] };
    try {
      const result = await extract(image, w, h, budget);
      assert(
        total + result.data.length <= 48 * MiB,
        "ZIP limit of 48 MiB reached.",
      );
      total += result.data.length;
      item.name =
        "image-" + String(item.id).padStart(3, "0") + "." + result.extension;
      item.data = result.data;
      item.note = result.note;
    } catch (e) {
      item.note = "Skipped • " + e.message;
    }
    assets.push(item);
    if (assets.length % 5 === 0)
      await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return assets;
}
