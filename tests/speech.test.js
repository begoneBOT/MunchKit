import test from "node:test";
import assert from "node:assert/strict";
import {
  speaker,
  localVoices,
  parseCaptions,
  encodeCaptions,
  validate,
  shift,
  time,
  parseTime,
} from "../src/speech/index.js";

function session() {
  const english = { name: "English", lang: "en-US", localService: true };
  const voices = [
    english,
    { name: "Web", localService: false },
    { name: "Unknown" },
    { localService: 1 },
  ];
  let canceled = 0;
  const calls = [],
    events = [];
  const synth = {
    getVoices: () => voices,
    speak: (u) => calls.push(u),
    cancel: () => canceled++,
  };
  const api = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
  };
  const player = speaker(api, (...args) => events.push(args));
  return {
    player,
    calls,
    events,
    synth,
    voices,
    english,
    canceled: () => canceled,
  };
}
test("only explicitly local voices and explicit starts can speak", () => {
  const { player, calls, synth, voices, english, events } = session();
  assert.deepEqual(localVoices(synth), [english]);
  for (const voice of voices.slice(1))
    assert.throws(() => player.start("Ignored", voice, 1));
  assert.equal(calls.length, 0);
  player.start("First second third", english, 1);
  assert.equal(calls[0].voice, english);
  calls[0].onboundary({ name: "word", charIndex: 6 });
  player.pause();
  calls[0].onend();
  assert.equal(calls.length, 1);
  player.resume(1.5);
  assert.equal(calls[1].text, "second third");
  assert.equal(calls[1].rate, 1.5);
  calls[1].onend();
  assert.deepEqual(events.at(-1), ["done"]);
});
test("voice loss, closing and late callbacks never fall back to a different service", () => {
  const { player, calls, english, events, voices, canceled } = session();
  player.start("😀".repeat(400), english, 1);
  assert.equal(calls[0].text, "😀".repeat(180));
  voices.shift();
  calls[0].onend();
  assert.equal(calls.length, 1);
  assert.equal(events.at(-1)[0], "error");
  voices.push(english);
  player.start("Other passage", english, 1);
  player.stop();
  calls[1].onend();
  assert.equal(canceled(), 1);
  assert.equal(events.at(-1)[0], "idle");
});
const source =
  "\uFEFFWEBVTT\r\n\r\nNOTE hidden\r\n\r\nintro\r\n00:01.000 --> 00:03.900 align:start\r\nOpening\r\nsecond line\r\n\r\n00:03.000 --> 01:00:00.002\r\nEnd";
test("SRT and WebVTT round trips preserve milliseconds, multiline text and optional VTT data", () => {
  const data = parseCaptions(source);
  assert.equal(validate(data).overlap, 1);
  const shifted = shift(data, -1000);
  assert.equal(shifted[1].end, "00:59:59.002");
  assert.match(
    encodeCaptions(shifted, false),
    /intro\n00:00:00.000 --> 00:00:02.900 align:start/,
  );
  const srt = encodeCaptions(shifted, true);
  assert.match(
    srt,
    /^1\n00:00:00,000 --> 00:00:02,900\nOpening\nsecond line\n\n2\n/,
  );
  assert.equal(encodeCaptions(parseCaptions(srt), true), srt);
  assert.equal(time(parseTime("99:59:59.999")), "99:59:59.999");
});
test("invalid cues and shifts are rejected without mutating the input", () => {
  const rows = parseCaptions(source);
  assert.throws(() => shift(rows, -1001));
  assert.equal(rows[0].start, "00:01.000");
  for (const item of [
    "00:60.000 --> 01:02.000\nbad",
    "00:02.000 --> 00:02.000\nbad",
    "00:01.000 --> 00:03.000",
    "bad\nline",
    "WEBVTT\n00:01.000 --> 00:03.000\nmissing gap",
  ])
    assert.throws(() => parseCaptions(item));
  assert.throws(() => validate([...rows].reverse()));
});
