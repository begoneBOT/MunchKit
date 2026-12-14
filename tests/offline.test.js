import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
const html = readFileSync("docs/index.html", "utf8");
function offline(source) {
  const dom = new JSDOM(source, {
    url: "file:///MunchKit.html",
    runScripts: "dangerously",
    beforeParse(w) {
      Object.assign(w, { TextEncoder, TextDecoder, Blob });
      w.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      w.HTMLDialogElement.prototype.close = function () {
        this.open = false;
        this.dispatchEvent(new w.Event("close"));
      };
      w.HTMLAnchorElement.prototype.click = () => {};
      w.URL.createObjectURL = (blob) => {
        w.saved = blob;
        return "blob:test";
      };
    },
  });
  return dom.window;
}
test("Bundled file works without a server or localStorage and exports a clean copy", async () => {
  const w = offline(html),
    d = w.document,
    q = (s) => d.querySelector(s);
  try {
    assert.equal(d.querySelectorAll(".card").length, 31);
    assert.equal(q("script[src],link[rel=stylesheet],iframe"), null);
    assert.match(q("meta[http-equiv]").content, /connect-src 'none'/);
    q("#search").value = "JSON formatter";
    q("#search").oninput();
    assert.equal(d.querySelectorAll(".card").length, 1);
    q(".open").click();
    q("#work textarea").value = '{"private":"SAMPLE_INPUT"}';
    await q("#work textarea").oninput();
    assert.equal(
      q("textarea[readonly]").value,
      '{\n  "private": "SAMPLE_INPUT"\n}',
    );
    q("#close").click();
    q("#home").click();
    q(".pin").click();
    q('[data-tab="1"]').click();
    assert.equal(d.querySelectorAll(".card").length, 1);
    q("#about").click();
    q("#work button").click();
    const copy = await w.saved.text();
    assert.ok(!copy.includes("SAMPLE_INPUT"));
    const fresh = offline(copy);
    assert.equal(fresh.document.querySelectorAll(".card").length, 31);
    assert.equal(fresh.document.querySelector("dialog").open, false);
    fresh.close();
  } finally {
    w.close();
  }
});
test("Markdown preview strips active content and external images", async () => {
  const w = offline(html),
    d = w.document;
  try {
    Array.from(d.querySelectorAll(".open"))
      .find((b) => b.textContent.includes("Markdown preview"))
      .click();
    const input = d.querySelector("textarea");
    input.value =
      "# Hello\n\n![sample](https://example.org/image.png)\n\n<script>bad()</script>";
    await input.oninput();
    assert.equal(d.querySelector("#preview h1").textContent, "Hello");
    assert.equal(d.querySelector("#preview img,#preview script"), null);
  } finally {
    w.close();
  }
});
