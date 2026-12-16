// Run from the project root after building. AUDIT_ENGINE=chromium|webkit|firefox.
// Every workflow uses a fresh dialog in a disposable, offline browser.
// The only camera, microphone and screen inputs are canvas and audio nodes.
import { chromium, firefox, webkit } from "playwright-core";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import {
  BufferSource,
  Input,
  ALL_FORMATS,
  EncodedPacketSink,
} from "mediabunny";
import { unzipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { GifReader, GifWriter } from "omggif";
import { wav, rate } from "../src/sound/engine.js";
import catalog from "../tests/catalog.json" with { type: "json" };

const engine = process.env.AUDIT_ENGINE || "chromium";
const browser = await { chromium, firefox, webkit }[engine].launch(
  engine === "chromium"
    ? { channel: process.env.MK_CHROME_CHANNEL || "chrome" }
    : {},
);
const wanted = process.env.AUDIT_MEDIA_ONLY
  ? process.env.AUDIT_MEDIA_ONLY.split(",").map(Number)
  : undefined;
if (wanted?.includes(183) && !wanted.includes(170)) wanted.push(170);
const page = await browser.newPage({
  offline: true,
  serviceWorkers: "block",
  acceptDownloads: true,
  viewport: { width: 1280, height: 800 },
});
const problems = [];
page.on("pageerror", (e) => problems.push(e.message));
page.on("request", (r) => {
  if (/^https?:/i.test(r.url())) problems.push("Unexpected external request");
});
page.setDefaultTimeout(10000);
const q = (selector) => page.locator(selector);
const work = q("#work");
const button = (name) => work.getByRole("button", { name, exact: true });
const field = (name) => work.getByLabel(name, { exact: true });
const inputs = q("#work input[type=file]");
const state = () => q("#status").textContent();
const base = resolve("docs");
const file = (name, mimeType, buffer) => ({ name, mimeType, buffer });
const wide = [1440, 900],
  normal = [1024, 640],
  narrow = [640, 450];
const note = (text) => (record.note += (record.note ? " " : "") + text);
let record, clip, photos, animation, avi, narration, convertedMP4;
function act(name) {
  if (!record.actions.includes(name)) record.actions.push(name);
}
async function click(name, locator = button(name)) {
  await locator.click();
  act(name);
}
async function choose(data, index = 0) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    inputs.nth(index).click(),
  ]);
  await chooser.setFiles(data);
  act("Select " + (Array.isArray(data) ? "files" : "file"));
}
async function close() {
  if (await q("dialog").isVisible()) {
    await click("Close", q("#close"));
    await page.waitForFunction(() => !document.querySelector("#work>*"));
    assert.equal(await q("#save-result").getAttribute("href"), null);
  }
}
async function open(name) {
  await close();
  await q("#search").fill(name);
  await click("Open", q('[data-open="' + catalog.indexOf(name) + '"]'));
  assert.equal(await q("#title").textContent(), name);
  assert.equal(await q("#save-result").isVisible(), false);
}
async function layout(...sizes) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    const bad = await page.evaluate(() => {
      const issues = [];
      for (const n of document.querySelectorAll(
        "dialog[open], #work, #work .line, #work button",
      )) {
        if (n.scrollWidth > n.clientWidth + 2)
          issues.push([
            n.tagName,
            n.className,
            n.innerText?.slice(0, 30),
            n.scrollWidth,
            n.clientWidth,
          ]);
      }
      const nodes = [
        ...document.querySelectorAll(
          "#work :is(button,input,select,textarea,a,summary)",
        ),
      ].filter((n) => n.getClientRects().length);
      for (const n of nodes) {
        const box = n.getBoundingClientRect();
        if (box.width <= 0 || box.height <= 0)
          issues.push([n.outerHTML.slice(0, 80), "empty"]);
        if (n.closest(".sound-pad")) continue;
        for (const other of nodes) {
          if (n === other || n.contains(other) || other.contains(n)) continue;
          const o = other.getBoundingClientRect();
          if (
            Math.min(box.bottom, o.bottom) - Math.max(box.top, o.top) > 1 &&
            Math.min(box.right, o.right) - Math.max(box.left, o.left) > 1
          )
            issues.push([
              n.outerHTML.slice(0, 65),
              other.outerHTML.slice(0, 65),
            ]);
        }
      }
      return issues.slice(0, 3);
    });
    assert.deepEqual(bad, [], width + "×" + height + " " + JSON.stringify(bad));
  }
}
// In Chrome, bursts of 16 real clicks at 55 ms intervals saved only the first
// ten files. Keep this automated sweep below that rate even across tool changes.
// Each click, including Save again, must still produce its own download.
const recentDownloads = [];
async function saved(name, locator = button(name), timeout = 12000) {
  const get = async (label, button) => {
    if (recentDownloads.length === 10) {
      const wait = recentDownloads.shift() + 1100 - performance.now();
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    }
    const [d] = await Promise.all([
      page.waitForEvent("download", { timeout }),
      click(label, button),
    ]);
    recentDownloads.push(performance.now());
    try {
      assert.equal(await d.failure(), null);
      const bytes = await readFile(await d.path());
      assert.ok(bytes.length > 0);
      return { name: d.suggestedFilename(), bytes };
    } finally {
      await d.delete();
    }
  };
  const first = await get(name, locator);
  await layout(page.viewportSize().width > 800 ? narrow : normal);
  const retry = await get("Save again", q("#save-result"));
  assert.equal(first.name, retry.name);
  assert.ok(first.bytes.equals(retry.bytes), "Retry returned different data");
  record.files.push(first.name, retry.name);
  return first.bytes;
}
async function run(id, fn) {
  if (wanted && !wanted.includes(id)) return;
  const tool = catalog[id - 1];
  record = { tool, actions: [], files: [], note: "" };
  try {
    await open(tool);
    await layout(wide, normal);
    await fn(id);
    await layout(narrow, wide);
    if (await q("#status.error").count()) throw Error(await state());
    await close();
    assert.deepEqual(problems.splice(0), []);
    console.log(JSON.stringify(record));
  } catch (e) {
    process.exitCode = 1;
    console.error(
      id,
      tool,
      "after",
      record.actions.at(-1),
      record.files.at(-1) || "",
      await state(),
      e.stack?.slice(0, 950),
      problems.splice(0),
    );
  }
}
function installMocks() {
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async () => {} },
  });
  Object.defineProperty(window, "speechSynthesis", {
    value: {
      getVoices: () => [
        {
          name: "Test voice",
          lang: "en-US",
          localService: true,
          default: true,
        },
      ],
      speak: (u) => {
        window.spoken = u.text;
      },
      cancel: () => {
        window.spoken = "";
      },
    },
  });
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  window.print = () => {
    window.printed = document.querySelector("#document-print")?.textContent;
  };
  // Never route oscillator output or the sequencer to the desktop's speakers.
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (dest, ...rest) {
    if (
      this.context instanceof AudioContext &&
      dest === this.context.destination
    ) {
      const mute = this.context.createGain();
      mute.gain.value = 0;
      connect.call(mute, dest);
      dest = mute;
    }
    return connect.call(this, dest, ...rest);
  };
  document.addEventListener(
    "play",
    (event) => {
      event.target.muted = true;
    },
    true,
  );
  window.streams = [];
  async function synthetic({ video, audio }) {
    if (window.denyNextCapture) {
      window.denyNextCapture = false;
      throw new DOMException("Mock input declined", "NotAllowedError");
    }
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 180;
    const stream = video ? canvas.captureStream(24) : new MediaStream();
    const ctx = canvas.getContext("2d");
    let ac,
      i = 0;
    if (audio) {
      ac = new AudioContext();
      await Promise.race([
        ac.resume(),
        new Promise((_, rej) =>
          setTimeout(() => rej(Error("Synthetic audio did not start")), 6000),
        ),
      ]);
      const osc = ac.createOscillator(),
        gain = ac.createGain(),
        out = ac.createMediaStreamDestination();
      osc.frequency.value = 420;
      osc.connect(gain).connect(out);
      gain.gain.value = 0.15;
      for (let j = 1; j <= 40; j++)
        gain.gain.setValueAtTime(
          0.04 + 0.3 * Math.sin(j * j) ** 2,
          ac.currentTime + j * 0.05,
        );
      osc.start();
      stream.addTrack(out.stream.getAudioTracks()[0]);
    }
    const timer = setInterval(() => {
      if (!stream.active) {
        clearInterval(timer);
        ac?.close();
        return;
      }
      if (!video) return;
      ctx.fillStyle = "#b33020";
      ctx.fillRect(0, 0, 160, 180);
      ctx.fillStyle = "#174ca3";
      ctx.fillRect(160, 0, 160, 180);
      ctx.fillStyle = "white";
      ctx.fillRect((i++ * 11) % 300, 40, 12, 100);
    }, 30);
    window.streams.push(stream);
    return stream;
  }
  window.syntheticMedia = synthetic;
  Object.defineProperty(navigator, "mediaDevices", {
    value: { getDisplayMedia: synthetic, getUserMedia: synthetic },
  });
  // Delay only the in-flight operation under a cancellation test. Normal
  // exports run with the original browser APIs and no test timing assumptions.
  window.slowRead = (holdMP3) => {
    let done;
    const gate = new Promise((resolve) => (done = resolve));
    const orig = Blob.prototype.arrayBuffer,
      reader = FileReader.prototype.readAsArrayBuffer,
      post = Worker.prototype.postMessage,
      timeout = window.setTimeout;
    // MP3 runs on the main thread with already decoded samples. Hold its
    // first progress yield until the real Cancel click, even on a fast CPU.
    if (holdMP3) {
      window.setTimeout = function (fn, delay, ...args) {
        if (
          delay === 0 &&
          document
            .querySelector("#status")
            .textContent.startsWith("Encoding MP3 ·")
        ) {
          window.setTimeout = timeout;
          return timeout.call(window, () => gate.then(() => fn(...args)), 0);
        }
        return timeout.call(window, fn, delay, ...args);
      };
    }
    Blob.prototype.arrayBuffer = async function () {
      await gate;
      return orig.call(this);
    };
    FileReader.prototype.readAsArrayBuffer = function (...args) {
      gate.then(() => reader.apply(this, args));
    };
    Worker.prototype.postMessage = function (...args) {
      gate.then(() => post.apply(this, args));
    };
    window.releaseRead = () => {
      Blob.prototype.arrayBuffer = orig;
      FileReader.prototype.readAsArrayBuffer = reader;
      Worker.prototype.postMessage = post;
      if (holdMP3) window.setTimeout = timeout;
      done();
    };
  };
}
async function interrupt(action, stop = "Cancel") {
  await page.evaluate((mp3) => window.slowRead(mp3), action === "Download MP3");
  try {
    await click(action);
    await click(stop);
  } finally {
    await page.evaluate(() => window.releaseRead());
  }
  await button(action).waitFor({ state: "visible" });
  await page.waitForFunction(
    () => !document.querySelector("#work [aria-busy=true]"),
  );
}
async function fixtureVideo() {
  const [type, encoded] = await page.evaluate(async () => {
    const type = "video/webm";
    const s = await window.syntheticMedia({
      video: true,
      audio: true,
    });
    const rec = new MediaRecorder(s, { mimeType: type });
    const parts = [];
    rec.ondataavailable = (e) => parts.push(e.data);
    const complete = new Promise((res, rej) => {
      rec.onstop = res;
      rec.onerror = rej;
    });
    rec.start();
    await new Promise((res) => setTimeout(res, 1950));
    rec.stop();
    await complete;
    s.getTracks().forEach((t) => t.stop());
    const bytes = await new Blob(parts).arrayBuffer();
    const reader = new FileReader();
    const value = new Promise(
      (res) => (reader.onload = () => res(reader.result.split(",")[1])),
    );
    reader.readAsDataURL(new Blob([bytes]));
    return [type, await value];
  });
  return file("stripes.webm", type, Buffer.from(encoded, "base64"));
}
function stereo(seconds = 1.5) {
  const channels = [220, 331].map((hz) =>
    Float32Array.from({ length: rate * seconds }, (_, i) =>
      i > rate * 0.4 && i < rate * 0.8
        ? 0
        : 0.25 * Math.sin((2 * Math.PI * hz * i) / rate),
    ),
  );
  return file("tone.wav", "audio/wav", Buffer.from(wav(channels)));
}
const input = stereo();
function checkPng(buffer) {
  assert.equal(buffer.toString("ascii", 1, 4), "PNG");
  assert.ok(buffer.readUInt32BE(16) > 0 && buffer.readUInt32BE(20) > 0);
}
async function audioInfo(bytes) {
  return page.evaluate(async (b64) => {
    const encoded = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const data = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(
      encoded.buffer,
    );
    const samples = data.getChannelData(0);
    return {
      seconds: data.duration,
      channels: data.numberOfChannels,
      rms: Math.sqrt(
        samples.reduce((sum, n) => sum + n * n, 0) / samples.length,
      ),
    };
  }, bytes.toString("base64"));
}
async function checkAudio(bytes, seconds, channels, eps = 0.035) {
  const audio = await audioInfo(bytes);
  if (seconds)
    assert.ok(Math.abs(audio.seconds - seconds) < eps, JSON.stringify(audio));
  if (channels) assert.equal(audio.channels, channels);
  assert.ok(audio.rms > 0.0001, JSON.stringify(audio));
}
async function checkVideo(bytes, { sound, width, height, seconds } = {}) {
  const source = new Input({
    source: new BufferSource(bytes),
    formats: ALL_FORMATS,
  });
  try {
    const video = await source.getPrimaryVideoTrack();
    assert.ok(video);
    const audio = await source.getPrimaryAudioTrack();
    if (sound !== undefined) assert.equal(!!audio, sound, "audio presence");
    if (width) assert.equal(await video.getDisplayWidth(), width);
    if (height) assert.equal(await video.getDisplayHeight(), height);
    if (seconds) {
      const duration = await source.computeDuration();
      assert.ok(
        Math.abs(duration - seconds) < 0.45,
        "Unexpected video duration " + duration + " vs " + seconds,
      );
    }
    for (const track of [video, audio].filter(Boolean)) {
      const first = await new EncodedPacketSink(track).getFirstPacket();
      assert.ok(first?.data?.length > 0, "Empty media packet");
    }
    if (sound) await checkAudio(bytes);
  } finally {
    source.dispose();
  }
}

