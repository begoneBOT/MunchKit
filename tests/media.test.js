import test from "node:test";
import assert from "node:assert/strict";
import { destinations } from "../src/media.js";
import { suggest } from "../src/route.js";
import { app } from "./helpers.js";

const cases = [
  ["grid.jpg", "\xff\xd8\xff", "JPEG", "Image converter"],
  ["capture.tiff", "II*\x00", "JPEG · ZIP", "Batch image converter"],
  ["sound.wav", "RIFF----WAVE", "MP3", "Audio converter"],
  ["voice.m4r", "1234ftypM4A ", "Ringtone", "Ringtone maker"],
  ["movie.mp4", "1234ftypisom", "MKV · copy tracks", "Remux video"],
  ["movie.mp4", "1234ftypisom", "MP3 · soundtrack", "Extract video audio"],
  ["movie.mov", "1234ftypqt  ", "MP4 · re-encode", "Convert video"],
  [
    "recording.AVI",
    "RIFF1234AVI ",
    "MP4 · legacy decoder",
    "AVI and WMV to MP4",
  ],
  ["animated.gif", "GIF89a", "PNG · all frames", "GIF frames"],
];

test("Media destinations only offer compatible editors and options", async (t) => {
  const { q, open } = app(t);
  for (const [name, header, label, title] of cases) {
    const f = new File([Buffer.from(header, "latin1")], name);
    const { names } = await suggest([f]);
    const options = destinations(names, ["video/mp4"], false);
    assert.ok(!options.some((x) => /WebP|WebM · re-encode/.test(x.label)));
    assert.equal(new Set(options.map((x) => x.label)).size, options.length);
    const target = options.find((x) => x.label === label);
    assert.equal(target?.title, title, name);
    open(title);
    assert.ok(
      q('#work input[type="file"]')
        .accept.toLowerCase()
        .includes("." + name.split(".").at(-1).toLowerCase()),
    );
    for (const [key, value] of Object.entries(target.values)) {
      const control = q(
        '#work select[name="' +
          key.toLowerCase().replace(/[^a-z0-9]+/g, "-") +
          '"]',
      );
      assert.ok(control, key);
      if (title !== "Convert video")
        assert.ok(
          Array.from(control.options).some((o) => o.value === value),
          value,
        );
    }
    q("#close").click();
  }
});
test("Arbitrary files, mislabeled pictures and empty media do not offer conversions", async () => {
  for (const name of [
    "file.txt",
    "image.png",
    "video.avi",
    "song.mp3",
    "empty",
  ]) {
    const { names } = await suggest([
      new File([name === "empty" ? "" : "unrecognized"], name),
    ]);
    assert.deepEqual(destinations(names), []);
  }
});

test("short media converters do not offer a dead Cancel button between jobs", async (t) => {
  const { open, q, all, action } = app(t);
  for (const name of [
    "GIF maker",
    "Video to GIF",
    "GIF frames",
    "GIF compressor",
    "GIF to video",
    "Audio converter",
    "Extract video audio",
    "Pitch shifter",
    "Audio tempo",
  ]) {
    open(name);
    const cancel = all("#work button").find(
      (el) => el.textContent === "Cancel",
    );
    assert.ok(cancel.hidden, name);
    await action(q("#work button").textContent);
    assert.ok(cancel.hidden, name);
    q("#close").click();
  }
});
