import assert from "node:assert/strict";
import test from "node:test";
import {
  paintTransform,
  planTransform,
  ratios,
} from "../src/pixconvert/transform.js";

test("Batch rotation, final mirror and crop share one coordinate system", () => {
  const image = { width: 300, height: 120 };
  for (const turn of [0, 1, 2, 3]) {
    for (const mirror of [0, 1, 2, 3]) {
      for (let crop = 0; crop < ratios.length; crop++) {
        const {
          w,
          h,
          x,
          y,
          sourceWidth: sw,
          sourceHeight: sh,
          flipX,
          flipY,
        } = planTransform(image, { turn, mirror, crop, edge: 80 });
        assert.equal(flipX, !!(mirror & 1));
        assert.equal(flipY, !!(mirror & 2));
        assert.ok(
          w > 0 && h > 0 && w <= 80 && h <= 80 && x >= -0.0001 && y >= -0.0001,
        );
        assert.ok(
          Math.abs(sw + 2 * x - 300) < 1e-6 &&
            Math.abs(sh + 2 * y - 120) < 1e-6,
        );
        if (crop) {
          const [a, b] = ratios[crop].split(":").map(Number);
          assert.ok(Math.abs(w * b - h * a) <= Math.max(a, b) / 2 + 1e-5);
        } else assert.deepEqual([w, h], turn % 2 ? [32, 80] : [80, 32]);
      }
    }
  }
});
test("Batching enforces source and output limits even on tiny crops", () => {
  assert.throws(
    () => planTransform({ width: 17000, height: 12 }, { crop: 1 }),
    /16,000/,
  );
  assert.throws(
    () => planTransform({ width: 8000, height: 8000 }, { edge: 1 }),
    /40 mega/,
  );
  assert.throws(
    () => planTransform({ width: 4, height: 2 }, { turn: 4 }),
    /available/,
  );
  assert.throws(
    () => planTransform({ width: 4, height: 2 }, { crop: -1 }),
    /available/,
  );
  assert.deepEqual(
    planTransform({ width: 720, height: 960 }, { turn: 1, crop: 5, edge: 320 }),
    {
      x: 90,
      y: 0,
      sourceWidth: 540,
      sourceHeight: 960,
      w: 320,
      h: 180,
      turn: 1,
      flipX: false,
      flipY: false,
    },
  );
});
test("Preview reduces only the destination and leaves the cropped source unchanged", () => {
  const img = { width: 4096, height: 2048 },
    options = planTransform(img, { turn: 3, mirror: 2, crop: 1 });
  const calls = [];
  const ctx = {
    setTransform(...args) {
      calls.push(args);
    },
    drawImage(...args) {
      calls.push(args);
    },
    fillRect(...args) {
      calls.push(args);
    },
  };
  const canvas = {
    getContext() {
      return ctx;
    },
  };
  paintTransform(canvas, img, options, true, 960);
  assert.deepEqual(calls[0], [0, 0, 960, 960]);
  assert.deepEqual(calls[2], [img, 1024, 0, 2048, 2048, -480, -480, 960, 960]);
  paintTransform(canvas, img, options, false);
  assert.deepEqual(calls[4], [
    img,
    1024,
    0,
    2048,
    2048,
    -1024,
    -1024,
    2048,
    2048,
  ]);
});