async function sequence() {
  await layout(narrow);
  await click("Clear");
  const keys = q(".sound-pad button");
  assert.equal(await keys.count(), 192);
  for (let i = 0; i < 192; i++) {
    if (i === 96) await layout(wide);
    await keys.nth(i).click();
  }
  assert.equal(await q(".sound-pad button[aria-pressed=true]").count(), 192);
  act("192 step buttons");
  await keys.last().press("ArrowRight");
  await page.keyboard.press("Space");
  assert.equal(await keys.nth(176).getAttribute("aria-pressed"), "false");
  await click("Reset");
  await field("Tempo (BPM)").fill("120");
  await click("Play");
  await q(".sound-pad .playing").waitFor();
  await click("Stop");
  assert.equal(await q(".sound-pad .playing").count(), 0);
  await checkAudio(await saved("Download WAV"), 4, 1);
  note(
    "All pads toggled by real clicks. Arrow-key wrap, playback state and decoded four-second loop verified.",
  );
}
async function ringtone() {
  await choose(stereo(20));
  await q(".sound-region").waitFor();
  await click("Last 15 seconds");
  assert.equal(Number(await field("Start (s)").inputValue()), 5);
  await click("Reset");
  await layout(narrow);
  const wave = q(".sound-region");
  await wave.scrollIntoViewIfNeeded();
  const b = await wave.boundingBox();
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * 0.45, b.y + b.height / 2, { steps: 5 });
  await page.mouse.up();
  assert.ok(Number(await field("End (s)").inputValue()) < 12);
  act("Drag waveform");
  await field("Start (s)").fill("1");
  await field("End (s)").fill("20");
  await click("Preview ringtone");
  const aac = await button("Download M4R").isVisible();
  await interrupt(aac ? "Download M4R" : "Download MP3", "Cancel export");
  assert.match(await state(), /Canceled/);
  assert.equal(await q("#save-result").getAttribute("href"), null);
  assert.ok(!(await button("Cancel export").isVisible()));
  await field("End (s)").fill("2");
  await click("Preview ringtone");
  await checkAudio(await saved("Download WAV"), 1, 2);
  await layout(wide);
  await checkAudio(await saved("Download MP3"), 1, 2, 0.12);
  if (aac) await checkAudio(await saved("Download M4R"), 1, 2, 0.18);
  else note("AAC encoder unavailable.");
  note("Selection, cancel and decoded one-second stereo exports verified.");
}
async function deniedCapture() {
  await page.evaluate(() => {
    window.denyNextCapture = true;
  });
  await click("Start recording");
  await q("#status.error").waitFor();
  assert.match(await state(), /Mock input declined/);
  assert.ok(await button("Start recording").isEnabled());
  assert.ok(!(await page.evaluate(() => window.streams.some((s) => s.active))));
  act("Retry after declined access");
}
async function sound(id) {
  if (id < 88) {
    await choose(id === 83 ? [input, { ...input, name: "second.wav" }] : input);
    if (id === 76) {
      await field("Start (s)").fill(".2");
      await field("End (s)").fill("1.2");
    }
    if (id === 83) {
      await click("Move up");
      assert.match(
        await q(".file-order li").first().innerText(),
        /second\.wav/,
      );
    }
    if (id === 86) await q("#work select").selectOption("16000");
    if (id === 87) await q("#work select").selectOption({ index: 1 });
  }
  if (id === 95) {
    await deniedCapture();
    await click("Start recording");
    await button("Stop recording").waitFor();
    await page.waitForFunction(() =>
      document.querySelector("#status").textContent.includes("1 /"),
    );
    await click("Stop recording");
    note("Synthetic microphone through browser MediaRecorder.");
  } else
    await click(
      id >= 88
        ? "Generate preview"
        : id === 87
          ? "Inspect audio"
          : "Preview audio",
    );
  await button("Download WAV").waitFor();
  await layout(narrow);
  const data = await saved("Download WAV");
  assert.equal(data.toString("ascii", 8, 12), "WAVE");
  assert.equal(data.readUInt32LE(24), id === 86 ? 16000 : 44100);
  const seconds =
    { 76: 1, 81: 1.2, 83: 3, 84: 1.1, 92: 0.825, 93: 8, 94: 1, 95: 0 }[id] ??
    (id < 88 ? 1.5 : 3);
  await checkAudio(
    data,
    seconds,
    id === 95 ? 0 : id === 82 || (id >= 88 && id !== 91) ? 1 : 2,
  );
  await layout(wide);
  const chart = await saved("Save graph");
  checkPng(chart);
  assert.equal(chart.readUInt32BE(20), id === 87 ? 400 : 210);
  note("WAV sound, sample rate, duration and graph PNG verified.");
}
async function convertAudio(id) {
  await choose(id === 166 ? clip : input);
  await interrupt("Prepare audio");
  assert.match(await state(), /Canceled/);
  assert.ok(!(await button("Cancel").isVisible()));
  for (const fmt of ["MP3", "WAV"]) {
    await layout(fmt === "MP3" ? narrow : normal);
    await q("#work select").first().selectOption(fmt);
    await click("Prepare audio");
    const bytes = await saved("Download " + fmt);
    await checkAudio(
      bytes,
      id === 166 ? 1.95 : id === 168 ? 1.2 : 1.5,
      id === 166 ? 0 : 2,
      id === 166 ? 0.35 : 0.09,
    );
  }
  note(
    "Canceled during decode, then verified non-silent MP3 and WAV with expected durations.",
  );
}

