import test from "node:test";
import assert from "node:assert/strict";
import QRCode from "qrcode";
import { app } from "./helpers.js";

test("A queued close event cannot clear a newly opened tool", async (t) => {
  const { w, q, open, input, result } = app(t);
  open("Image compressor");
  const dialog = q("dialog");
  dialog.open = false;
  open("JSON formatter");
  await input("textarea", '{"n":1}');
  dialog.dispatchEvent(new w.Event("close"));
  assert.equal(dialog.open, true);
  assert.equal(result(), '{\n  "n": 1\n}');
  q("#close").click();
  assert.equal(q("#work").childElementCount, 0);
});

test("Copy and Download use the displayed result and block invalid output", async (t) => {
  const { w, q, open, input, result, action, downloads } = app(t);
  const copied = [];
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: async (text) => copied.push(text) },
  });
  open("JSON formatter");
  await input("textarea", '{"city":"東京","id":9007199254740993}');
  const expected = '{\n  "city": "東京",\n  "id": 9007199254740993\n}';
  assert.equal(result(), expected);
  await action("Copy");
  assert.deepEqual(copied, [expected]);
  await action("Download");
  assert.equal(downloads[0].name, "data.json");
  assert.equal(await downloads[0].blob.text(), expected);
  await input("textarea", "{");
  assert.equal(result(), "");
  for (const name of ["Copy", "Download"]) {
    await action(name);
    assert.ok(q("#status.error"));
  }
  assert.equal(downloads.length, 1);
  assert.equal(copied.length, 1);
});

test("Unavailable clipboard selects the result and explains manual copying", async (t) => {
  const { w, q, open, input, action, result } = app(t);
  open("Word counter");
  await input("textarea", "Hello 🌍\nHappy Friday");
  assert.match(result(), /^4 words\n20 characters\n/);
  w.document.execCommand = (command) => command === "copy";
  await action("Copy");
  assert.equal(q("#status.error"), null);
  const output = q("textarea[readonly]");
  for (const fallback of [
    undefined,
    () => false,
    () => {
      throw Error("Unavailable");
    },
  ]) {
    output.setSelectionRange(0, 0);
    w.document.execCommand = fallback;
    await action("Copy");
    assert.equal(output.selectionStart, 0);
    assert.equal(output.selectionEnd, result().length);
    assert.match(q("#status.error").textContent, /manually/i);
  }
});

test("URL components round-trip separators and Unicode, malformed escapes clear the result", async (t) => {
  const { q, open, input, result } = app(t);
  open("URL codec");
  const raw = "x/y?c=é &a+b#1";
  const encoded = "x%2Fy%3Fc%3D%C3%A9%20%26a%2Bb%231";
  await input("textarea", raw);
  assert.equal(result(), encoded);
  await input("select", "Decode");
  await input("textarea", encoded);
  assert.equal(result(), raw);
  await input("textarea", "%E2");
  assert.ok(q("#status.error"));
  assert.equal(result(), "");
  await input("textarea", "%2F");
  assert.equal(result(), "/");
  assert.equal(q("#status.error"), null);
});

test("Find and replace treats patterns and dollar signs literally, Markdown saves source", async (t) => {
  const { q, open, input, result, action, downloads } = app(t);
  open("Find & replace");
  await input("textarea", "a.b.c");
  await input('[name="find"]', ".");
  await input('[name="replace-with"]', "$&");
  assert.equal(result(), "a$&b$&c");
  q("#close").click();
  open("Markdown preview");
  const source = "# Draft ✨\n\n**Notes** and `code`";
  await input("textarea", source);
  assert.equal(q("#preview strong").textContent, "Notes");
  await action("Save .md");
  assert.equal(downloads[0].name, "notes.md");
  assert.equal(await downloads[0].blob.text(), source);
});

test("Color fields synchronize and gradient export matches the selected stops", async (t) => {
  const { q, open, input, result, action, downloads } = app(t);
  open("Color picker");
  await input("input[type=color]", "#00ffff");
  assert.equal(q("#work input[type=text]").value, "#00ffff");
  assert.equal(result(), "#00FFFF\nrgb(0, 255, 255)\nhsl(180, 100%, 50%)");
  await input("input[type=text]", "#123ABC");
  assert.equal(q("#work input[type=color]").value, "#123abc");
  await input("input[type=text]", "#GGGGGG");
  assert.equal(result(), "");
  assert.ok(q("#status.error"));
  q("#close").click();
  open("Gradient builder");
  await input('[name="start"]', "#123456");
  await input('[name="end"]', "#abcdef");
  await input('[name="angle"]', "-90");
  assert.equal(
    result(),
    "background: linear-gradient(-90deg, #123456, #abcdef);",
  );
  await action("Download");
  assert.equal(downloads[0].name, "gradient.css");
  assert.equal(await downloads[0].blob.text(), result());
});

