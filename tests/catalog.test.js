import catalog from "./catalog.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import { app } from "./helpers.js";
import { unzipSync, strFromU8 } from "fflate";

test("Every catalog card opens a working form and discards it on close", async (t) => {
  const { q, open, titles } = app(t);
  const tools = titles();
  assert.deepEqual(tools, catalog);
  assert.equal(new Set(tools).size, tools.length);
  for (const title of tools) {
    open(title);
    await Promise.resolve();
    assert.ok(q("#work input, #work textarea"), title);
    assert.equal(
      q("#status.error"),
      null,
      title + " " + q("#status").textContent,
    );
    q("#close").click();
    assert.equal(q("#work").childElementCount, 0, title);
  }
});

test("Bad preference types cannot block search, keyboard launch or recents", (t) => {
  const { q, w, titles } = app(t, { pins: {}, recent: 12 });
  const key = (key) =>
    w.document.dispatchEvent(
      new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }),
    );
  key("/");
  assert.equal(w.document.activeElement, q("#search"));
  q("#search").value = "formatter JSON";
  q("#search").dispatchEvent(new w.Event("input"));
  assert.deepEqual(titles(), ["JSON formatter"]);
  assert.equal(
    key("Enter"),
    false,
    "Enter must not activate the newly focused Close button",
  );
  assert.equal(q("#title").textContent, "JSON formatter");
  q("#close").click();
  q("#home").click();
  q('[data-tab="2"]').click();
  assert.deepEqual(titles(), ["JSON formatter"]);
});

test("Text actions update the result on mode changes and clear invalid output", async (t) => {
  const { q, open, input } = app(t);
  for (const [name, mode, value, result] of [
    ["Case converter", "slug-case", "  MÜNCH? Kit!  ", "münch-kit"],
    ["Clean lines", "Trim and remove blanks", "  one\n   \n two ", "one\ntwo"],
    ["Base64", "Decode", "8J+MjQ==", "🌍"],
    ["URL codec", "Decode", "one%20%2B%20two", "one + two"],
    ["JSON formatter", "Minify", '{ "key": 1 }', '{"key":1}'],
  ]) {
    open(name);
    await input("textarea", value);
    await input("select", mode);
    assert.equal(q("textarea[readonly]").value, result, name);
    assert.equal(q("#status.error"), null);
    await input("textarea", "");
    assert.equal(q("textarea[readonly]").value, "");
    q("#close").click();
  }
  open("Gradient builder");
  await input("input[type=number]", "45");
  assert.match(q("textarea[readonly]").value, /45deg/);
  await input("input[type=number]", "");
  assert.ok(q("#status.error"));
  assert.equal(q("textarea[readonly]").value, "");
});

test("Date, percentage and size calculations handle boundaries", async (t) => {
  const { q, open, input, all } = app(t);
  open("Date difference");
  const [a, b] = all("#work input[type=date]");
  a.value = "2024-02-28";
  b.value = "2024-03-01";
  await b.oninput();
  assert.match(q(".result").textContent, /^2 days/);
  q("#close").click();
  open("Percentage");
  await input("select", "A as a percent of B");
  await input("input[type=number]", "40");
  const divisor = all("#work input[type=number]")[1];
  divisor.value = "80";
  await divisor.oninput();
  assert.equal(q(".result").textContent, "50%");
  divisor.value = "0";
  await divisor.oninput();
  assert.match(q(".result").textContent, /zero/i);
  q("#close").click();
  open("Data size");
  await input("select", "KiB");
  await input("input[type=number]", "2");
  assert.match(q("textarea[readonly]").value, /^2048 B$/m);
});

test("Inspector hashes the selected bytes and ZIP preserves names and content", async (t) => {
  const { q, open, files, downloads } = app(t);
  const a = new File(["abc"], "a.txt");
  const b = new File(["🪐"], "b.txt");
  open("File inspector");
  await files(a).oninput();
  assert.match(
    q("textarea[readonly]").value,
    /ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad/,
  );
  q("#close").click();
  open("Zip files");
  files(a, a);
  await q("#work .primary").onclick();
  assert.ok(q("#status.error"));
  assert.equal(downloads.length, 0);
  files(a, b);
  await q("#work .primary").onclick();
  assert.equal(downloads.length, 1, q("#status").textContent);
  const zip = unzipSync(new Uint8Array(await downloads[0].blob.arrayBuffer()));
  assert.deepEqual(Object.keys(zip).sort(), ["a.txt", "b.txt"]);
  assert.equal(strFromU8(zip["a.txt"]), "abc");
  assert.equal(strFromU8(zip["b.txt"]), "🪐");
});

