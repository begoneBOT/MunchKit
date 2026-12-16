import catalog from "./catalog.json" with { type: "json" };
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
const html = readFileSync("docs/index.html", "utf8");
test("README desktop downloads use release attachments", () => {
  const intro = readFileSync("README.md", "utf8").split("## Use offline")[0];
  const attachments = [
    ...intro.matchAll(/\/releases\/download\/[^/\s]+\/([^/)\s]+)\)/g),
  ].map((match) => match[1]);
  for (const filename of ["MunchKit.html", "MunchKit-191-offline.zip"]) {
    assert.ok(
      attachments.includes(filename),
      "Use a downloadable release asset for " + filename,
    );
  }
  assert.doesNotMatch(intro, /\/raw\/.*\/docs\/index\.html/);
});

test("Shared links describe the current catalog and point to the local preview", () => {
  const { document } = new JSDOM(html.split("</head>")[0]).window;
  const meta = (name) =>
    document.querySelector('meta[property="' + name + '"]').content;
  const site = meta("og:url");
  assert.ok(
    [
      "https://begonebot.github.io/MunchKit/",
      "https://munchai.com/kit/",
    ].includes(site),
  );
  assert.equal(meta("og:type"), "website");
  assert.equal(meta("og:title"), document.title);
  assert.ok(document.title.includes(catalog.length + " free tools"));
  assert.equal(
    meta("og:description"),
    document.querySelector('meta[name="description"]').content,
  );
  assert.equal(meta("og:image"), site + "munchkit.png");
  assert.equal(meta("og:image:type"), "image/png");
  assert.ok(meta("og:image:alt").includes("toolbox"));
  const preview = readFileSync("docs/munchkit.png");
  assert.equal(preview.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(preview.readUInt32BE(16), Number(meta("og:image:width")));
  assert.equal(preview.readUInt32BE(20), Number(meta("og:image:height")));
  assert.equal(document.querySelector("img, image, link[rel=preload]"), null);
});

function offline(source, url = "file:///MunchKit.html") {
  const dom = new JSDOM(source, {
    url,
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
    assert.equal(d.querySelectorAll(".card").length, catalog.length);
    assert.equal(
      q("#credits").content.querySelector("pre").textContent,
      readFileSync("docs/credits.txt", "utf8"),
      "The offline copy must retain the full dependency notices",
    );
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
    assert.equal(
      fresh.document.querySelectorAll(".card").length,
      catalog.length,
    );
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

test("Search, starring and clearing preferences preserve controls, focus and undo", async (t) => {
  const w = offline(html),
    d = w.document,
    q = (s) => d.querySelector(s);
  t.after(() => w.close());
  const pin = q(".pin"),
    star = pin.querySelector("svg"),
    first = q(".open");
  pin.focus();
  pin.click();
  assert.equal(d.activeElement, pin);
  assert.equal(pin.getAttribute("aria-pressed"), "true");
  const search = q("#search");
  search.value = "pdf";
  search.oninput();
  assert.ok(!pin.isConnected);
  q("#reset").click();
  assert.equal(d.activeElement, search);
  assert.equal(q(".pin svg"), star);
  assert.equal(q(".open"), first);
  first.click();
  q("#close").click();
  q("#about").click();
  await q("#work .secondary").onclick();
  assert.equal(pin.getAttribute("aria-pressed"), "false");
  await q("#work .secondary").onclick();
  assert.equal(pin.getAttribute("aria-pressed"), "true");
  q("#close").click();
  q('[data-tab="2"]').click();
  assert.equal(q(".open"), first);
  q('[data-tab="1"]').click();
  pin.focus();
  pin.click();
  assert.equal(q(".open"), null);
  assert.equal(d.activeElement, q('[data-tab="1"]'));
});

test("Web links open the requested tool, keep input private and close on Back", async (t) => {
  const w = offline(html, "https://example.org/MunchKit/#json-formatter"),
    q = (s) => w.document.querySelector(s);
  t.after(() => w.close());
  assert.equal(q("#title").textContent, "JSON formatter");
  q("#close").click();
  assert.equal(w.location.hash, "");
  const open = () =>
    Array.from(w.document.querySelectorAll(".open"))
      .find((b) => b.textContent.includes("Word counter"))
      .click();
  open();
  assert.equal(w.location.hash, "#word-counter");
  q("textarea").value = "PRIVATE_TEST";
  await q("textarea").oninput();
  assert.ok(!JSON.stringify(w.localStorage).includes("PRIVATE_TEST"));
  assert.ok(!w.location.href.includes("PRIVATE_TEST"));
  const count = w.history.length;
  q("#close").click();
  open();
  assert.equal(w.history.length, count);
  const changed = new Promise((resolve) =>
    w.addEventListener("hashchange", resolve, { once: true }),
  );
  w.history.back();
  await changed;
  assert.equal(q("dialog").open, false);
  assert.equal(q("#work textarea"), null);
});

test("File drops reject unsupported inputs and dispatch a single change for a valid selection", (t) => {
  const w = offline(html),
    q = (s) => w.document.querySelector(s);
  t.after(() => w.close());
  q(".open").click();
  const picker = q("input[type=file]");
  let changes = 0;
  Object.defineProperty(picker, "files", { value: [], writable: true });
  picker.onchange = () => changes++;
  const drop = (files) => {
    const ev = new w.Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(ev, "dataTransfer", { value: { files } });
    q("#work").dispatchEvent(ev);
    assert.equal(ev.defaultPrevented, true);
  };
  drop([new w.File(["1"], "a.txt", { type: "text/plain" })]);
  assert.equal(changes, 0);
  assert.match(q("#status").textContent, /supported/);
  const ok = new w.File(["1"], "b.png", { type: "image/png" });
  drop([ok, ok]);
  assert.equal(changes, 0);
  drop([ok]);
  assert.equal(changes, 1);
  assert.equal(picker.files[0].name, "b.png");
});

test("Black is the default; light mode persists and works without storage", (t) => {
  const w = offline(html, "https://example.org/MunchKit/"),
    root = w.document.documentElement;
  t.after(() => w.close());
  const toggle = w.document.querySelector("#theme");
  assert.ok(root.classList.contains("dark"));
  toggle.click();
  assert.equal(root.classList.contains("dark"), false);
  assert.equal(w.localStorage.getItem("munchkit-dark"), "false");
  assert.equal(toggle.getAttribute("aria-pressed"), "false");
  const local = offline(html);
  t.after(() => local.close());
  local.document.querySelector("#theme").click();
  assert.ok(!local.document.documentElement.classList.contains("dark"));
});