test("Password and UUID generators enforce limits and regenerate requested formats", async (t) => {
  const { q, open, input, result, action } = app(t);
  open("Password generator");
  const generated = () => q(".pw-preview output").textContent;
  q(".pw-settings .line label:last-child input").click();
  await input("input[type=number]", "32");
  const first = generated();
  await q('[aria-label="Generate another"]').onclick();
  assert.match(generated(), /^[a-z0-9]{32}$/i);
  assert.notEqual(generated(), first);
  await input("input[type=number]", "7");
  assert.equal(generated(), "");
  assert.ok(q("#status.error"));
  await action("Passphrase");
  assert.equal(generated().split("-").length, 10);
  assert.match(generated(), /[0-9]/);
  await input('[name="separator"]', ".");
  assert.equal(generated().split(".").length, 10);
  q("#close").click();
  open("UUID generator");
  await input("input[type=number]", "8");
  const previous = result();
  await action("Generate IDs");
  assert.notEqual(result(), previous);
  const ids = result().split("\n");
  assert.equal(ids.length, 8);
  assert.equal(new Set(ids).size, 8);
  for (const id of ids)
    assert.match(
      id,
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    );
  await input("input[type=number]", "501");
  assert.equal(result(), "");
  assert.ok(q("#status.error"));
});

test("Unix time switches units and rejects invalid calendar dates", async (t) => {
  const { q, open, input, result } = app(t);
  open("Unix time");
  await input("textarea", "1001");
  await input("select", "Seconds");
  assert.match(result(), /^1970-01-01T00:16:41\.000Z/);
  await input("select", "Milliseconds");
  assert.match(result(), /^1970-01-01T00:00:01\.001Z/);
  await input("textarea", "2025-02-29");
  assert.equal(result(), "");
  assert.ok(q("#status.error"));
  await input("textarea", "1970-01-01T01:00:00+01:00");
  assert.match(result(), /\n0 seconds\n0 milliseconds$/);
});

test("QR preview encodes every module and only downloads the current input", async (t) => {
  const { q, open, input, action, downloads, pixels } = app(t);
  open("QR code maker");
  const text = "https://example.test/東京?a=1";
  await input("input", text);
  const canvas = q("#work canvas");
  assert.equal(canvas.hidden, false);
  assert.equal(canvas.style.width, "240px");
  assert.equal(canvas.style.maxWidth, "100%");
  assert.equal(canvas.style.height, "auto");
  assert.equal(canvas.width, 768);
  assert.equal(canvas.height, canvas.width);
  const { modules } = QRCode.create(text);
  const center = (i) =>
    Math.floor(((i + 4.5) * canvas.width) / (modules.size + 8));
  const rgba = pixels();
  for (let row = 0; row < modules.size; row++) {
    for (let col = 0; col < modules.size; col++) {
      const offset = (center(row) * canvas.width + center(col)) * 4;
      assert.equal(rgba[offset], modules.get(row, col) ? 0 : 255);
    }
  }
  // Verify export handoff, leaving native PNG encoding to browser tests.
  const png = new Blob(["test"], { type: "image/png" });
  let finish;
  canvas.toBlob = (callback) => {
    finish = callback;
  };
  const pending = action("Download PNG");
  await input("input", "replacement");
  finish(png);
  await pending;
  assert.equal(downloads.length, 0);
  canvas.toBlob = function (callback) {
    assert.equal(this.width, 768);
    assert.equal(this.height, 768);
    callback(png);
  };
  await action("Download PNG");
  assert.equal(downloads[0].name, "qr-code.png");
  assert.equal(downloads[0].blob, png);
  for (const invalid of ["", "1".repeat(7090)]) {
    await input("input", invalid);
    assert.equal(canvas.hidden, true);
    assert.equal(canvas.width, 0);
    if (invalid) assert.ok(q("#status.error"));
    await action("Download PNG");
    assert.ok(q("#status.error"));
    assert.equal(downloads.length, 1);
    await input("input", text);
    assert.equal(canvas.hidden, false);
    assert.equal(q("#status.error"), null);
  }
});

test("Slug generation keeps non-Latin text and separates titles", async (t) => {
  const { open, input, result } = app(t);
  open("Slug generator");
  await input("textarea", " Hello, World!\nCafé & 東京");
  assert.equal(result(), "hello-world\ncafé-東京");
});
test("Line numbers round-trip blank lines and indentation", async (t) => {
  const { open, input, result } = app(t);
  open("Line numbers");
  await input("textarea", "  A\n\nB");
  assert.equal(result(), "1.   A\n2. \n3. B");
  await input("textarea", result());
  await input("select", "Remove numbers");
  assert.equal(result(), "  A\n\nB");
});