test("CSV exports use the active conversion and preserve quoted fields", async (t) => {
  const { q, all, open, input, downloads } = app(t);
  open("CSV studio");
  const save = () =>
    all("#work button")
      .find((b) => b.textContent.includes("Download"))
      .onclick();
  await input("textarea", 'name,score\n"Kit, Munch",4');
  await save();
  const rows = [{ name: "Kit, Munch", score: "4" }];
  assert.equal(downloads[0].name, "table.json");
  assert.deepEqual(JSON.parse(await downloads[0].blob.text()), rows);
  await input("select", "JSON to CSV");
  await input("textarea", JSON.stringify(rows));
  await save();
  assert.equal(downloads[1].name, "table.csv");
  assert.match(await downloads[1].blob.text(), /"Kit, Munch",4/);
  assert.equal(q("#status.error"), null);
});

test("Reordering PDF files changes the actual merged page order", async (t) => {
  const { w, q, open, files, downloads } = app(t);
  const { PDFDocument } = await import("pdf-lib");
  async function pdf(width) {
    const doc = await PDFDocument.create();
    doc.addPage([width, 500]);
    const bytes = await doc.save();
    // Give the app an ArrayBuffer in its own realm, as a browser File would.
    return {
      name: width + ".pdf",
      size: bytes.length,
      type: "application/pdf",
      arrayBuffer: async () => new w.Uint8Array(bytes).buffer,
    };
  }
  open("Merge PDFs");
  await files(await pdf(111), await pdf(222)).onchange();
  const up = q(".file-order li:nth-child(2) button");
  assert.ok(up, "The second document should have a move-up control");
  up.click();
  await q("#work .primary").onclick();
  assert.equal(downloads.length, 1, q("#status").textContent);
  const merged = await PDFDocument.load(await downloads[0].blob.arrayBuffer());
  assert.deepEqual(
    merged.getPages().map((p) => p.getWidth()),
    [222, 111],
  );
});

test("Rotation bounds the preview while retaining full export dimensions", async (t) => {
  const { w, q, open, files, downloads } = app(t);
  let closed = false;
  w.createImageBitmap = async () => ({
    width: 4000,
    height: 3000,
    close() {
      closed = true;
    },
  });
  // Record requested canvas sizes. Native image codecs are outside this test.
  w.HTMLCanvasElement.prototype.getContext = () => ({
    translate() {},
    scale() {},
    fillRect() {},
    rotate() {},
    drawImage() {},
    clearRect() {},
    save() {},
    restore() {},
  });
  let exported;
  w.HTMLCanvasElement.prototype.toBlob = function (callback, type) {
    exported = [this.width, this.height];
    callback(new Blob(["fixture"], { type }));
  };
  open("Rotate photo");
  await files(
    new File(["image"], "photo.png", { type: "image/png" }),
  ).onchange();
  const preview = q("#work canvas");
  assert.ok(
    preview.height > 0 && preview.height <= 1280,
    q("#status").textContent,
  );
  assert.equal(preview.width / preview.height, 3 / 4);
  await q("#work .primary").onclick();
  assert.equal(downloads.length, 1, q("#status").textContent);
  assert.deepEqual(exported, [3000, 4000]);
  q("#close").click();
  assert.ok(closed, "Release the decoded image when the tool closes");
  assert.equal(preview.width, 0);
});

test("Slow CSV file reads cannot overwrite newer selections or typed edits", async (t) => {
  const { w, q, open, files, input } = app(t);
  open("CSV studio");
  const result = () => q("textarea[readonly]").value;
  const pending = () => {
    const { promise, resolve, reject } = Promise.withResolvers();
    const done = files({
      name: "pending.csv",
      size: 5,
      text: () => promise,
    }).onchange();
    return { done, resolve, reject };
  };
  await input("textarea", "name\nold");
  assert.ok(result());
  const first = pending();
  assert.equal(result(), "");
  await files(new File(["name\nnew"], "current.csv")).onchange();
  first.reject(Error("Old request failed"));
  await first.done;
  assert.equal(q("#status.error"), null);
  assert.deepEqual(JSON.parse(result()), [{ name: "new" }]);
  const second = pending();
  const editor = q("textarea:not([readonly])");
  editor.value = "name\ntyped";
  editor.dispatchEvent(new w.Event("input", { bubbles: true }));
  second.resolve("name\nstale");
  await second.done;
  assert.deepEqual(JSON.parse(result()), [{ name: "typed" }]);
});
