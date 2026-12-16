import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { assets } from "../scripts/build-vision-max.mjs";
import {
  checkChunks,
  MAX_NAME,
  MAX_SIZE,
  MAX_URL,
  profile,
} from "../src/vision/max-pack.js";
import manifest from "../src/vision/max.json" with { type: "json" };
import * as compact from "../src/vision/pin.js";
import { enhanceRGB, mergeRGB } from "../src/vision/detail.js";
import { fitSource, refineMatte, preserveGroup } from "../src/vision/refine.js";
import { checkDimensions } from "../src/vision/upscale.js";
import {
  boxes,
  detectionCount,
  inputChannels,
} from "../src/vision/inference.js";
import { verifyVision } from "../src/vision/engine.js";

test("Max verification commits to every byte, order, final short block and cancellation", async () => {
  const sha = (s) => createHash("sha256").update(s).digest();
  const root = sha(Buffer.concat(["abc", "def", "gh"].map(sha))).toString(
    "hex",
  );
  const info = { size: 8, block: 3, root };
  const f = (s) => new Blob([s]);
  const progress = [];
  await checkChunks(f("abcdefgh"), info, (n, m) => progress.push([n, m]));
  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
  for (const bad of ["xbcdefgh", "defabcgh", "abcdefgi", "abcdeffg"])
    await assert.rejects(checkChunks(f(bad), info), /verification/);
  await assert.rejects(checkChunks(f("abcdefg"), info), /size/);
  let seen = 0;
  await assert.rejects(
    checkChunks(
      f("abcdefgh"),
      info,
      () => seen++,
      () => seen === 0,
    ),
    /canceled/,
  );
  assert.equal(seen, 1);
  for (const size of [MAX_SIZE - 1, MAX_SIZE + 1])
    await assert.rejects(
      verifyVision({
        size,
        arrayBuffer() {
          assert.fail("read before size check");
        },
      }),
      /verification/,
    );
});

test("All nine profiles point to pinned, non-overlapping local assets", () => {
  let end = 0;
  assert.equal(MAX_SIZE, 773517335);
  assert.equal(MAX_URL.split("/").pop(), MAX_NAME);
  for (const [file, entry] of Object.entries(manifest.entries)) {
    assert.ok(entry.start > end && entry.size > 0);
    end = entry.start + entry.size;
    assert.ok(end < MAX_SIZE);
    assert.match(entry.sha256, /^[a-f0-9]{64}$/);
    if (assets[file]) {
      assert.equal(entry.sha256, assets[file].sha256);
      assert.equal(entry.size, assets[file].size);
    }
  }
  assert.equal(manifest.entries[compact.PACK_NAME].sha256, compact.PACK_HASH);
  assert.equal(manifest.entries[compact.PACK_NAME].size, compact.PACK_SIZE);
  assert.equal(Object.keys(manifest.entries).length, 9);
  for (const kind of ["cutout", "upscale", "detect"]) {
    assert.equal(profile(kind).max, false);
    for (const level of [0, 1]) {
      const plan = profile(kind, level);
      assert.ok(plan.max);
      assert.ok(manifest.entries[plan.filename]);
      assert.ok(assets[plan.filename]);
    }
  }
  assert.throws(() => profile("constructor"));
  assert.throws(() => profile("detect", -1));
  assert.throws(() => profile("upscale", 3));
});

test("Large detectors decode 8400 candidate rows, clip and remove duplicate boxes", () => {
  assert.equal(detectionCount(640), 8400);
  const candidates = new Float32Array(8400 * 85);
  candidates.set([0.1, 0.2, 1, 1, 0.94, 0.9]);
  candidates.set([-0.9, 0.2, 1, 1, 0.87, 0.9], 85);
  candidates.set([0.5, 0.5, 0.1, 0.1, 0.98, 0.91], 8399 * 85);
  const hits = boxes(candidates, 1280, 1280, 640);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].label, "person");
  assert.equal(hits[0].x + hits[0].width, 1280);
  assert.equal(hits[1].x, 0);
  assert.equal(hits[1].y, 0);
  assert.throws(() => boxes(candidates, 1024, 600));
  assert.throws(() => boxes(candidates, 1024, 600, 512));
});

test("Fixed brightness and guided alpha preserve flat mattes and sharp color boundaries", () => {
  const rgb = inputChannels(Uint8Array.of(50, 0, 0, 255), false, true);
  assert.ok(Math.abs(rgb[0] - (50 / 255 - 0.485) / 0.229) < 1e-5);
  const side = 16,
    n = side * side;
  const pixels = new Float32Array(3 * n),
    mask = new Float32Array(n);
  for (let i = 0; i < n; i++) if (i % side >= 8) pixels[i] = 4;
  const uniform = refineMatte(mask.fill(0.4), pixels, side);
  assert.ok(uniform.every((v) => Math.abs(v - 0.4) < 0.0001));
  for (let i = 0; i < n; i++) mask[i] = i % side >= 8 ? 1 : 0;
  refineMatte(mask, pixels, side);
  assert.ok(
    mask.every(
      (v, i) =>
        Number.isFinite(v) &&
        v >= 0 &&
        v <= 1 &&
        Math.abs(v - (i % side >= 8 ? 1 : 0)) < 0.02,
    ),
  );
});