async function images() {
  const data = await page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = 320;
    c.height = 180;
    const ctx = c.getContext("2d");
    return ["#c6282a", "#134594"].map((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = "white";
      ctx.fillRect(120 * i + 50, 30, 70, 80);
      return c.toDataURL("image/jpeg", 0.85).split(",")[1];
    });
  });
  return data.map((data, i) =>
    file("slide" + i + ".jpg", "image/jpeg", Buffer.from(data, "base64")),
  );
}
async function videoExports(action, expected) {
  const select = q('#work select[name="output"]');
  for (const fmt of await select.locator("option").allTextContents()) {
    await select.selectOption(fmt);
    await click(action);
    await layout(narrow);
    await page.waitForFunction(
      () =>
        document.querySelector("#status.error") ||
        [...document.querySelectorAll("#work button")].some(
          (b) => !b.hidden && /^Download (WEBM|MP4)$/.test(b.textContent),
        ),
    );
    assert.ok(!(await q("#status.error").count()), await state());
    const bytes = await saved("Download " + fmt);
    await checkVideo(bytes, expected);
    if (record.tool === "Convert video" && fmt === "MP4") {
      convertedMP4 = file("converted.mp4", "video/mp4", bytes);
    }
    if (action === "Create reel") await checkSlides(bytes, fmt, 1.2);
    await layout(wide);
  }
  note("Recording, packet data, dimensions and audio tracks verified.");
}
async function reel() {
  await choose(photos);
  await field("Seconds per photo").fill(".6");
  await interrupt("Create reel");
  await page.waitForFunction(
    () => document.querySelector("#status").textContent === "Canceled.",
  );
  await videoExports("Create reel", {
    sound: false,
    width: 720,
    height: 1280,
    seconds: 1.2,
  });
}
async function editor(id) {
  if (id >= 122) {
    // Pause loading briefly so Cancel is reachable even with this tiny source.
    await page.evaluate(() => {
      window.holdMedia = (e) => e.stopImmediatePropagation();
      document.addEventListener("loadeddata", window.holdMedia, true);
    });
    await choose(clip);
    await click("Cancel");
    await page.evaluate(() =>
      document.removeEventListener("loadeddata", window.holdMedia, true),
    );
    await page.waitForFunction(
      () => !document.querySelector("#work input[type=file]").disabled,
    );
  }
  await choose(clip);
  const source = q("#work video").first();
  await source.waitFor();
  await layout(narrow);
  assert.match(await work.innerText(), /320 × 180/);
  if (id === 124) {
    await source.evaluate((v) => {
      v.currentTime = 0.4;
    });
    await page.waitForFunction(
      () => !document.querySelector("#work video").seeking,
    );
    note(
      "Loaded synthetic clip, inspected metadata, canceled and reopened, seek verified.",
    );
    return;
  }
  if (id === 122 || id === 123) {
    if (id === 122) {
      await source.evaluate((v) => {
        v.currentTime = 0.4;
      });
      await click("Use current time");
      assert.equal(Number(await field("Frame time (s)").inputValue()), 0.4);
    }
    const png = await saved("Save PNG");
    checkPng(png);
    assert.equal(png.readUInt32BE(16), id === 122 ? 320 : 1280);
    assert.equal(png.readUInt32BE(20), id === 122 ? 180 : 648);
    note("Verified frame dimensions from downloaded PNG.");
    return;
  }
  await field("Start (s)").fill(".15");
  await field("End (s)").fill("1.35");
  if (id === 115) await field("Left (%)").fill("10");
  if (id === 117) await field("Longest edge (px)").fill("160");
  if (id === 118 || id === 109) await q("#work textarea").fill("Study group");
  if (id === 119) await field("Saturation (%)").fill("0");
  if (id === 120) await field("Target MB").fill(".2");
  await click("Preview frame");
  const [width, height] = {
    113: [180, 320],
    115: [288, 180],
    116: [180, 320],
    117: [160, 90],
  }[id] ?? [320, 180];
  await page.waitForFunction(
    () =>
      document.querySelector("#status.error") ||
      (document.querySelector("#work canvas:not([hidden])") &&
        !document.querySelector("#work [aria-busy]")),
  );
  assert.equal(await q("#status.error").count(), 0, await state());
  const frame = await q("#work canvas").evaluate((c) => {
    const colors = [0.12, 0.88].map((t) => [
      ...c.getContext("2d").getImageData(t * c.width, 20, 1, 1).data,
    ]);
    return { width: c.width, height: c.height, colors };
  });
  assert.deepEqual([frame.width, frame.height], [width, height]);
  if (id === 114)
    assert.ok(
      frame.colors[0][2] > frame.colors[0][0],
      "Missing horizontal mirror",
    );
  if (id === 119)
    assert.ok(
      Math.abs(frame.colors[1][0] - frame.colors[1][2]) <= 1,
      "Expected gray preview",
    );
  await click("Export video");
  await click("Cancel");
  await page.waitForFunction(
    () => document.querySelector("#status").textContent === "Canceled.",
  );
  await layout(normal);
  await videoExports("Export video", {
    width,
    height,
    sound: id !== 111,
    seconds: id === 112 ? 0.8 : 1.2,
  });
}
async function videoRecorder(id) {
  await deniedCapture();
  await q("#work input[type=checkbox]").check();
  await click("Start recording");
  await click("Discard");
  await page.waitForFunction(
    () =>
      document.querySelector("#status").textContent === "Recording discarded.",
  );
  const select = q('#work select[name="output"]');
  for (const fmt of await select.locator("option").allTextContents()) {
    await select.selectOption(fmt);
    await click("Start recording");
    await layout(narrow);
    await page.waitForFunction(() =>
      document.querySelector("#status").textContent.includes("1 /"),
    );
    await click("Stop and preview");
    const bytes = await saved("Download " + fmt);
    await checkVideo(bytes, { width: 320, height: 180, sound: true });
    await layout(normal);
  }
  assert.equal(
    await page.evaluate(() => window.streams.some((s) => s.active)),
    false,
  );
  note(
    "Synthetic " +
      (id === 125 ? "screen" : "camera") +
      " and audio only. Verified discard, saved recordings and track cleanup.",
  );
}
async function extra(id) {
  await choose(clip);
  if (id === 173 || id === 175) {
    await choose({ ...clip, name: "second.webm" }, 1);
    await click("Auto-align");
    await button("Save WAV").waitFor();
    assert.equal(await field("B offset (ms)").inputValue(), "0");
    await click("Compare frames");
    await work.getByText(/Left A/).waitFor();
    await checkAudio(await saved("Save WAV"), 1.95, 2, 0.35);
    assert.match((await saved("Save timing")).toString(), /correlation/i);
  }
  if (id === 175) {
    await interrupt("Review offset");
    await field("B offset (ms)").fill("100");
    await click("Review offset");
    assert.match((await saved("Save timing")).toString(), /100 ms/);
    note(
      "Identical clips aligned at zero, changed offset visible in timing file, compared frames and stereo audio verified.",
    );
    return;
  }
  if (id !== 176) {
    await click("Preview audio");
    await checkAudio(await saved("Save WAV"), 1.95, 0, 0.35);
  }
  await click("Export video");
  await click("Cancel");
  await page.waitForFunction(
    () => document.querySelector("#status").textContent === "Canceled.",
  );
  await videoExports("Export video", {
    width: 320,
    height: 180,
    sound: true,
    seconds: 1.95,
  });
}

