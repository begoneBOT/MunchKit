import { decodePNG, encodePNG } from "./codec.js";

// Weighted median cuts within each alpha level preserve hard and soft edges.
// Use bounded 5-bit RGB bins and fall back to RGB precision control for
// images with more than eight distinct alpha levels.
function makePaletteReducer({ gray, rgba }) {
  if (gray) return;
  const levels = new Map();
  for (let i = 3; i < rgba.length; i += 4) {
    if (levels.has(rgba[i])) continue;
    if (levels.size >= 8) return;
    levels.set(rgba[i], levels.size);
  }
  const index = (i) =>
    (levels.get(rgba[i + 3]) << 15) |
    ((rgba[i] >> 3) << 10) |
    ((rgba[i + 1] >> 3) << 5) |
    (rgba[i + 2] >> 3);
  const bins = [],
    groups = Array.from(levels, () => []);
  for (let i = 0; i < rgba.length; i += 4) {
    const key = index(i);
    if (!bins[key]) {
      bins[key] = [0, 0, 0, 0];
      groups[key >> 15].push(bins[key]);
    }
    const cell = bins[key];
    cell[0] += rgba[i];
    cell[1] += rgba[i + 1];
    cell[2] += rgba[i + 2];
    cell[3]++;
  }
  const weights = [0.3, 0.59, 0.11];
  function box(cells) {
    const lo = [255, 255, 255],
      hi = [0, 0, 0];
    let count = 0;
    for (const cell of cells) {
      count += cell[3];
      for (let c = 0; c < 3; c++) {
        const v = cell[c] / cell[3];
        lo[c] = Math.min(lo[c], v);
        hi[c] = Math.max(hi[c], v);
      }
    }
    const ranges = weights.map((w, c) => w * (hi[c] - lo[c]) ** 2);
    const score = Math.max(...ranges);
    return {
      cells,
      count,
      axis: ranges.indexOf(score),
      priority: count * score,
    };
  }
  const buckets = groups.map(box),
    snapshots = new Map();
  for (const limit of [32, 128, 256]) {
    while (buckets.length < limit) {
      let b = 0;
      for (let i = 1; i < buckets.length; i++)
        if (buckets[i].priority > buckets[b].priority) b = i;
      const { cells, count, axis, priority } = buckets[b];
      if (!priority) break;
      cells.sort((x, y) => x[axis] / x[3] - y[axis] / y[3]);
      let n = 0,
        half = 0;
      while (n < cells.length - 1 && half < count / 2) half += cells[n++][3];
      buckets[b] = box(cells.slice(0, n));
      buckets.push(box(cells.slice(n)));
    }
    snapshots.set(limit, buckets.slice());
  }
  return function reduce(limit) {
    for (const { cells, count } of snapshots.get(limit)) {
      const sums = [0, 0, 0];
      for (const entry of cells)
        for (let c = 0; c < 3; c++) sums[c] += entry[c];
      const color = sums.map((v) => Math.round(v / count));
      for (const entry of cells) entry[4] = color;
    }
    const out = rgba.slice();
    for (let i = 0; i < rgba.length; i += 4) {
      const color = bins[index(i)][4];
      out[i] = color[0];
      out[i + 1] = color[1];
      out[i + 2] = color[2];
    }
    return out;
  };
}

function trimRGB(rgba, bits) {
  const max = (1 << bits) - 1;
  const lookup = Uint8Array.from({ length: 256 }, (_, v) =>
    Math.round((Math.round((v * max) / 255) * 255) / max),
  );
  const out = rgba.slice();
  for (let i = 0; i < out.length; i += 4) {
    out[i] = lookup[out[i]];
    out[i + 1] = lookup[out[i + 1]];
    out[i + 2] = lookup[out[i + 2]];
  }
  return out;
}