test("2× accepts full HD and bounds the result below 16 megapixels", () => {
  for (const [w, h] of [
    [1920, 1080],
    [3200, 1250],
    [2000, 2000],
  ]) {
    checkDimensions(w, h, 2);
    assert.throws(() => checkDimensions(w, h, 4));
    assert.throws(() => checkDimensions(w, h, 3));
  }
  for (const [w, h] of [
    [3201, 1],
    [2001, 2000],
    [0, 1],
    [NaN, 1],
    [1.5, 3],
    [-1, 4],
  ])
    assert.throws(() => checkDimensions(w, h, 2));
  assert.throws(() => checkDimensions(40, 30, 8));
});

const ort = {
  Tensor: class {
    constructor(type, values, dims) {
      this.dims = dims;
      this.data = values;
      assert.equal(type, "float32");
    }
  },
};
const model = {
  inputNames: ["pixels"],
  outputNames: ["result"],
  async run({
    pixels: {
      dims: [, , h, w],
      data,
    },
  }) {
    assert.ok(w <= 152 && h <= 152);
    const result = new Float32Array(3 * w * h * 16);
    for (let y = 0; y < h * 12; y++)
      for (let x = 0; x < w * 4; x++)
        result[y * 4 * w + x] = data[Math.floor(y / 4) * w + Math.floor(x / 4)];
    return { result: { data: result } };
  },
};
for (const factor of [2, 4]) {
  test(
    factor +
      "× full-color tiles handle uneven edges, one-pixel dimensions and alpha",
    async () => {
      for (const [width, height] of [
        [113, 117],
        [225, 1],
        [1, 1],
        [1, 114],
      ]) {
        const input = new Uint8ClampedArray(width * height * 4);
        for (let i = 0; i < input.length; i++)
          input[i] = i % 4 === 3 ? 255 : (i * 7) % 256;
        input[3] = 0;
        const progress = [];
        const result = await enhanceRGB(
          ort,
          model,
          { input, width, height, factor },
          (n, total) => progress.push([n, total]),
        );
        const count = Math.ceil(width / 112) * Math.ceil(height / 112);
        assert.deepEqual(
          progress,
          Array.from({ length: count }, (_, i) => [i + 1, count]),
        );
        assert.equal(result.length, width * height * 3 * factor * factor);
        for (let y = 0; y < height * factor; y++)
          for (let x = 0; x < width * factor; x++) {
            const i =
              (Math.floor(y / factor) * width + Math.floor(x / factor)) * 4;
            const j = (y * width * factor + x) * 3;
            for (let k = 0; k < 3; k++)
              assert.equal(result[j + k], i ? input[i + k] : 255);
          }
      }
      const rgb = new Uint8ClampedArray(3 * factor * factor).fill(20);
      fitSource(rgb, Uint8ClampedArray.of(120, 120, 120, 255), 1, 1, factor);
      assert.ok(rgb.every((v) => Math.abs(v - 120) <= 1));
      const dst = Uint8ClampedArray.of(22, 44, 66, 0, 10, 20, 30, 255);
      mergeRGB(dst, Uint8ClampedArray.of(200, 150, 100, 80, 70, 60));
      assert.deepEqual([...dst], [22, 44, 66, 0, 80, 70, 60, 255]);
    },
  );
}

test("Malformed predictions and partial or non-finite tiles fail before PNG export", async () => {
  const image = { input: new Uint8Array(4), width: 1, height: 1, factor: 2 };
  for (const data of [
    new Float32Array(42),
    new Float32Array(3 * 41 * 41 * 16).fill(NaN),
  ]) {
    const bad = { ...model, run: async () => ({ result: { data } }) };
    await assert.rejects(
      enhanceRGB(ort, bad, image, () => {}),
      /Invalid/,
    );
  }
  assert.throws(() => mergeRGB(new Uint8Array(4), new Uint8Array(2)), /pixel/);
});

test("A second mask can recover confident interior details without shrinking the main subject", () => {
  const main = Float32Array.from([
    1, 0.75, 0.1, 0, 1, 0.6, 0.3, 0, 0.7, 0.23, 0.5, 0, 0.4, 0, 0, 0,
  ]);
  const before = main.slice();
  const group = preserveGroup(main, Float32Array.of(0.3, 0.4, 0.7, 1));
  assert.deepEqual(main, before);
  assert.equal(group.at(-1), 1);
  assert.equal(group[2], main[2]);
  assert.equal(group[10], main[10]);
  assert.ok(
    group.every((v, i) => Number.isFinite(v) && v <= 1 && v >= main[i]),
  );
  assert.deepEqual(preserveGroup(main, Float32Array.of(0.7)), main);
  assert.throws(() => preserveGroup(main, new Float32Array(13)), /dimensions/);
});

test("2× downsampling integrates the four predictions before rounding", async () => {
  const image = {
    input: Uint8ClampedArray.of(1, 2, 3, 255),
    width: 1,
    height: 1,
    factor: 2,
  };
  const checkerboard = {
    ...model,
    async run({ pixels }) {
      const width = pixels.dims[3] * 4;
      const data = Float32Array.from(
        { length: 3 * width * width },
        (_, i) => ((i % 2) + 2 * (Math.floor(i / width) % 2)) / 4,
      );
      return { result: { data } };
    },
  };
  const downsampled = await enhanceRGB(ort, checkerboard, image, () => {});
  assert.deepEqual([...downsampled], Array(12).fill(96));
  const raw = await enhanceRGB(
    ort,
    checkerboard,
    { ...image, factor: 4 },
    () => {},
  );
  assert.deepEqual([...new Set(raw)], [0, 64, 128, 191]);
});

test("An incomplete Max file points to the right download before any read", async () => {
  await assert.rejects(
    verifyVision({ size: MAX_SIZE - 25, name: MAX_NAME }),
    /Vision Max.*finish/,
  );
});
