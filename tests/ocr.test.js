import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { packBytes } from "../scripts/build-ocr.mjs";
import { PACK_HASH, PACK_SIZE } from "../src/ocr/pin.js";
import { verifyPack } from "../src/ocr/engine.js";
import { pageList, graySamples, rasterSize } from "../src/ocr/pages.js";

test("reproducible pack matches the runtime pin and includes both model files", async () => {
  const bytes = packBytes("node_modules");
  assert.equal(bytes.byteLength, PACK_SIZE);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), PACK_HASH);
  const factory = await verifyPack(new Blob([bytes]));
  assert.equal(typeof factory, "function");
  assert.throws(() => factory("unavailable", 3), /language/);
  assert.throws(() => factory("eng", 20), /layout/);
  const files = unzipSync(bytes);
  assert.deepEqual(Object.keys(files).sort(), [
    "LICENSE.txt",
    "NOTICE.txt",
    "eng.traineddata.gz",
    "hin.traineddata.gz",
    "tesseract-core-lstm.js",
    "tesseract-core-lstm.wasm",
  ]);
  assert.ok(WebAssembly.validate(files["tesseract-core-lstm.wasm"]));
  bytes[bytes.length >> 1] ^= 1;
  await assert.rejects(verifyPack(new Blob([bytes])), /verification/);
});

test("wrong pack sizes fail before any read or decompression", async () => {
  let read = false;
  await assert.rejects(
    verifyPack({
      size: PACK_SIZE + 1,
      arrayBuffer() {
        read = true;
      },
    }),
    /verification/,
  );
  assert.equal(read, false);
});
test("selected PDF pages retain requested order, reject out of range and cap a batch", () => {
  assert.deepEqual(pageList("4, 2-3", 10), [4, 2, 3]);
  assert.deepEqual(pageList("", 2), [1, 2]);
  assert.throws(() => pageList("4", 3));
  assert.throws(() => pageList("", 13), /12/);
  assert.throws(() => pageList("2-14", 14), /12/);
});
test("OCR rasterization scales small images and bounds large scans and PDF pages", () => {
  assert.deepEqual(rasterSize(200, 100, false), {
    width: 400,
    height: 200,
    scale: 2,
  });
  for (const dims of [
    [2400, 2400, false],
    [820, 1520, true],
    [6000, 4000, false],
  ]) {
    const { width, height } = rasterSize(...dims);
    assert.ok(width * height <= 4000000);
    assert.ok(Math.max(width, height) <= 2600);
  }
  assert.throws(() => rasterSize(7000, 7000, false));
  assert.throws(() => rasterSize(0, 7000, true));
});
test("grayscale input uses one channel with black and white endpoints", () => {
  const buf = Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 255, 255, 0, 0, 255);
  assert.deepEqual(Array.from(graySamples(buf)), [0, 255, 77]);
});
