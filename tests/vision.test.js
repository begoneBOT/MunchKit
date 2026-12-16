import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { assets, checkAsset } from "../scripts/build-vision.mjs";
import { verifyVision } from "../src/vision/engine.js";
import { PACK_NAME } from "../src/vision/pin.js";
import {
  inputChannels,
  boxes,
  opacity,
  categories,
} from "../src/vision/inference.js";

test("vision authenticates the entire local binary before unzipping and loading code", async () => {
  const bytes = readFileSync(new URL("../docs/" + PACK_NAME, import.meta.url));
  const start = await verifyVision(new Blob([bytes]));
  assert.equal(typeof start, "function");
  assert.throws(
    () => start("detect", { size: 320, input: new Float32Array(1) }),
    /model input/,
  );
  const files = unzipSync(bytes);
  assert.deepEqual(
    JSON.parse(new TextDecoder().decode(files["sources.json"])),
    assets,
  );
  for (const name of Object.keys(assets))
    if (!name.endsWith(".mjs")) checkAsset(name, files[name]);
  const runtime = new TextDecoder().decode(files["ort.worker.js"]);
  assert.match(runtime, /MunchVisionORT/);
  assert.doesNotMatch(runtime, /\b(?:import|eval)\s*\(|new Function\b/);
  assert.ok(WebAssembly.validate(files["ort-wasm-simd-threaded.wasm"]));
  bytes[947] ^= 1;
  await assert.rejects(verifyVision(new Blob([bytes])), /verification/);
  await assert.rejects(verifyVision(new Blob(["untrusted"])), /verification/);
});

test("detection uses unscaled BGR planes and cutouts use normalized RGB", () => {
  const pixels = Uint8Array.of(255, 0, 0, 255, 0, 128, 64, 255);
  assert.deepEqual([...inputChannels(pixels, true)], [0, 64, 0, 128, 255, 0]);
  const x = inputChannels(pixels, false);
  assert.ok(Math.abs(x[0] - (1 - 0.485) / 0.229) < 1e-5);
  assert.ok(Math.abs(x[2] - -0.456 / 0.224) < 1e-5);
  const empty = inputChannels(new Uint8Array(4), false);
  assert.ok(empty.every(Number.isFinite));
});
test("detector scores boxes in original pixels, clips bounds and suppresses duplicate labels", () => {
  assert.equal(categories.length, 80);
  const scores = new Float32Array(3549 * 85);
  assert.deepEqual(boxes(scores, 832, 416), []);
  function add(i, label, object) {
    scores.set([2 - i, 2, Math.log(2), Math.log(2), object], i * 85);
    scores[i * 85 + 5 + label] = 0.8;
  }
  add(0, 0, 0.9);
  add(1, 0, 0.65);
  add(2, 15, 0.6);
  const result = boxes(scores, 832, 416);
  assert.equal(result.length, 2);
  assert.equal(result[0].label, "person");
  assert.equal(result[1].label, "cat");
  assert.ok(Math.abs(result[0].confidence - 0.72) < 1e-5);
  assert.ok(
    Math.abs(result[0].x - 16) <= 1 && Math.abs(result[0].width - 32) <= 2,
  );
  const limited = boxes(scores, 832, 20);
  assert.equal(limited[0].y + limited[0].height, 20);
  assert.throws(() => boxes(new Float32Array(1), 10, 20));
});
test("mask has adjustable feathering, no divide-by-zero for uniform inputs", () => {
  const source = [0, 0.25, 0.5, 0.75, 1];
  assert.deepEqual([...opacity(source, 0.5, 1)], [0, 64, 128, 191, 255]);
  assert.deepEqual([...opacity(source, 0.5, 0)], [0, 0, 255, 255, 255]);
  assert.deepEqual([...opacity([0, 0], 0.5, 0.6)], [0, 0]);
  assert.throws(() => opacity([NaN], 0.5, 0.6));
});

import {
  checkDimensions,
  enhanceTiles,
  luminance,
  mergeLuma,
} from "../src/vision/upscale.js";
test("3× lightness reconstruction retains transparency and rejects excessive source dimensions", () => {
  checkDimensions(1000, 1000);
  assert.throws(() => checkDimensions(1000, 1001));
  assert.throws(() => checkDimensions(1601, 64));
  const pixels = Uint8ClampedArray.of(
    10,
    20,
    30,
    255,
    20,
    30,
    40,
    127,
    99,
    99,
    99,
    0,
  );
  const y = luminance(pixels);
  assert.equal(y[2], 1);
  mergeLuma(pixels, [100, 105, 12]);
  assert.deepEqual([pixels[3], pixels[7], pixels[11]], [255, 127, 0]);
  assert.equal(pixels[1] - pixels[0], 10);
  assert.equal(pixels[8], 99);
});
test("context tiles keep output aligned across seams and incomplete final patches", async () => {
  const width = 209,
    height = 210,
    input = Float32Array.from(
      { length: width * height },
      (_, i) => (i % 256) / 255,
    );
  const progress = [];
  const session = {
    inputNames: ["src"],
    outputNames: ["dst"],
    async run({ src }) {
      const data = new Float32Array(672 * 672);
      for (let y = 0; y < 672; y++)
        for (let x = 0; x < 672; x++)
          data[y * 672 + x] =
            src.data[Math.floor(y / 3) * 224 + Math.floor(x / 3)];
      return { dst: { data } };
    },
  };
  class Tensor {
    constructor(type, data, shape) {
      this.data = data;
      assert.deepEqual(shape, [1, 1, 224, 224]);
    }
  }
  const out = await enhanceTiles(
    { Tensor },
    session,
    { input, width, height },
    (i, n) => progress.push([i, n]),
  );
  assert.deepEqual(progress, [
    [1, 4],
    [2, 4],
    [3, 4],
    [4, 4],
  ]);
  assert.equal(out.length, input.length * 9);
  for (let y = 0; y < height * 3; y++)
    for (let x = 0; x < width * 3; x++) {
      const source = Math.floor(y / 3) * width + Math.floor(x / 3);
      assert.equal(out[y * width * 3 + x], source % 256);
    }
});
