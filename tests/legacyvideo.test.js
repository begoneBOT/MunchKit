import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, inflateSync } from "node:zlib";
import {
  audioAdapter,
  checkFile,
  decode,
  maxInput,
} from "../src/legacyvideo/codec.js";
import {
  verifiedDecoder,
  registerLegacyVideo,
} from "../src/legacyvideo/index.js";
import * as pin from "../src/legacyvideo/pin.js";
import { buildMedia } from "../scripts/build-legacyvideo.mjs";

const dir = process.env.MUNCH_LEGACY_TEST_DIR || "docs";
const zip = readFileSync(join(dir, pin.PACK_NAME));
const binary = verifiedDecoder(new Blob([zip]));

test("legacy decoder ZIP and corresponding source match the build pins, with no network loader", async () => {
  const { worker, notices } = await buildMedia(dir);
  assert.match(notices, /Lesser General Public License version 2.1/);
  assert.match(notices, new RegExp(pin.SOURCE_NAME));
  // Includes all three media operations. Their original standalone embeds
  // took 219,184 bytes in the offline HTML after compression and base64.
  assert.ok(worker.length < 380000);
  assert.ok(gzipSync(worker, { level: 9 }).toString("base64").length < 135000);
  const module = await WebAssembly.compile(await binary);
  assert.ok(
    WebAssembly.Module.imports(module).every(
      (x) => x.module === "wasi_snapshot_preview1" && !/sock/.test(x.name),
    ),
  );
  const changed = zip.slice().map((b, i) => (i === 90 ? b ^ 2 : b));
  await assert.rejects(verifiedDecoder(new Blob([changed])), /verification/);
  await assert.rejects(
    verifiedDecoder(new Blob([zip.subarray(1)])),
    /verification/,
  );
});

test("legacy video rejects invalid input and excessive file sizes", async () => {
  assert.throws(() => checkFile({ size: maxInput + 1 }), /32 MiB/);
  assert.throws(() => checkFile({ size: 0 }), /32 MiB/);
  await assert.rejects(decode(await binary, new Uint8Array(160)), /AVI/);
  const cards = [];
  registerLegacyVideo({ tool: (...args) => cards.push(args) });
  assert.deepEqual(cards[0].slice(0, 3), [
    "AVI and WMV to MP4",
    "Video",
    "film",
  ]);
});

test("low-rate mono and stereo audio keep sample count and continuous phase across blocks", () => {
  for (const rate of [8000, 22050, 32000, 44100, 48000]) {
    const once = audioAdapter(rate, 2),
      many = audioAdapter(rate, 2);
    const data = Float32Array.from({ length: rate * 2 }, (_, i) =>
      Math.sin(i * 0.02),
    );
    const all = once.adapt(data);
    assert.equal(all.length, once.rate * 2);
    let start = 0;
    for (let i = 0; i < data.length; i += 792) {
      const slice = many.adapt(data.subarray(i, i + 792));
      for (let j = 0; j < slice.length; j++)
        assert.ok(Math.abs(slice[j] - all[start++]) < 0.000001);
    }
    assert.equal(start, all.length);
  }
  const mono = audioAdapter(8000, 1).adapt(new Float32Array([1, 0, 1, 0]));
  assert.equal(mono.length, 24);
  assert.ok(mono.every(Number.isFinite));
});

// Three synthetic 5 fps frames from native FFmpeg testsrc2. The AVI also
// carries a mono PCM 400 Hz sine tone. Deflated here to avoid media fixtures.
const clips = [
  [
    "AVI",
    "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",
    32,
    4800,
  ],
  [
    "WMV",
    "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",
    48,
    0,
  ],
];
for (const [kind, fixture, width, samples] of clips) {
  test(kind + " decode returns all frames and the expected audio", async () => {
    const module = await decode(
      await binary,
      inflateSync(Buffer.from(fixture, "base64")),
    );
    assert.equal(module.meta(0), width);
    assert.equal(module.meta(1), 32);
    assert.equal(module.meta(3), samples ? 1 : 0);
    assert.equal(module.meta(5), 5);
    const times = [];
    let count = 0,
      energy = 0;
    for (let i = 0; i < 50; i++) {
      const kind = module.step();
      if (kind === 0) break;
      assert.ok(kind === 1 || kind === 2);
      if (kind === 1) {
        times.push(module.meta(7));
        const pixels = new Uint8Array(
          module.memory.buffer,
          module.meta(8),
          width * 32,
        );
        assert.ok(Math.max(...pixels) - Math.min(...pixels) > 80);
      } else {
        const data = new Float32Array(
          module.memory.buffer,
          module.meta(9),
          module.meta(6),
        );
        count += data.length;
        for (const v of data) energy += v * v;
      }
    }
    assert.deepEqual(times, [0, 200000, 400000]);
    assert.equal(count, samples);
    if (samples) assert.ok(energy > 1);
  });
}