function smallGif() {
  const bytes = Buffer.alloc(16384);
  const writer = new GifWriter(bytes, 320, 180, {
    palette: [0x248844, 0xf39144],
  });
  for (const i of [0, 1])
    writer.addFrame(0, 0, 320, 180, Buffer.alloc(320 * 180, i), { delay: 50 });
  return bytes.subarray(0, writer.end());
}
async function gif(id) {
  const action =
    id === 158 ? "Download PNGs" : id === 160 ? "Export video" : "Export GIF";
  if (id === 156) {
    await choose(
      Array.from({ length: 70 }, (_, i) => ({
        ...photos[i % 2],
        name: "slide" + i + ".jpg",
      })),
    );
    await interrupt(action);
    await choose(photos);
  } else {
    await choose(
      id === 157
        ? clip
        : file("test.gif", "image/gif", animation ?? smallGif()),
    );
    if (id === 157) {
      await field("Frames per second").fill("24");
      await field("Maximum width (px)").fill("320");
    }
    await interrupt(action);
  }
  assert.ok(!(await button("Cancel").isVisible()));
  await layout(narrow);
  if (id === 157) {
    await field("Length (seconds)").fill(".75");
    await field("Frames per second").fill("8");
  }
  if (id === 159) await field("Maximum width (px)").fill("160");
  if (id === 160) {
    const select = q("#work select");
    for (const fmt of await select.locator("option").allTextContents()) {
      await select.selectOption(fmt);
      const bytes = await saved(action);
      await checkVideo(bytes, {
        sound: false,
        width: 320,
        height: 180,
        seconds: 1,
      });
      await checkSlides(bytes, fmt, 1);
    }
    note("Verified one silent loop in each supported format.");
    return;
  }
  const bytes = await saved(action);
  if (id === 158) {
    const entries = unzipSync(bytes);
    assert.equal(Object.keys(entries).length, 2);
    for (const part of Object.values(entries)) checkPng(Buffer.from(part));
    note("Opened ZIP and checked each extracted PNG.");
  } else {
    const reader = new GifReader(bytes);
    assert.equal(reader.numFrames(), id === 157 ? 6 : 2);
    assert.equal(reader.width, id === 159 ? 160 : 320);
    assert.equal(reader.height, id === 159 ? 90 : 180);
    const out = Buffer.alloc(reader.width * reader.height * 4);
    reader.decodeAndBlitFrameRGBA(0, out);
    const first = Buffer.from(out);
    reader.decodeAndBlitFrameRGBA(1, out);
    if (id !== 157) assert.ok(!first.equals(out), "Duplicate animation frames");
    if (id === 156) animation = bytes;
    note("Decoded frame count, dimensions and pixel data.");
  }
}

