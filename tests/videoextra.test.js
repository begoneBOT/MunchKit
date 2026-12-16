import test from "node:test";
import assert from "node:assert/strict";
import {
  rate,
  mix,
  notch,
  clean,
  sync,
  comparison,
} from "../src/videoextra/audio.js";
import {
  motion,
  smooth,
  tracker,
  stabilizer,
} from "../src/videoextra/stabilize.js";
import { registerVideoExtra } from "../src/videoextra/index.js";

const close = (a, b, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tolerance, a + " vs " + b);
const track = (n, fn) =>
  Float32Array.from({ length: n }, (_, i) => fn(i / rate, i));
const tone = (hz, t) => Math.sin(2 * Math.PI * hz * t);
function random(seed = 11) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

test("mix delays and advances B, keeps independent levels and pads on the video timeline", () => {
  const l = track(96, () => 0.1),
    r = track(96, () => 0.3),
    other = track(40, (_, i) => i / 100);
  const { clip } = mix([l, r], [other], 100, {
    base: 200,
    extra: 50,
    offset: 1,
  });
  close(clip[0][31], 0.2);
  close(clip[0][34], 0.21);
  close(clip[1][34], 0.61);
  close(clip[0][90], 0.2);
  close(clip[0][99], 0);
  const {
    clip: [early],
  } = mix([], [other], 80, { base: 0, offset: -1 });
  close(early[0], 0.32);
  close(early[7], 0.39);
  close(early[8], 0);
  assert.throws(() => mix([l], [other], 100, { offset: 5 }));
  assert.throws(() => mix([l], [other], 100, { base: 0, extra: 0 }));
});
test("fades and clipping prevention retain relative stereo levels and leave original samples alone", () => {
  const left = track(128, () => 0.5),
    right = track(128, () => 0.25);
  const { clip, gain } = mix([], [left, right], 128, {
    base: 0,
    extra: 300,
    fade: 1,
  });
  assert.ok(gain < 0);
  close(clip[0][0], 0);
  close(clip[1][127], 0);
  close(clip[0][64], 0.98);
  close(clip[1][64], 0.49);
  close(left[0], 0.5);
});
test("cleanup attenuates narrow hum and quiet gaps while retaining speech frequencies", () => {
  const x = track(rate * 2, (t) => 0.16 * tone(60, t) + 0.2 * tone(550, t));
  const amp = (ch, hz) =>
    Math.abs(
      ch
        .subarray(rate)
        .reduce((sum, v, i) => sum + 2 * v * tone(hz, i / rate), 0) / rate,
    );
  const y = notch(x, 60);
  assert.ok(amp(y, 60) < 0.0001);
  close(amp(y, 550), 0.2, 0.001);
  const {
    clip: [wet],
  } = clean([x], { hz: 60 });
  assert.ok(amp(wet, 60) < 0.0001);
  assert.ok(amp(wet, 550) > 0.17);
  const {
    clip: [dry],
  } = clean([x], { wet: 0 });
  assert.deepEqual(dry, x);
  const quiet = track(2 * rate, (t) => (t < 1 ? 0.2 : 0.0001) * tone(740, t));
  const {
    clip: [filtered],
  } = clean([quiet], { db: -40 });
  assert.ok(Math.abs(filtered[rate * 1.9 + 4]) < 1e-6);
});

test("sync locates a shared event with leading silence, mic inversion, level changes and added noise", () => {
  const rng = random();
  const signal = track(
    rate * 4,
    (t) => (rng() - 0.5) * (0.1 + 0.7 * Math.sin(4 * t * t) ** 6),
  );
  const shifted = track(
    rate * 5,
    (_, i) => -0.4 * (signal[i - 377 * 32] || 0) + 0.02 * (rng() - 0.5),
  );
  const match = sync([signal], [shifted], 1);
  assert.equal(match.offset, -377);
  assert.equal(match.precise, true);
  const reversed = sync([shifted], [signal], 1);
  assert.equal(reversed.offset, 377);
  const tracks = comparison([signal], [shifted], match.offset);
  assert.equal(tracks[0].length, signal.length);
  assert.equal(tracks[1][0], shifted[377 * 32]);
  close(match.overlap, 4);
});
test("sync does not propose a convincing offset for ambiguous, empty or unrelated recordings", () => {
  const rng = random();
  const silent = new Float32Array(4 * rate);
  const repeated = track(rate * 4, (t) => tone(500, t));
  const train = track(
    rate * 4,
    (t) => tone(500, t) * Math.cos(2 * Math.PI * t) ** 6,
  );
  const noise = () => track(4 * rate, () => rng() - 0.5);
  for (const input of [silent, repeated, train])
    assert.throws(() => sync([input], [input], 1));
  assert.throws(() => sync([noise()], [noise()], 1));
  assert.throws(() => sync([noise()], [silent.slice(0, 1000)], 1));
  assert.throws(() => comparison([noise()], [noise()], 5000));
});
test("stabilizer tracks translated frames, ignores uniform detail and bounds camera corrections", () => {
  const w = 160,
    h = 100,
    rng = random();
  const image = Uint8Array.from({ length: w * h }, () => 255 * rng());
  const shifted = image.map((_, i) => image[i - 4 + 3 * w] ?? 0);
  const d = motion(image, shifted, w, h);
  close(d.x, 4, 0.1);
  close(d.y, -3, 0.1);
  assert.equal(d.reset, false);
  const blank = new Uint8Array(w * h);
  assert.ok(motion(blank, blank, w, h).reset);
  assert.ok(motion(image, blank, w, h).reset);
  const estimate = smooth({ x: 4, y: -4 }, d, 1 / 30, 0.5, { x: 5, y: 5 });
  assert.deepEqual(estimate, { x: 5, y: -5 });
  assert.deepEqual(smooth(estimate, d, 1, 0.5, { x: 5, y: 5 }), { x: 0, y: 0 });
});
test("four tools register without invoking any browser media APIs", () => {
  const list = [];
  registerVideoExtra({ tool: (...args) => list.push(args) });
  assert.equal(list.length, 4);
  assert.equal(new Set(list.map(([title]) => title)).size, 4);
  assert.ok(list.every(([, category]) => category === "Video"));
});

