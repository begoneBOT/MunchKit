import test from "node:test";
import assert from "node:assert/strict";
import { photoFilter, adjustPhoto } from "../src/photo-adjustments.js";

test("Photo editor follows brightness, contrast and saturation in order and keeps alpha", () => {
  const apply = (settings, rgba = [120, 40, 30, 255]) => {
    const pixels = new Uint8ClampedArray(rgba);
    photoFilter(settings)(pixels);
    return Array.from(pixels);
  };
  assert.deepEqual(apply([100, 100, 100]), [120, 40, 30, 255]);
  assert.deepEqual(apply([0, 100, 100]), [0, 0, 0, 255]);
  assert.deepEqual(apply([100, 0, 100]), [128, 128, 128, 255]);
  assert.deepEqual(apply([100, 100, 0]), [56, 56, 56, 255]);
  assert.deepEqual(apply([130, 80, 60]), [124, 74, 68, 255]);
  assert.deepEqual(
    apply([130, 80, 60], [130, 90, 180, 128]),
    [150, 125, 182, 128],
  );
  assert.deepEqual(
    apply([200, 50, 100], [235, 0, 30, 255]),
    [191, 64, 94, 255],
  );
  assert.deepEqual(apply([130, 200, 50], [1, 2, 3, 0]), [1, 2, 3, 0]);
  assert.throws(() => photoFilter([0, NaN, 0]));
  assert.throws(() => photoFilter([101, 99, 201]));
});

test("Photo editor strips fit one MiB, cover the final row, and stop when the input changes", async () => {
  const canvas = { width: 12000, height: 47 };
  const writes = [];
  const ctx = {
    canvas,
    getImageData(x, y, w, h) {
      assert.equal(x, 0);
      assert.equal(w, canvas.width);
      assert.ok(w * h * 4 <= 1024 ** 2);
      const data = new Uint8ClampedArray(w * h * 4).fill(100);
      return { data, y, h };
    },
    putImageData({ data, y, h }, x, row) {
      assert.equal(x, 0);
      assert.equal(row, y);
      assert.deepEqual([...data.slice(-4)], [50, 50, 50, 100]);
      writes.push([row, h]);
    },
  };
  assert.equal(await adjustPhoto(ctx, [50, 100, 100], () => true), true);
  assert.deepEqual(writes, [
    [0, 21],
    [21, 21],
    [42, 5],
  ]);
  writes.length = 0;
  assert.equal(
    await adjustPhoto(ctx, [50, 100, 100], () => !writes.length),
    false,
  );
  assert.deepEqual(writes, [[0, 21]]);
});
