import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { attachReader } from "../src/study/audio.js";

const english = { lang: "en-US", localService: true };
function setup(t, text = "Visible question", voices = [english]) {
  const { window } = new JSDOM('<html lang="en"><button>Listen</button>');
  t.after(() => window.close());
  const button = window.document.querySelector("button");
  const spoken = [];
  const errors = [];
  window.SpeechSynthesisUtterance = class {
    constructor(text) {
      this.text = text;
    }
  };
  const synth = (window.speechSynthesis = new window.EventTarget());
  synth.getVoices = () => voices;
  synth.speak = (u) => spoken.push(u);
  synth.cancel = t.mock.fn();
  const changed = () => synth.dispatchEvent(new window.Event("voiceschanged"));
  const cleanup = attachReader(button, text, (error) => errors.push(error));
  return { button, spoken, errors, synth, changed, cleanup };
}

test("Reader waits for local voices and a click, then reads only the supplied text", (t) => {
  const voices = [{ lang: "en", localService: false }, { lang: "en" }];
  const { button, spoken, changed, cleanup } = setup(t, undefined, voices);
  assert.equal(button.hidden, true);
  voices.push({ lang: "fr", localService: true }, english);
  changed();
  assert.equal(button.hidden, false);
  assert.equal(spoken.length, 0);
  button.click();
  assert.equal(spoken[0].voice, english);
  assert.equal(spoken[0].text, "Visible question");
  assert.equal(button.textContent, "Stop");
  spoken[0].onend();
  assert.equal(button.textContent, "Listen");
  cleanup();
  voices.length = 0;
  changed();
  button.click();
  assert.equal(button.hidden, false);
  assert.equal(spoken.length, 1);
});

test("Stop and cleanup prevent late callbacks from queuing more speech", (t) => {
  const { button, spoken, synth, errors, cleanup } = setup(
    t,
    "word ".repeat(100),
  );
  button.click();
  button.click();
  button.click();
  spoken[0].onerror();
  spoken[0].onend();
  assert.equal(spoken.length, 2);
  spoken[1].onend();
  assert.equal(spoken.length, 3);
  cleanup();
  spoken[2].onend();
  assert.equal(spoken.length, 3);
  assert.equal(synth.cancel.mock.callCount(), 2);
  assert.deepEqual(errors, []);
});

test("Voice loss stops playback and speech errors allow retry", (t) => {
  const { button, spoken, synth, changed, errors } = setup(t);
  button.click();
  spoken[0].onerror();
  assert.equal(button.textContent, "Listen");
  assert.equal(errors.length, 1);
  button.click();
  synth.getVoices = () => [];
  changed();
  assert.equal(button.hidden, true);
  assert.equal(synth.cancel.mock.callCount(), 1);
});

test("Long cards preserve all text and recheck voice availability between chunks", (t) => {
  const text = "🌵".repeat(361);
  const { button, spoken, synth } = setup(t, text);
  button.click();
  for (const utterance of spoken) {
    assert.ok(Array.from(utterance.text).length <= 180);
    assert.equal(utterance.voice, english);
    utterance.onend();
  }
  assert.equal(spoken.map((u) => u.text).join(""), text);
  button.click();
  synth.getVoices = () => [{ lang: "en", localService: false }];
  const count = spoken.length;
  spoken.at(-1).onend();
  assert.equal(spoken.length, count);
  assert.equal(button.hidden, true);
});
