import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { verifiedBytes } from "../src/packs.js";
import {
  mono,
  voicePack,
  cuesFrom,
  sampleRate,
} from "../src/transcript/engine.js";
import * as pin from "../src/transcript/pin.js";
import { encodeCaptions } from "../src/speech/index.js";
import { pcm, stretch } from "../src/bench/conversion.js";

test("The model stays verified before a local worker can run", async () => {
  const bytes = readFileSync("docs/" + pin.PACK_NAME);
  assert.equal(typeof (await voicePack(new Blob([bytes]))), "function");
  bytes[192] ^= 8;
  await assert.rejects(voicePack(new Blob([bytes])), /verification/);
  await assert.rejects(
    verifiedBytes(
      {
        size: 1,
        arrayBuffer() {
          assert.fail("Unexpected read");
        },
      },
      pin,
    ),
    /verification/,
  );
});
test("Transcription downmix recovers speech from channels of opposite polarity and rejects silence", () => {
  const data = [Float32Array.of(-0.25, 0.5, 0), Float32Array.of(0.25, -0.5, 0)];
  const input = {
    length: 3,
    numberOfChannels: 2,
    sampleRate,
    duration: 3 / sampleRate,
    getChannelData: (i) => data[i],
  };
  assert.deepEqual(mono(input), data[0]);
  data[1] = Float32Array.of(0, 0, 0);
  assert.deepEqual(mono(input), Float32Array.of(-0.125, 0.25, 0));
  assert.throws(() => mono({ ...input, duration: 301 }), /5 minutes/);
  data[0].fill(0);
  assert.throws(() => mono(input), /audible/);
});
test("Voice timestamps stay inside the clip and edited multilingual text survives both subtitle formats", () => {
  const rows = cuesFrom(
    {
      segments: [
        { t0: -1, t1: 7000, text: "  नमस्ते  " },
        { t0: 7100, t1: 10500, text: "page 3" },
        { t0: 11500, t1: 11600, text: "extra" },
      ],
    },
    10000,
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].start, "00:00:00.000");
  assert.equal(rows.at(-1).end, "00:00:10.000");
  rows[1].text = "Edited";
  assert.match(
    encodeCaptions(rows, false),
    /WEBVTT\n\n00:00:00.000 --> 00:00:07.000\nनमस्ते/,
  );
  assert.match(encodeCaptions(rows, true), /00:00:10,000\nEdited/);
  assert.throws(() => cuesFrom({ segments: [] }, 100), /No speech/);
});
test("MP3 PCM conversion saturates correctly and tempo changes preserve channels", async () => {
  assert.deepEqual(
    pcm([-1.3, -1, 0, 1, 2]),
    Int16Array.of(-32768, -32768, 0, 32767, 32767),
  );
  const a = Float32Array.from(
    { length: 22050 },
    (_, i) => 0.6 * Math.sin((2 * Math.PI * 440 * i) / 44100),
  );
  const b = Float32Array.from(a, (n) => -n);
  const [left, right] = await stretch([a, b], 0.8);
  assert.equal(left.length, 17640);
  assert.ok(left.every((n, i) => Math.abs(n + right[i]) < 1e-6));
  const hz =
    left.reduce((c, n, i) => c + (n >= 0 && i && left[i - 1] < 0 ? 1 : 0), 0) /
    0.4;
  assert.ok(Math.abs(hz - 440) < 6);
  const [off, on] = await stretch([new Float32Array(a.length), a], 0.8);
  assert.deepEqual(on, left);
  assert.ok(off.every((n) => n === 0));
  await assert.rejects(
    stretch([a], 1.5, () => false),
    /Canceled/,
  );
});