// Area resampling with alpha weighting prevents hidden pixels bleeding into
// visible edges. Always sample the full-resolution source for each trial.
export function resize(image, edge) {
  const { width: w, height: h, rgba: src } = image;
  const scale = edge / Math.max(w, h);
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale));
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) {
    const top = (y * h) / height,
      bottom = ((y + 1) * h) / height;
    for (let x = 0; x < width; x++, i += 4) {
      const left = (x * w) / width,
        right = ((x + 1) * w) / width;
      let a = 0,
        r = 0,
        g = 0,
        b = 0;
      for (let t = Math.floor(top); t < bottom; t++) {
        const dy = Math.min(t + 1, bottom) - Math.max(t, top);
        for (let s = Math.floor(left); s < right; s++) {
          const p = (t * w + s) * 4;
          const weight =
            src[p + 3] * dy * (Math.min(s + 1, right) - Math.max(s, left));
          a += weight;
          r += weight * src[p];
          g += weight * src[p + 1];
          b += weight * src[p + 2];
        }
      }
      if (a) {
        rgba[i] = Math.round(r / a);
        rgba[i + 1] = Math.round(g / a);
        rgba[i + 2] = Math.round(b / a);
        rgba[i + 3] = Math.round(a / ((bottom - top) * (right - left)));
      }
    }
  }
  return { ...image, rgba, width, height };
}

export async function optimizePNG(
  bytes,
  {
    target,
    reduce = false,
    shrink = false,
    minEdge = 128,
    active = () => true,
    progress = () => {},
  } = {},
) {
  if (target !== undefined && (!Number.isSafeInteger(target) || target < 1))
    throw Error("Set a positive whole number of bytes.");
  if ((reduce || shrink) && !target)
    throw Error("Enter a maximum size to allow color reduction or resizing.");
  if (shrink && (!Number.isInteger(minEdge) || minEdge < 1 || minEdge > 16384))
    throw Error("Set a minimum long edge from 1 to 16,384 pixels.");
  const source = await decodePNG(bytes, active);
  const { width, height } = source;
  let best = {
    bytes,
    width,
    height,
    mode: "Original already smallest",
    unchanged: true,
  };
  async function tryImage(image, mode) {
    if (!active()) throw Error("Cancelled.");
    progress(mode + " · " + image.width + " × " + image.height + " px…");
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (!active()) throw Error("Cancelled.");
    const result = await encodePNG(image, active);
    if (!active()) throw Error("Cancelled.");
    if (result.bytes.length < best.bytes.length)
      best = { ...result, width: image.width, height: image.height, mode };
    return result.bytes.length;
  }
  await tryImage(source, "Lossless pixels");
  if (!target || best.bytes.length <= target) return best;

  async function reduceColors(image) {
    // A small palette is valuable for logos and most illustrations. For
    // alpha-rich images, reduce only RGB precision to avoid alpha banding.
    const palette = makePaletteReducer(image);
    if (palette) {
      for (const n of [256, 128, 32]) {
        await tryImage(
          { ...image, rgba: palette(n) },
          "Up to " + n + " colors",
        );
        if (best.bytes.length <= target) return;
      }
    } else {
      for (const bits of [6, 4, 3, 2]) {
        await tryImage(
          { ...image, rgba: trimRGB(image.rgba, bits) },
          bits + " bits per color channel",
        );
        if (best.bytes.length <= target) return;
      }
    }
  }
  if (reduce) await reduceColors(source);
  if (best.bytes.length <= target) return best;
  if (shrink) {
    let edge = Math.max(width, height);
    for (let pass = 0; pass < 5 && edge > minEdge; pass++) {
      const ratio = Math.min(0.9, 0.98 * Math.sqrt(target / best.bytes.length));
      edge = pass === 4 ? minEdge : Math.max(minEdge, Math.floor(edge * ratio));
      if (!active()) throw Error("Cancelled.");
      const image = resize(source, edge);
      await tryImage(image, "Resized");
      if (best.bytes.length <= target) return best;
      if (reduce) await reduceColors(image);
      if (best.bytes.length <= target)
        return { ...best, mode: "Resized · " + best.mode };
    }
  }
  throw Error(
    "Smallest tested PNG was " +
      best.bytes.length.toLocaleString() +
      " bytes. The limit is " +
      target.toLocaleString() +
      " bytes. Increase it or allow more changes.",
  );
}
