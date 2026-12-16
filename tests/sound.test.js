import test from "node:test";
import assert from "node:assert/strict";
import {
  edit,
  synth,
  inspect,
  wav,
  rate,
  checkSize,
} from "../src/sound/engine.js";
import { spectrum } from "../src/sound/view.js";
import { registerSound } from "../src/sound/index.js";

const f = (...xs) => Float32Array.from(xs);
test("PCM16 WAV header and interleaving clamp instead of wrapping", () => {
  const bytes = wav([f(-2, 0.25), f(2, -0.5)], 48000);
  const v = new DataView(bytes);
  assert.equal(Buffer.from(bytes).toString("ascii", 0, 4), "RIFF");
  assert.equal(v.getUint32(24, true), 48000);
  assert.equal(v.getUint32(40, true), 8);
  assert.deepEqual(
    [44, 46, 48, 50].map((i) => v.getInt16(i, true)),
    [-32768, 32767, 8192, -16384],
  );
});
test("editing keeps source samples intact and channels aligned", () => {
  const a = f(1, 0, 0, 0, 0.5),
    b = f(0, 0, 0, 1, 0),
    t = [[a, b]];
  assert.deepEqual(edit(t, "reverse")[0], f(0.5, 0, 0, 0, 1));
  assert.deepEqual(edit(t, "trim", { start: 0.1, end: 0.4 }, 10), [
    f(0, 0, 0),
    f(0, 0, 1),
  ]);
  assert.throws(() => edit(t, "trim", { start: 1, end: 0.2 }, 10));
  assert.deepEqual(edit(t, "silence", { db: -40, ms: 200 }, 10), [
    f(1, 0, 0.5),
    f(0, 1, 0),
  ]);
  assert.throws(() => edit([[f(0, 0)]], "silence", { db: -40, ms: 100 }, 10));
  assert.deepEqual(edit(t, "channels", { split: "Mono" }), [
    f(0.5, 0, 0, 0.5, 0.25),
  ]);
  assert.deepEqual(edit([[f(1)], [f(0), f(0.5)]], "join", { gap: 0.1 }, 10), [
    f(1, 0, 0),
    f(1, 0, 0.5),
  ]);
  assert.deepEqual(
    edit(t, "fade", { intro: 0.1, outro: 0.1 }, 10)[0],
    f(0, 0, 0, 0, 0),
  );
  assert.equal(inspect(edit([[f(-0.1, 0.4)]], "normalize", { db: 0 })).peak, 1);
  assert.ok(inspect(edit(t, "volume", { db: 6 })).peak > 1.99);
  assert.ok(inspect(edit(t, "clean", { db: -40, cutoff: 80 })).peak < 1);
  assert.throws(() => checkSize(181 * rate));
});
test("generators have finite, bounded samples and accurate spectral peaks", () => {
  const params = {
    hz: 440,
    offset: 7,
    seconds: 1,
    level: 25,
    bpm: 120,
    bar: 4,
    endHz: 1500,
  };
  for (const mode of ["tone", "beats", "click", "noise", "sweep", "chime"]) {
    const clip = synth(mode, params),
      { peak } = inspect(clip);
    assert.equal(clip[0].length, rate);
    assert.ok(peak > 0.1 && peak <= 0.25);
  }
  const beats = synth("beats", params);
  const cycles = (ch) =>
    ch.reduce((n, x, i) => n + Number(x > 0 && ch[i - 1] <= 0), 0);
  assert.deepEqual(beats.map(cycles), [440, 447]);
  const dtmf = synth("dtmf", { keys: "5#", ms: 100, pause: 50, level: 25 });
  assert.equal(dtmf[0].length, rate / 4);
  assert.throws(() => synth("dtmf", { keys: "x" }));
  const bins = spectrum(dtmf[0], 0, 4096);
  assert.ok(bins[72] > 0.1 && bins[124] > 0.1);
});
test("all audio tools register without opening devices", () => {
  const tools = [];
  registerSound({ tool: (...args) => tools.push(args) });
  assert.equal(new Set(tools.map((t) => t[0])).size, 22);
});
