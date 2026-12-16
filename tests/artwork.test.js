import test from "node:test";
import assert from "node:assert/strict";
import { imagePacket } from "../src/tag/images.js";
import {
  ico,
  physicalPixels,
  pageGrid,
  withDensity,
  fromData,
  toData,
  simulate,
  isolateInk,
} from "../src/artwork/formats.js";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
test("PNG resolution replaces browser value with valid CRC", async () => {
  let b = png;
  for (const dpi of [96, 300]) {
    b = Buffer.from(await withDensity(b, dpi).arrayBuffer());
    assert.equal(imagePacket(b).facts.Width, 1);
    const p = b.indexOf("pHYs");
    assert.equal(p, b.lastIndexOf("pHYs"));
    assert.equal(b.readUInt32BE(p + 4), Math.round(dpi / 0.0254));
  }
});
test("print sizes and margins", () => {
  assert.equal(physicalPixels(2.54, "cm", 300), 300);
  assert.equal(physicalPixels(35, "mm", 300), 413);
  assert.equal(pageGrid(413, 531, "A4", 300).cols, 5);
  assert.throws(() => pageGrid(1, 1, "Letter", 300));
});
test("favicon offsets and length", async () => {
  const blob = new Blob([png]);
  const b = Buffer.from(
    await ico([
      { size: 16, blob },
      { size: 256, blob },
    ]).arrayBuffer(),
  );
  assert.equal(b[22], 0);
  assert.equal(b.readUInt32LE(34), 38 + png.length);
  assert.deepEqual(b.subarray(38, 38 + png.length), png);
});
test("base64 round trip rejects unrelated data", async () => {
  assert.deepEqual(Buffer.from(await fromData(toData(png)).arrayBuffer()), png);
  assert.throws(() => fromData("SGVsbG8="));
});
test("vision preserves alpha and ink removes paper", () => {
  const d = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 120]);
  simulate(d, "Protanopia");
  isolateInk(d, "#123456", 180);
  assert.deepEqual([...d], [18, 52, 86, 0, 18, 52, 86, 120]);
});
