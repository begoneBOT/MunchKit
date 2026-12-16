import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync, crc32 } from "node:zlib";
import { decodePNG } from "../src/pngtool/codec.js";
import { optimizePNG, resize } from "../src/pngtool/optimize.js";

function uint(value) {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
}
function chunk(key, data = []) {
  const payload = Buffer.concat([Buffer.from(key), Buffer.from(data)]);
  return Buffer.concat([uint(data.length), payload, uint(crc32(payload))]);
}
function png({
  width = 1,
  height = 1,
  type = 6,
  depth = 8,
  interlace = 0,
  extra = [],
  raw = [0, 1, 2, 3, 4],
  packed = deflateSync(Uint8Array.from(raw), { level: 0 }),
} = {}) {
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk(
      "IHDR",
      Buffer.concat([
        uint(width),
        uint(height),
        Buffer.from([depth, type, 0, 0, interlace]),
      ]),
    ),
    ...extra,
    chunk("IDAT", packed.subarray(0, 2)),
    chunk("IDAT", packed.subarray(2)),
    chunk("IEND"),
  ]);
}

function fixture(width, height, alpha = false) {
  const raw = [],
    rgba = [];
  for (let y = 0; y < height; y++) {
    raw.push(0);
    for (let x = 0; x < width; x++) {
      const color = [
        (x * 13) & 255,
        (y * 3 + x * 9) & 255,
        ((y * 7) ^ (x * y)) & 255,
        alpha ? (x + y) & 255 : x % 2 ? 255 : 0,
      ];
      raw.push(...color);
      rgba.push(...color);
    }
  }
  return { bytes: png({ width, height, raw }), rgba: Uint8Array.from(rgba) };
}

test("all five predictors reconstruct RGBA including zero-alpha RGB", async () => {
  const { bytes, rgba } = fixture(81, 17, true);
  const raw = [];
  for (let y = 0; y < 17; y++) {
    const f = y % 5;
    raw.push(f);
    for (let i = 0; i < 324; i++) {
      const p = y * 324 + i;
      const A = i >= 4 ? rgba[p - 4] : 0,
        B = y ? rgba[p - 324] : 0,
        C = y && i >= 4 ? rgba[p - 328] : 0;
      const v = A + B - C,
        paeth = [A, B, C].sort((a, b) => Math.abs(v - a) - Math.abs(v - b))[0];
      raw.push((rgba[p] - [0, A, B, Math.floor((A + B) / 2), paeth][f]) & 255);
    }
  }
  const filtered = png({ width: 81, height: 17, raw });
  assert.deepEqual((await decodePNG(filtered)).rgba, rgba);
  const result = await optimizePNG(bytes);
  assert.ok(result.bytes.length < bytes.length);
  assert.deepEqual((await decodePNG(result.bytes)).rgba, rgba);
});

test("low-bit palette, grayscale, RGB color keys and grayscale alpha survive", async () => {
  for (const [params, expected] of [
    [
      {
        width: 3,
        type: 3,
        depth: 2,
        extra: [
          chunk("PLTE", [55, 12, 3, 41, 1, 9, 10, 11, 12]),
          chunk("tRNS", [0, 99]),
        ],
        raw: [0, 0x18],
      },
      [55, 12, 3, 0, 41, 1, 9, 99, 10, 11, 12, 255],
    ],
    [
      {
        width: 2,
        type: 0,
        depth: 4,
        extra: [chunk("tRNS", [0, 7])],
        raw: [0, 0x7a],
      },
      [119, 119, 119, 0, 170, 170, 170, 255],
    ],
    [
      { width: 2, type: 0, depth: 1, raw: [0, 0x80] },
      [255, 255, 255, 255, 0, 0, 0, 255],
    ],
    [
      {
        type: 2,
        extra: [chunk("tRNS", [0, 1, 0, 2, 0, 3])],
        raw: [0, 1, 2, 3],
      },
      [1, 2, 3, 0],
    ],
    [{ type: 4, raw: [0, 87, 34] }, [87, 87, 87, 34]],
  ]) {
    const optimized = await optimizePNG(png(params));
    assert.deepEqual([...(await decodePNG(optimized.bytes)).rgba], expected);
  }
});