test("motion reference survives repeated returns and resets on playback gaps", () => {
  const randomValue = random(),
    w = 88,
    h = 64;
  const source = Uint8Array.from({ length: w * h }, () => 255 * randomValue());
  const shifted = source.map((_, i) => source[i - 3 + 2 * w] ?? 0);
  const track = tracker(w, h, 0.4, { x: 8, y: 8 });
  track(source, 0);
  const moved = track(shifted, 0.03);
  close(moved.x, 3, 0.1);
  close(moved.y, -2, 0.1);
  assert.deepEqual(track(shifted, 0.045), moved);
  const returned = track(source, 0.06);
  assert.ok(Math.abs(returned.x) < 0.4 && Math.abs(returned.y) < 0.4);
  assert.deepEqual(track(shifted, 0.5), { x: 0, y: 0 });
});

test("motion analysis and the output crop always use the same frozen frame", (t) => {
  const prior = globalThis.document;
  t.after(() => {
    if (prior) globalThis.document = prior;
    else delete globalThis.document;
  });
  const inputs = [];
  const video = { currentTime: 0 };
  const out = { drawImage: (input) => inputs.push(input) };
  globalThis.document = {
    createElement() {
      return {
        getContext() {
          return {
            ...out,
            getImageData: () => ({ data: new Uint8Array(176 * 99 * 4) }),
          };
        },
      };
    },
  };
  stabilizer(
    { w: 320, h: 180, cw: 320, ch: 180 },
    { margin: 8, damping: 0.35 },
  ).paint(out, video);
  assert.equal(inputs[0], video);
  assert.notEqual(inputs[1], video);
  assert.equal(inputs[1], inputs[2]);
});

test("recorder fixes only the observed final MP4 frame underflow, preserving offsets, payload and valid recordings", async () => {
  const { finalizeRecording } = await import("../src/video/recording.js");
  const word = (x) => {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(x);
    return b;
  };
  const box = (type, content) =>
    Buffer.concat([word(8 + content.length), Buffer.from(type), content]);
  const run = (first, last) =>
    box(
      "trun",
      Buffer.concat([
        word(0x701),
        word(2),
        word(400),
        word(first),
        word(128),
        word(0x10000),
        word(last),
        word(120),
        word(0x10000),
      ]),
    );
  const recording = (first, last) =>
    new Blob(
      [
        box("ftyp", Buffer.from("isom")),
        box("moof", box("traf", run(20, 20))),
        box("mdat", word(0xffffffff)),
        box("moof", box("traf", run(first, last))),
        box("mdat", Buffer.from("immutable video sample")),
      ],
      { type: "video/mp4" },
    );
  const wrong = recording(1, 0xffffffff);
  const fixed = await finalizeRecording(wrong);
  assert.equal(fixed.size, wrong.size);
  assert.deepEqual(
    await fixed.arrayBuffer(),
    await recording(1, 1).arrayBuffer(),
  );
  const underflow = await finalizeRecording(recording(1, 0xfffffffc));
  assert.deepEqual(await underflow.arrayBuffer(), await fixed.arrayBuffer());
  const valid = recording(20, 20);
  assert.equal(await finalizeRecording(valid), valid);
  const earlier = recording(0xffffffff, 20);
  assert.equal(await finalizeRecording(earlier), earlier);
  const other = new Blob([wrong], { type: "video/webm" });
  assert.equal(await finalizeRecording(other), other);
});
