import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { unzipSync } from "fflate";
import { needsWebPZip, saveTarget } from "../src/downloads.js";

function fixture(t, archive = true) {
  const dom = new JSDOM("<a hidden></a>");
  const link = dom.window.document.querySelector("a");
  const files = [];
  link.click = () => files.push({ name: link.download, url: link.href });
  const target = saveTarget(link, archive);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.after(() => {
    target.clear();
    t.mock.timers.tick(30001);
    dom.window.close();
  });
  return { link, files, ...target };
}

test("The archive fallback is limited to Firefox for macOS", () => {
  assert.ok(
    needsWebPZip(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15) Gecko/20100101 Firefox/162.0",
    ),
  );
  for (const agent of [
    "Firefox/162.0",
    "Mozilla/5.0 (Macintosh) Safari/605.1.15",
    "Mozilla/5.0 (Macintosh) Chrome/143.0",
    "Mozilla/5.0 (X11; Linux) Firefox/162.0",
  ])
    assert.equal(needsWebPZip(agent), false);
});

test("WebP archives preserve the exact bytes and turn path-like names into one leaf", async (t) => {
  const { link, files, save } = fixture(t);
  const bytes = Uint8Array.from({ length: 524299 }, (_, i) => i % 251);
  await save("foo:bar/photo.webp", new Blob([bytes], { type: "image/webp" }));
  assert.equal(link.download, "foo_bar_photo.webp.zip");
  assert.equal(link.hidden, false);
  const zip = await fetch(files[0].url);
  assert.equal(zip.headers.get("content-type"), "application/zip");
  const entries = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.deepEqual(Object.keys(entries), ["foo_bar_photo.webp"]);
  assert.deepEqual(entries["foo_bar_photo.webp"], bytes);
  link.click();
  assert.deepEqual(files[0], files[1]);
});

test("Closing a tool or preparing a new file supersedes a delayed WebP download", async (t) => {
  const { link, files, save, clear } = fixture(t);
  const photo = new Blob([new Uint8Array(600000)], { type: "image/webp" });
  const closed = save("photo.webp", photo);
  clear();
  assert.equal(await closed, false);
  assert.equal(files.length, 0);
  assert.equal(link.hidden, true);
  const previous = save("photo.webp", photo);
  save("chart.png", new Blob(["chart"], { type: "image/png" }));
  assert.equal(await previous, false);
  assert.equal(files.length, 1);
  assert.equal(files[0].name, "chart.png");
  clear();
  assert.equal(link.hasAttribute("download"), false);
  assert.equal(link.hasAttribute("href"), false);
  assert.equal(link.textContent, "");
});

test("A rapid burst keeps the same file available and advises without triggering more downloads", async (t) => {
  const { link, files, save, clear } = fixture(t, false);
  let now = 0;
  t.mock.method(performance, "now", () => now);
  save("result.txt", new Blob(["verified"]));
  const click = () =>
    link.dispatchEvent(new link.ownerDocument.defaultView.MouseEvent("click"));
  for (let i = 0; i < 9; i++) click();
  assert.match(link.textContent, /Retry/);
  assert.ok(link.hasAttribute("data-rapid"));
  assert.equal(link.href, files[0].url);
  assert.equal(files.length, 1);
  now = 1200;
  click();
  assert.equal(link.querySelector("small").textContent, "result.txt");
  assert.equal(link.hasAttribute("data-rapid"), false);
  clear();
  assert.equal(link.textContent, "");
});