test("low color artwork packs as indexed PNG and retains color and density chunks", async () => {
  const raw = [],
    expected = [];
  let state = 12345;
  for (let y = 0; y < 35; y++) {
    raw.push(0);
    for (let x = 0; x < 117; x++) {
      state = (state * 16807) % 2147483647;
      const k = state % 3;
      const sample = [50 * k + 4, 26 * k + 3, 7, k * 110];
      raw.push(...sample);
      expected.push(...sample);
    }
  }
  const input = png({
    width: 117,
    height: 35,
    raw,
    extra: [
      chunk("sRGB", [1]),
      chunk("pHYs", [0, 0, 0, 72, 0, 0, 0, 72, 1]),
      chunk("tEXt", Buffer.from("Comment\0test")),
    ],
  });
  const { bytes, colors } = await optimizePNG(input);
  assert.equal(colors, 3);
  assert.ok(bytes.length < input.length / 4);
  assert.equal(bytes[24], 2);
  assert.equal(bytes[25], 3);
  assert.ok(
    Buffer.from(bytes).includes("pHYs") && Buffer.from(bytes).includes("sRGB"),
  );
  assert.ok(!Buffer.from(bytes).includes("tEXt"));
  assert.deepEqual([...(await decodePNG(bytes)).rgba], expected);
});

test("allowing changes does not alter samples if lossless already fits, including exact boundary", async () => {
  const { bytes, rgba } = fixture(83, 43, true);
  const out = await optimizePNG(bytes);
  const exact = await optimizePNG(bytes, {
    reduce: true,
    shrink: true,
    target: out.bytes.length,
  });
  assert.equal(exact.bytes.length, out.bytes.length);
  assert.deepEqual((await decodePNG(exact.bytes)).rgba, rgba);
  await assert.rejects(
    optimizePNG(bytes, { target: out.bytes.length - 1 }),
    /Smallest tested/,
  );
});

test("median cut and high-alpha RGB reduction fit measured limits and preserve every alpha byte", async () => {
  for (const alpha of [false, true]) {
    const { bytes, rgba } = fixture(191, 137, alpha);
    const baseline = await optimizePNG(bytes);
    const target = alpha ? Math.round(baseline.bytes.length * 0.95) : 26000;
    assert.ok(baseline.bytes.length > target);
    const out = await optimizePNG(bytes, { reduce: true, target });
    assert.ok(out.bytes.length <= target);
    const result = await decodePNG(out.bytes);
    assert.deepEqual(
      result.rgba.filter((_, i) => i % 4 === 3),
      rgba.filter((_, i) => i % 4 === 3),
    );
    assert.notDeepEqual(result.rgba, rgba);
  }
});

test("resize uses weighted alpha and never crosses the minimum long edge", async () => {
  const sample = resize(
    { width: 2, height: 1, rgba: [0, 0, 255, 255, 255, 0, 0, 0] },
    1,
  );
  assert.deepEqual([...sample.rgba], [0, 0, 255, 128]);
  const { bytes } = fixture(155, 87, true);
  const out = await optimizePNG(bytes, {
    shrink: true,
    target: 1800,
    minEdge: 12,
  });
  assert.ok(
    out.width >= 12 &&
      out.width < 155 &&
      out.height === Math.round((out.width * 87) / 155),
  );
  assert.ok(out.bytes.length <= 1800);
  await assert.rejects(
    optimizePNG(bytes, { shrink: true, reduce: true, target: 30, minEdge: 84 }),
    /limit is 30/,
  );
});

test("corrupt, animated, oversized, interlaced, 16-bit and unsupported data are rejected", async () => {
  const damaged = png();
  damaged[19] ^= 1;
  for (const input of [
    damaged,
    png({ width: 65536 }),
    png({ width: 3000, height: 3000 }),
    png({ interlace: 1 }),
    png({ depth: 16 }),
    png({ type: 5 }),
    png({ extra: [chunk("acTL")] }),
    png({ extra: [chunk("XXXX")] }),
    png({ type: 3, raw: [0, 1], extra: [chunk("PLTE", [0, 1, 2])] }),
    png({ raw: [7, 1, 2, 3, 4] }),
    png({ raw: [0, 0] }),
    png({ raw: Buffer.alloc(90000) }),
    png().subarray(0, -1),
    png({ packed: Buffer.from([1, 2, 3, 4]) }),
  ]) {
    await assert.rejects(optimizePNG(input));
  }
  for (const opts of [
    { reduce: true },
    { target: 0 },
    { target: 1.5 },
    { shrink: true, minEdge: 0, target: 8 },
    { active: () => false },
  ])
    await assert.rejects(optimizePNG(png(), opts));
});