async function speech() {
  const text = field("Text to read");
  const sentence =
    "It is time to study. This is a short example of a local voice recording. Good morning and welcome to the class.";
  await text.fill(sentence);
  await click("Play");
  assert.equal(await page.evaluate(() => window.spoken), sentence);
  await click("Pause");
  await field("Speed (×)").fill("1.2");
  await click("Resume");
  await click("Stop");
  assert.equal(await page.evaluate(() => window.spoken), "");
  await click("Narration options", q("#work summary"));
  await choose(resolve(base, "MunchKit-Narration.pack"));
  await layout(narrow);
  await interrupt("Download English WAV", "Cancel export");
  narration = await saved("Download English WAV");
  await checkAudio(narration, null, 1);
  assert.equal(narration.readUInt32LE(24), 16000);
  await click("Forget pack");
  assert.ok(await inputs.first().isVisible());
  note(
    "System voice controls used a silent mock. Synthesized and decoded a real 16 kHz mono WAV with the local pack.",
  );
}
async function subtitles() {
  const stamp = (i) => "00:00:" + String(i).padStart(2, "0") + ",000";
  const srt = Array.from({ length: 11 }, (_, i) =>
    [i + 1, stamp(i) + " --> " + stamp(i + 1), "Line " + (i + 1)].join("\n"),
  ).join("\n\n");
  await q("#work textarea").first().fill(srt);
  await click("Open pasted text");
  await click("Next");
  await work.getByText("Cue 11", { exact: true }).waitFor();
  await click("Previous");
  await layout(narrow);
  await field("Go to cue").fill("11");
  await click("Go");
  await click("Insert after");
  await click("Remove", button("Remove").last());
  await click("New subtitles");
  await click("Restore previous cues");
  await field("Offset (ms)").fill("250");
  await click("Shift all");
  await click("Validate");
  assert.match(await state(), /11 cues/);
  const output = await saved("Save SRT");
  assert.match(output.toString(), /00:00:00,250 --> 00:00:01,250/);
  await choose(file("captions.srt", "application/x-subrip", output));
  await layout(normal);
  const vtt = await saved("Save VTT");
  assert.match(vtt.toString(), /^WEBVTT[\s\S]*00:00:10\.250[\s\S]*Line 11/);
  note(
    "Paged, inserted, removed, restored, shifted, saved and reimported 11 cues.",
  );
}
async function transcribe() {
  assert.ok(narration?.length, "Requires the Text to speech WAV fixture");
  await choose(file("example.wav", "audio/wav", narration));
  await choose(resolve(base, "MunchKit-Voice.pack"), 1);
  await interrupt("Transcribe", "Stop");
  await click("Transcribe");
  await page.waitForFunction(
    () => document.querySelector(".transcript-cue textarea,#status.error"),
    undefined,
    { timeout: 90000 },
  );
  const transcript = q(".transcript-cue textarea").first();
  assert.ok((await transcript.inputValue()).trim().length > 4);
  await layout(narrow);
  await click(
    "Play passage",
    work.getByRole("button", { name: /^Play from/ }).first(),
  );
  const correction = "Edited recording · 東京";
  await transcript.fill(correction);
  for (const fmt of ["TXT", "VTT", "SRT"]) {
    const data = (await saved("Save " + fmt)).toString();
    assert.ok(data.includes(correction));
    if (fmt === "VTT") assert.ok(data.startsWith("WEBVTT"));
    if (fmt !== "TXT") assert.match(data, / --> /);
  }
  await click("Print or save PDF");
  assert.ok((await page.evaluate(() => window.printed)).includes(correction));
  await page.emulateMedia({ media: "print" });
  try {
    assert.ok(!(await q("dialog").isVisible()));
    assert.ok((await q("#document-print").innerText()).includes(correction));
    if (engine === "chromium") {
      const pdf = await PDFDocument.load(await page.pdf({ format: "Letter" }));
      assert.ok(pdf.getPageCount() >= 1);
      note("Rendered a headless PDF.");
    }
  } finally {
    await page.emulateMedia({ media: "screen" });
    await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  }
  assert.equal(await q("#document-print").count(), 0);
  await click("Forget pack");
  assert.ok(await button("Transcribe").isDisabled());
  note(
    "Transcribed a locally generated voice sample, reviewed and saved edited Unicode text, and checked print contents without a system printer.",
  );
}

