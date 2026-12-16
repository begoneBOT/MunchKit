import test from "node:test";
import assert from "node:assert/strict";
import {
  ascii,
  effects,
  filterPixels,
  palette,
} from "../src/pictures/pixels.js";
import { tileBounds, checkSize, layout } from "../src/pictures/index.js";
const sample = () => ({
  width: 2,
  height: 1,
  data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0]),
});
test("effects remain deterministic and preserve alpha outside keying and blur", () => {
  for (const [name, params] of Object.entries(effects)) {
    const a = sample(),
      b = sample();
    filterPixels(a, name, params?.[3]);
    filterPixels(b, name, params?.[3]);
    assert.deepEqual(a, b, name);
    if (name !== "Blur" && name !== "Remove solid color")
      assert.deepEqual([a.data[3], a.data[7]], [255, 0], name);
  }
});
test("box blur discounts invisible green and keying removes matching pixels", () => {
  const a = sample();
  filterPixels(a, "Blur", 4);
  assert.deepEqual([...a.data], [255, 0, 0, 128, 255, 0, 0, 128]);
  filterPixels(a, "Remove solid color", 0, "#ff0000");
  assert.equal(a.data[3], 0);
});
test("palette, ASCII and inversion on known pixels", () => {
  const a = sample();
  assert.deepEqual(palette(a.data, 4), ["#ff0000"]);
  assert.equal(ascii(a, false), "# \n");
  filterPixels(a, "Invert");
  assert.deepEqual([...a.data], [0, 255, 255, 255, 255, 0, 255, 0]);
});
test("tiles cover odd dimensions exactly once", () => {
  const pixels = new Set();
  for (let i = 0; i < 12; i++) {
    const [x, y, w, h] = tileBounds(17, 19, 3, 4, i);
    for (let j = y; j < y + h; j++)
      for (let k = x; k < x + w; k++) {
        const id = 17 * j + k;
        assert.ok(!pixels.has(id));
        pixels.add(id);
      }
  }
  assert.equal(pixels.size, 17 * 19);
});
test("stitch keeps sizes and layout enforces output bounds", () => {
  const pics = [
    { width: 30, height: 20 },
    { width: 50, height: 40 },
  ];
  assert.deepEqual(layout(pics, "Vertical stitch", 1, 1, 1, 4), {
    width: 50,
    height: 64,
    cells: [
      [0, 0, 30, 20],
      [0, 24, 50, 40],
    ],
  });
  assert.deepEqual(layout(pics, "Sprite sheet", 2, 24, 16, 0).cells, [
    [0, 0, 24, 16],
    [24, 0, 24, 16],
  ]);
  assert.throws(() => checkSize(8000, 8000));
  assert.throws(() => checkSize(8193, 1));
  checkSize(5000, 4000);
});
