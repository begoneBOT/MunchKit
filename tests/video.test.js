import test from "node:test";
import assert from "node:assert/strict";
import {
  layout,
  interval,
  times,
  bitrate,
  drawFrame,
} from "../src/video/layout.js";
import { formats, stopTracks } from "../src/video/media.js";
import { registerVideo } from "../src/video/index.js";

test("framing rotates, crops, fits and fills without stretching", () => {
  const a = layout(1920, 1080, { turn: 90 });
  assert.deepEqual([a.cw, a.ch, a.dw, a.dh], [1080, 1920, 1920, 1080]);
  const b = layout(1920, 1080, { ratio: "1:1", edge: 1080, fit: "Fit" });
  assert.equal(b.dw, 1080);
  assert.equal(b.dh, 607.5);
  const c = layout(1920, 1080, {
    left: 25,
    right: 25,
    top: 20,
    bottom: 20,
    ratio: "1:1",
    edge: 720,
    fit: "Fill",
  });
  assert.deepEqual(
    [c.x, c.y, c.w, c.h, c.ch, c.dh],
    [480, 216, 960, 648, 720, 720],
  );
  assert.throws(() => layout(1920, 1080, { left: 50, right: 50 }));
  assert.throws(() => layout(16000, 16000, {}));
});
test("section, speed, timestamps and size estimates stay bounded", () => {
  assert.equal(interval(60, { start: 12, end: 20, speed: 0.5 }).seconds, 16);
  assert.throws(() => interval(60, { start: 12, end: 12 }));
  assert.throws(() => interval(200, {}));
  assert.throws(() => interval(90, { end: 91 }));
  assert.deepEqual(times(4, 2), [1, 3]);
  assert.equal(bitrate({ target: 10, mute: true }, 10), 7520000);
  assert.equal(bitrate({ target: 10, mute: false }, 10), 7392000);
  assert.throws(() => bitrate({ target: 0.1 }, 180));
});
test("captions only appear within the specified source interval", () => {
  const labels = [];
  const noop = () => {};
  const ctx = {
    save: noop,
    restore: noop,
    fillRect: noop,
    drawImage: noop,
    scale: noop,
    rotate: noop,
    translate: noop,
    fillText: (s) => labels.push(s),
  };
  for (const time of [0, 1, 2])
    drawFrame(
      ctx,
      {},
      layout(640, 480, {}),
      { caption: "one\ntwo", from: 1, to: 2, font: 5 },
      time,
    );
  assert.deepEqual(labels, ["one", "two"]);
});
test("only supported formats appear and both camera tracks stop", () => {
  assert.deepEqual(formats({ isTypeSupported: (m) => m.endsWith("mp4") }), [
    "video/mp4",
  ]);
  assert.deepEqual(formats(null), []);
  let count = 0;
  const track = { stop: () => count++ };
  stopTracks({ getTracks: () => [track, track] });
  assert.equal(count, 2);
});
test("all video tools render an input without opening capture devices", () => {
  const all = [];
  const mock = () => ({
    style: {},
    setAttribute() {},
    append() {},
    replaceChildren() {},
  });
  const kit = {
    tool: (...args) => all.push(args),
    node: mock,
    line: mock,
    field: mock,
    button: mock,
    work: { querySelectorAll: () => [] },
    active: () => () => true,
    onClose() {},
  };
  registerVideo(kit);
  assert.equal(new Set(all.map((x) => x[0])).size, 19);
  for (const [name, , , , render] of all) {
    let n = 0;
    kit.files = kit.field = (label, type) => {
      if (!Array.isArray(type)) n++;
      return mock();
    };
    render();
    assert.ok(n, name);
  }
});

test("cancel does not depend on the browser delivering a final media chunk", async (t) => {
  const { capture } = await import("../src/video/media.js");
  const ac = new AbortController();
  let stopped = false;
  const previous = globalThis.MediaRecorder;
  t.after(() => {
    if (previous) globalThis.MediaRecorder = previous;
    else delete globalThis.MediaRecorder;
  });
  globalThis.MediaRecorder = class {
    start() {
      this.state = "recording";
    }
    stop() {
      stopped = true;
      this.state = "inactive";
    }
  };
  const pending = capture({}, "video/webm", 1000000, ac.signal, () => {});
  ac.abort();
  await assert.rejects(pending, { name: "AbortError" });
  assert.equal(stopped, true);
});

