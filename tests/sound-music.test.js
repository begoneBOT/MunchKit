import test from "node:test";
import assert from "node:assert/strict";
import { rate, inspect, synth, ringtoneAAC } from "../src/sound/engine.js";
import {
  sequence,
  pattern,
  repeatBar,
  labels,
  ticks,
  timbres,
  presets,
} from "../src/sound/sequence.js";
import { ringtone, maxRing } from "../src/sound/ringtone.js";

const options = {
  bpm: 120,
  scale: "C major",
  voice: "Glass",
  swing: 0,
  volume: 50,
};
test("sixteenth grid and swing retain whole beats, exact loop endpoints and requested bar count", () => {
  const base = ticks(120, 0),
    swung = ticks(120, 40);
  assert.equal(base[4], rate / 2);
  for (let i = 0; i < 16; i++)
    i % 2 === 0
      ? assert.equal(base[i], swung[i])
      : assert.ok(swung[i] > base[i] && swung[i] < base[i + 1]);
  const rows = pattern("Blank");
  rows[2][1] = true;
  const { bar, at } = sequence(rows, options);
  assert.equal(bar.length, 2 * rate);
  assert.ok(!bar.subarray(0, at[1]).some(Boolean));
  const note = bar.subarray(at[1], at[1] + rate * 0.2);
  // Glass has inharmonic overtones, so compare the fundamental with
  // adjacent semitones instead of counting all waveform crossings.
  const amplitude = (hz) =>
    Math.hypot(
      ...[Math.cos, Math.sin].map(
        (fn) =>
          (note.reduce(
            (sum, x, i) => sum + x * fn((2 * Math.PI * i * hz) / rate),
            0,
          ) *
            2) /
          note.length,
      ),
    );
  assert.ok(amplitude(440) > 10 * Math.max(amplitude(415.3), amplitude(466.2)));
  const twice = repeatBar(bar, 2);
  assert.deepEqual(twice.subarray(0, bar.length), bar);
  assert.deepEqual(twice.subarray(bar.length), bar);
  assert.equal(labels("C major")[2], "A4");
  assert.equal(labels("D minor")[2], "B♭4");
  assert.equal(
    repeatBar(sequence(rows, { ...options, bpm: 60 }).bar, 8).length,
    32 * rate,
  );
});

test("synthesized instruments, drums and effects are repeatable with no out-of-range samples", () => {
  const all = pattern("Blank");
  all.forEach((row) => row.fill(true));
  for (const voice of timbres) {
    const { bar } = sequence(all, { ...options, voice });
    const peak = inspect([bar]).peak;
    assert.ok(peak > 0.35 && peak <= 0.5);
    assert.equal(bar[0], 0);
    assert.equal(bar.at(-1), 0);
  }
  for (const preset of presets.filter((p) => p !== "Blank")) {
    const rows = pattern(preset);
    assert.deepEqual(sequence(rows, options), sequence(rows, options));
  }
  const drum = pattern("Blank");
  drum[10][4] = true;
  assert.deepEqual(
    sequence(drum, options).bar,
    sequence(drum, { ...options, voice: "Pixel" }).bar,
  );
  const half = sequence(drum, { ...options, volume: 25 }).bar;
  assert.deepEqual(
    half,
    sequence(drum, options).bar.map((x) => x / 2),
  );
  assert.throws(() => sequence(pattern("Blank"), options), /square/);
  assert.throws(() => ticks(59, 10));
  assert.throws(() => ticks(201, 0));
  assert.throws(() => ticks(120, NaN));
  assert.throws(() => repeatBar(half, 9));
});

test("ringtone selection applies both fades, preserves stereo and leaves original PCM intact", () => {
  const clip = [
    new Float32Array(3 * rate).fill(0.5),
    new Float32Array(3 * rate).fill(-0.25),
  ];
  const settings = {
    start: 0.25,
    end: 2.25,
    intro: 0.25,
    outro: 0.5,
    normalize: false,
  };
  const [left, right] = ringtone(clip, settings);
  assert.equal(left.length, rate * 2);
  assert.equal(left[0], 0);
  assert.equal(left.at(-1), 0);
  assert.equal(left[rate], 0.5);
  assert.equal(right[rate], -0.25);
  assert.equal(left[rate / 4], 0.5);
  assert.ok(Math.abs(left.at(-rate / 4) - 0.25) < 0.001);
  assert.equal(clip[0][rate / 4], 0.5);
  const louder = ringtone(clip, { ...settings, normalize: true });
  assert.ok(Math.abs(inspect(louder).peak - 10 ** (-1 / 20)) < 1e-6);
  const tone = synth("tone", { hz: 440, seconds: 1, level: 40 });
  assert.equal(
    ringtone(tone, { ...settings, start: 0, end: 1 })[0].length,
    rate,
  );
});

test("ringtone bounds include short alerts, reject silence and reserve room for codec padding", () => {
  const track = [new Float32Array(31 * rate).fill(0.3)];
  const base = { start: 0, end: maxRing, intro: 0.025, outro: 0.1 };
  assert.equal(ringtone(track, base)[0].length, Math.round(maxRing * rate));
  assert.equal(ringtone(track, { ...base, end: 0.25 })[0].length, rate / 4);
  for (const args of [
    { end: 30 },
    { end: 0.249 },
    { start: -1 },
    { start: 29.9 },
    { end: NaN },
    { end: 0.25, outro: 0.5 },
    { intro: -1 },
  ]) {
    assert.throws(() => ringtone(track, { ...base, ...args }));
  }
  assert.throws(
    () => ringtone([new Float32Array(rate)], { ...base, end: 1 }),
    /silent/,
  );
});

test("ringtone export checks the actual AAC profile before offering M4R", async () => {
  const mono = {
    isConfigSupported: async (cfg) => ({
      supported: cfg.numberOfChannels === 1,
    }),
  };
  assert.deepEqual(await ringtoneAAC(1, mono), {
    codec: "mp4a.40.2",
    sampleRate: 44100,
    numberOfChannels: 1,
    bitrate: 96000,
  });
  assert.equal(await ringtoneAAC(2, mono), null);
  assert.equal(await ringtoneAAC(1, null), null);
  assert.equal(
    await ringtoneAAC(2, {
      isConfigSupported: async () => {
        throw Error("unavailable");
      },
    }),
    null,
  );
});