// Tiny MJPEG AVI for the real legacy decoder, assembled from the canvas JPEGs.
// Each RIFF chunk carries its own byte count and an optional alignment byte.
function makeAvi() {
  const word = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const chunk = (type, ...pieces) => {
    const data = Buffer.concat(pieces);
    return Buffer.concat([
      Buffer.from(type),
      word(data.length),
      data,
      Buffer.alloc(data.length % 2),
    ]);
  };
  const words = (...numbers) => Buffer.concat(numbers.map(word));
  const size = Math.max(...photos.map((f) => f.buffer.length));
  const main = chunk(
    "avih",
    words(100000, size * 10, 0, 0, 12, 0, 1, size, 320, 180, 0, 0, 0, 0),
  );
  const header = chunk(
    "strh",
    Buffer.from("vidsMJPG"),
    words(0, 0, 0, 1, 10, 0, 12, size, 0xffffffff, 0, 0, 320 + (180 << 16)),
  );
  const info = chunk(
    "strf",
    words(40, 320, 180, 1 + (24 << 16)),
    Buffer.from("MJPG"),
    words(size, 0, 0, 0, 0),
  );
  const headers = chunk(
    "LIST",
    Buffer.from("hdrl"),
    main,
    chunk("LIST", Buffer.from("strl"), header, info),
  );
  const frames = Array.from({ length: 12 }, (_, i) =>
    chunk("00dc", photos[i % 2].buffer),
  );
  const movie = chunk("LIST", Buffer.from("movi"), ...frames);
  return file(
    "example.avi",
    "video/x-msvideo",
    chunk("RIFF", Buffer.from("AVI "), headers, movie),
  );
}
async function legacy() {
  await choose(avi);
  await click("Supported formats and limits", q("#work summary"));
  await choose(resolve(base, "munchkit-legacy-video-v1.zip"), 1);
  await interrupt("Convert to MP4");
  await layout(narrow);
  await click("Convert to MP4");
  await page.waitForFunction(
    () =>
      document.querySelector("#status.error") ||
      document.querySelector("#work video"),
  );
  assert.ok(!(await q("#status.error").count()), await state());
  await checkVideo(await saved("Download MP4"), {
    width: 320,
    height: 180,
    sound: false,
    seconds: 1.2,
  });
  assert.match(await work.innerText(), /12 frames/);
  note(
    "Decoded a generated 12-frame MJPEG AVI with the optional ZIP, then parsed the H.264 MP4.",
  );
}
async function remux() {
  await choose(clip);
  const selector = q("#work select");
  await button("Remux video").waitFor();
  await interrupt("Remux video");
  await q("#work input[type=checkbox]").check();
  // Some browsers record VP8, which cannot be copied into every container.
  // Reuse a real MP4 export to reach any remaining compatible formats.
  const pending = new Set(await selector.locator("option").allTextContents());
  async function available(seconds) {
    for (const fmt of pending) {
      await selector.selectOption(fmt);
      if (!(await button("Remux video").isVisible())) continue;
      await click("Remux video");
      await layout(narrow);
      const bytes = await saved("Download " + fmt);
      await checkVideo(bytes, { width: 320, height: 180, seconds });
      assert.match(await work.innerText(), /2 tracks/);
      pending.delete(fmt);
      await layout(wide);
    }
  }
  await available(1.95);
  if (pending.size && convertedMP4) {
    await choose(convertedMP4);
    await selector.selectOption("MP4");
    await button("Remux video").waitFor();
    await available(1.2);
  }
  assert.ok(record.files.length);
  note(
    "Verified preserved dimensions, duration and both tracks for each compatible container.",
  );
}
async function router() {
  await choose(file("notes.txt", "text/plain", Buffer.from("Not media")));
  await q("#status.error").waitFor();
  assert.match(await state(), /No conversion matches/);
  assert.equal(await q("#work select").isVisible(), false);
  await close();
  await open("Media converter");
  for (const data of [
    input,
    clip,
    photos[0],
    file("test.gif", "image/gif", animation ?? smallGif()),
    avi,
  ]) {
    if (data !== input) await open("Media converter");
    await choose(data);
    const options = q("#work select");
    await options.waitFor();
    const destinations = await options.locator("option").allTextContents();
    for (const [i, destination] of destinations.entries()) {
      if (i) {
        await open("Media converter");
        await choose(data);
      }
      await options.selectOption(destination);
      await layout(i % 2 ? narrow : normal);
      const next = q("#work button").first();
      const name = await next.textContent();
      assert.match(name, /^Continue to /);
      await click(name, next);
      assert.equal(
        await q("#title").textContent(),
        name.slice("Continue to ".length),
      );
      assert.equal(
        await inputs.first().evaluate((f) => f.files[0]?.name),
        data.name,
      );
      if (destination === "WAV") {
        await click("Prepare audio");
        await checkAudio(await saved("Download WAV"), 1.5, 2);
      }
    }
  }
  note(
    "Rejected a text file, reopened and checked conversion routing with audio, video, JPEG, GIF and AVI, then decoded a routed WAV.",
  );
}