test("video color works without native canvas filters and supports 300% saturation", () => {
  const noop = () => {};
  let pixel;
  const ctx = {
    fillRect: noop,
    save: noop,
    translate: noop,
    scale: noop,
    rotate: noop,
    drawImage: noop,
    restore: noop,
    getImageData: () => ({ data: new Uint8ClampedArray([120, 40, 30, 255]) }),
    putImageData: (frame) => {
      pixel = Array.from(frame.data);
    },
  };
  const color = (amount) =>
    drawFrame(
      ctx,
      {},
      layout(160, 90, {}),
      { brightness: 100, contrast: 100, color: amount },
      0,
    );
  color(0);
  assert.deepEqual(pixel, [56, 56, 56, 255]);
  color(300);
  assert.deepEqual(pixel, [247, 7, 0, 255]);
  assert.throws(() => color(301));
});

test("photo reels and GIF video keep drawing through the final hold, release capture, and report hidden tabs", async (t) => {
  const { captureSlides } = await import("../src/video/media.js");
  const globals = [
    "document",
    "MediaRecorder",
    "requestAnimationFrame",
    "cancelAnimationFrame",
  ];
  const before = globals.map((k) =>
    Object.getOwnPropertyDescriptor(globalThis, k),
  );
  t.after(() =>
    globals.forEach((k, i) => {
      if (before[i]) Object.defineProperty(globalThis, k, before[i]);
      else delete globalThis[k];
    }),
  );
  globalThis.document = Object.assign(new EventTarget(), { hidden: false });
  globalThis.MediaRecorder = class {
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      this.ondataavailable({
        data: new Blob(["sample"], { type: "video/webm" }),
      });
      this.onstop();
    }
  };
  let tick,
    stops = 0;
  globalThis.requestAnimationFrame = (fn) => ((tick = fn), 1);
  globalThis.cancelAnimationFrame = () => {
    tick = null;
  };
  const canvas = {
    captureStream: () => ({ getTracks: () => [{ stop: () => stops++ }] }),
  };
  const frames = [];
  const run = () =>
    captureSlides(
      canvas,
      "video/webm",
      1000000,
      30,
      [500, 500],
      (i) => frames.push(i),
      new AbortController().signal,
    );
  const recording = run();
  for (const time of [0, 400, 500, 800, 980, 1000]) tick(time);
  assert.deepEqual(frames, [0, 0, 0, 1, 1, 1]);
  assert.ok((await recording).size);
  assert.equal(tick, null);
  const hidden = run();
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await assert.rejects(hidden, /visible/);
  assert.equal(stops, 2);
});

test("the WebM muxer preserves irregular slide durations including the final hold", async () => {
  const { webmFile } = await import("../src/video/slides-worker.js");
  const { Input, BufferSource, WEBM, EncodedPacketSink } =
    await import("mediabunny");
  // Timeline test only. Browser checks encode and decode real VP8 pixels.
  const blocks = [0, 1, 2].map((n) =>
    Uint8Array.of(0x10, 0, 0, 0x9d, 1, 0x2a, 16, 0, 16, 0, n),
  );
  const bytes = await webmFile({
    width: 16,
    height: 16,
    durations: [300, 600, 1200],
    blocks,
  });
  const reader = new Input({
    formats: [WEBM],
    source: new BufferSource(bytes),
  });
  try {
    const track = await reader.getPrimaryVideoTrack();
    const result = [];
    for await (const packet of new EncodedPacketSink(track).packets())
      result.push([packet.timestamp, packet.duration]);
    assert.deepEqual(result, [
      [0, 0.3],
      [0.3, 0.6],
      [0.9, 1.2],
    ]);
    assert.equal(await reader.computeDuration(), 2.1);
    assert.equal(await reader.getPrimaryAudioTrack(), null);
  } finally {
    reader.dispose();
  }
});
