import assert from "node:assert/strict";
import test from "node:test";
import { app } from "./helpers.js";

test("Hex viewer advances from any byte offset and disables buttons at file boundaries", async (t) => {
  const { open, files, input, q, all } = app(t);
  open("Hex viewer");
  const [prev, next] = all("#work button");
  const offset = q("#work input[type=number]");
  const data = new File([new Uint8Array(1100)], "lecture.bin");
  await files(data).oninput();
  await input("input[type=number]", 537);
  await next.onclick();
  assert.equal(offset.value, "1049");
  assert.match(q(".mk-hex").textContent, /^00000419/);
  assert.equal(next.disabled, true);
  await prev.onclick();
  assert.equal(offset.value, "537");
  assert.equal(next.disabled, false);
  await input("input[type=number]", 1079);
  assert.equal(next.disabled, true);
  assert.equal(prev.disabled, false);
  await input("input[type=number]", 0);
  assert.equal(prev.disabled, true);
  await files(new File([], "empty.bin")).oninput();
  assert.equal(next.disabled, true);
  assert.equal(prev.disabled, true);
  assert.equal(q(".mk-hex").textContent, "Empty file");
  await files(data).oninput();
  await input("input[type=number]", 1500);
  assert.ok(q("#status.error"));
  assert.equal(prev.disabled, true);
  assert.equal(next.disabled, true);
});

test("Backdrop studio never offers an earlier stylesheet for invalid settings", async (t) => {
  const { open, q, w, action, result, downloads } = app(t);
  open("Backdrop studio");
  const change = (name, value) => {
    const input = q("#work [name=" + name + "]");
    input.value = value;
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
  };
  const drawn = () => new Promise((resolve) => w.setTimeout(resolve, 45));
  change("style", "Linear");
  await drawn();
  assert.match(result(), /linear-gradient/);
  change("width-px-", 0);
  await drawn();
  assert.ok(q("#status.error"));
  assert.equal(result(), "");
  await action("Download");
  assert.equal(downloads.length, 0);
  change("degrees", 90);
  change("width-px-", 512);
  await drawn();
  await action("Download");
  assert.match(await downloads[0].blob.text(), /90deg/);
});

test("Photo editing actions only become available once there is something to change", (t) => {
  const { open, all, q } = app(t);
  for (const [tool, labels] of [
    ["Social crop", ["Center", "Reset crop"]],
    ["Print photo", ["Recenter", "Check size", "Download JPEG"]],
    ["Redact photo", ["Add mask", "Undo last mask"]],
    ["Signature studio", ["Undo", "Clear drawing"]],
  ]) {
    open(tool);
    for (const label of labels)
      assert.equal(
        all("#work button").find((el) => el.textContent === label)?.disabled,
        true,
        tool + " " + label,
      );
    q("#close").click();
  }
});
