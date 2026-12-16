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
