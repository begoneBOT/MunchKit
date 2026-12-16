import test from "node:test";
import { placeCrop, dragCrop, zoomDimensions } from "../src/pictures/crop.js";
import { browserLayout, headerText } from "../src/pictures/browser.js";
import { tagSummary } from "../src/pictures/gallery.js";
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

test("pan clamps both edges and reversed freehand drags stay inside the bitmap", () => {
  const img = { width: 940, height: 540 };
  assert.deepEqual(placeCrop(img, 540, 540, 470, 270), {
    x: 200,
    y: 0,
    width: 540,
    height: 540,
  });
  assert.deepEqual(placeCrop(img, 200, 100, -20, 9999), {
    x: 0,
    y: 440,
    width: 200,
    height: 100,
  });
  const crop = dragCrop(img, { x: 1000, y: 320 }, { x: 200, y: -5 });
  assert.deepEqual(crop, { x: 200, y: 0, width: 740, height: 320 });
  assert.deepEqual(dragCrop(img, { x: 942, y: 541 }, { x: 944, y: 547 }), {
    x: 939,
    y: 539,
    width: 1,
    height: 1,
  });
  assert.throws(() => placeCrop(img, 941, 1, 0, 0));
  assert.throws(() => placeCrop(img, 0, 2, NaN, 1));
});
test("browser frame keeps native image dimensions and fits literal header text", () => {
  for (const width of [32, 256, 940, 1900, 4000]) {
    const frame = browserLayout(width, 540);
    assert.equal(frame.width - 2 * frame.gap, width);
    assert.equal(frame.height - 2 * frame.gap - frame.top, 540);
  }
  const measure = (s) => Array.from(s).length;
  assert.equal(headerText("  example.test\n ", measure, 22), "example.test");
  assert.equal(headerText("🌿🌿🌿🌿", measure, 3), "🌿🌿…");
  assert.equal(headerText("abc", measure, 0), "");
});
test("gallery summaries use bounded camera and credit fields and omit GPS", () => {
  const summary = tagSummary({
    Make: "Film",
    Model: "One",
    Artist: "A",
    ISO: 400,
    ExposureTime: 0.004,
    GPSLatitude: 43.23,
  });
  assert.equal(summary, "Film One · ISO 400 · 1/250 s · A");
  assert.equal(tagSummary({ Artist: "X".repeat(400) }).length, 120);
  assert.equal(tagSummary({}), "");
});

test("changing free crop zoom preserves the exact original selection", () => {
  const image = { width: 4032, height: 3024 },
    base = { width: 957, height: 313, level: 421 };
  for (const level of [100, 115, 221, 389, 421, 742, 800]) {
    const [width, height] = zoomDimensions(image, base, level);
    assert.ok(width <= 4032 && height <= 3024);
    assert.ok(Math.abs(height - (width * 313) / 957) <= 1);
  }
  assert.deepEqual(zoomDimensions(image, base, 421), [957, 313]);
});