// Decode both stills from the file the browser actually saved. Checking only
// a valid header misses truncated last frames and black recordings.
async function checkSlides(bytes, format, expected) {
  const type = format.toLowerCase().includes("mp4")
    ? "video/mp4"
    : "video/webm";
  const colors = await page.evaluate(
    async ({ type, b64, expected }) => {
      const video = document.createElement("video");
      video.muted = true;
      const url = URL.createObjectURL(
        new Blob([Uint8Array.from(atob(b64), (s) => s.charCodeAt(0))], {
          type,
        }),
      );
      function wait(event) {
        return new Promise((res, rej) => {
          const stop = setTimeout(
            () => rej(Error("Timed out during " + event)),
            7000,
          );
          video.addEventListener(
            event,
            () => {
              clearTimeout(stop);
              res();
            },
            { once: true },
          );
          video.onerror = () => {
            clearTimeout(stop);
            rej(Error("Unreadable result " + type));
          };
        });
      }
      const seek = async (t) => {
        const done = wait("seeked");
        video.currentTime = t;
        await done;
      };
      try {
        const ready = wait("loadeddata");
        video.src = url;
        await ready;
        if (video.duration === Infinity) await seek(1e8);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const context = canvas.getContext("2d");
        const samples = [];
        for (const fraction of [0.2, 0.7]) {
          await seek(expected * fraction);
          context.drawImage(
            video,
            Math.floor(video.videoWidth * 0.1),
            Math.floor(video.videoHeight * 0.5),
            2,
            2,
            0,
            0,
            1,
            1,
          );
          samples.push([...context.getImageData(0, 0, 1, 1).data]);
        }
        return samples;
      } finally {
        video.removeAttribute("src");
        video.load();
        URL.revokeObjectURL(url);
      }
    },
    { b64: bytes.toString("base64"), type, expected },
  );
  assert.ok(
    colors[0].some((v, i) => i < 3 && Math.abs(v - colors[1][i]) > 50),
    JSON.stringify(colors),
  );
}

