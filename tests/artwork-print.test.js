import test from "node:test";
import assert from "node:assert/strict";
import {
  withJpegDensity,
  limitBytes,
  convertLength,
  photoArea,
  captionSpace,
  encodePhoto,
} from "../src/artwork/print.js";

// Minimal marker fixtures exercise a post-encode header pass. No detector or
// decoder accepts these synthetic bytes as an input photo.
const jpeg = (...blocks) =>
  Uint8Array.of(
    255,
    216,
    ...blocks.flat(),
    255,
    218,
    0,
    8,
    1,
    1,
    0,
    0,
    63,
    0,
    19,
    92,
    255,
    217,
  );
test("JPEG density replaces competing headers and preserves ICC and scans", async () => {
  const bytes = jpeg(
    [255, 224, 0, 5, 9, 9, 9],
    [255, 225, 0, 5, 8, 8, 8],
    [255, 226, 0, 5, 7, 7, 7],
    [255, 237, 0, 5, 6, 6, 6],
  );
  let b = bytes;
  for (const d of [300, 72, 1200]) {
    b = Buffer.from(await withJpegDensity(b, d).arrayBuffer());
    assert.equal(b.toString("ascii", 6, 10), "JFIF");
    assert.equal(b[13], 1);
    assert.equal(b.readUInt16BE(14), d);
    assert.equal(b.readUInt16BE(16), d);
    assert.deepEqual(
      [...b.subarray(20)],
      [...jpeg([255, 226, 0, 5, 7, 7, 7]).subarray(2)],
    );
  }
  assert.throws(() => withJpegDensity(bytes, 1201));
  assert.throws(() => withJpegDensity(jpeg([255, 224, 0, 0]), 300));
});
test("the byte cap includes newly inserted density data", async () => {
  const bytes = jpeg();
  const canvas = {
    toBlob(done, type) {
      done(new Blob([bytes], { type }));
    },
  };
  const config = {
    dpi: 300,
    jpeg: true,
    quality: 94,
    limit: bytes.length + 17,
  };
  await assert.rejects(
    encodePhoto(canvas, config, () => true),
    /Smallest tested file/,
  );
  config.limit++;
  const { blob, quality } = await encodePhoto(canvas, config, () => true);
  assert.equal(blob.size, config.limit);
  assert.equal(quality, 94);
  assert.equal(await encodePhoto(canvas, config, () => false), null);
});
test("form limits are decimal KB and units retain physical size", () => {
  assert.equal(limitBytes(""), 0);
  assert.equal(limitBytes(".001"), 1);
  assert.equal(limitBytes("18.037"), 18037);
  for (const value of ["0", "12e2", "-1", "1.0001", "Infinity", "120001"])
    assert.throws(() => limitBytes(value));
  assert.equal(convertLength(35, "mm", "cm", 300), 3.5);
  assert.equal(convertLength(45, "mm", "px", 300), 531);
  assert.equal(convertLength(2, "in", "px", 300), 600);
});
test("crop positions, white fit and caption bands keep the requested photo dimensions", () => {
  const img = { width: 500, height: 100 };
  const args = { cover: true, zoom: 100, horizontal: 0, vertical: 50 };
  const left = photoArea(img, 140, 60, args);
  assert.equal(Math.abs(left.x), 0);
  assert.equal(left.width, 300);
  const right = photoArea(img, 140, 60, { ...args, horizontal: 100 });
  assert.equal(right.x + right.width, 140);
  const fit = photoArea(img, 140, 60, { ...args, cover: false });
  assert.ok(Math.abs(fit.width - 140) < 1e-6);
  assert.ok(Math.abs(fit.y - 16) < 1e-6);
  assert.equal(captionSpace(413, 531, 0), 0);
  assert.ok(captionSpace(413, 531, 2) < 100);
  assert.throws(() => captionSpace(24, 24, 1));
});