try {
  await page.addInitScript(installMocks);
  if (process.env.AUDIT_TRACE)
    await (await import("./audit-trace.mjs")).trace(page);
  await page.goto(pathToFileURL(resolve(base, "index.html")).href);
  await page.evaluate(() => document.fonts.ready);
  assert.ok(
    await page.evaluate(
      () =>
        typeof window.syntheticMedia === "function" &&
        navigator.mediaDevices.getUserMedia === window.syntheticMedia &&
        navigator.mediaDevices.getDisplayMedia === window.syntheticMedia,
    ),
    "Synthetic media inputs were not installed",
  );
  await q("#theme").click();
  await q("#theme").click();
  clip = await fixtureVideo();
  await checkVideo(clip.buffer, {
    width: 320,
    height: 180,
    sound: true,
    seconds: 1.95,
  });
  photos = await images();
  await run(108, reel);
  for (let id = 109; id <= 124; id++) await run(id, editor);
  await run(125, videoRecorder);
  await run(126, videoRecorder);
  for (let id = 173; id <= 176; id++) await run(id, extra);
  for (let id = 156; id <= 160; id++) await run(id, gif);
  await run(170, speech);
  await run(172, subtitles);
  await run(183, transcribe);
  avi = makeAvi();
  await run(188, remux);
  await run(189, legacy);
  await run(190, router);
  await run(74, sequence);
  await run(75, ringtone);
  for (let id = 76; id <= 95; id++) await run(id, sound);
  for (let id = 165; id <= 168; id++) await run(id, convertAudio);
} finally {
  await browser.close();
}
