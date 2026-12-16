import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { PDFDocument, PDFName, degrees } from "pdf-lib";
import {
  readable,
  parseResume,
  renderResume,
  pdfPlacement,
  imprint,
  registerDocuments,
} from "../src/documents/index.js";

test("reader rebuilds plain HTML and Markdown as fresh, attribute-free content", () => {
  const dom = new JSDOM("<body></body>");
  const d = dom.window.document;
  const input =
    '<script>bad()</script><style>p{color:red}</style><img src="https://invalid.example/a"><a href="javascript:evil()">label</a><iframe srcdoc="evil"></iframe><svg><text>hidden</text></svg><strong id="collision" style="background:red" onclick="bad()">ok</strong>';
  d.body.append(readable(d, input, false));
  assert.equal(d.body.innerHTML, "label<strong>ok</strong>");
  d.body.replaceChildren(
    readable(
      d,
      "# Heading\n\n- [Title](https://example.com)\n- ![remote](http://example.org/img)\n\n" +
        input,
      true,
    ),
  );
  assert.equal(d.querySelector("h1").textContent, "Heading");
  assert.equal(d.querySelector("li").textContent, "Title");
  assert.equal(
    d.querySelector("style,img,a,svg,iframe,script,[id],[style],[onclick]"),
    null,
  );
  assert.throws(() => readable(d, "x".repeat(80001), false));
  assert.throws(() => readable(d, "<div>".repeat(100), false));
  dom.window.close();
});

test("résumé drafts validate fields and render entered markup literally", () => {
  const dom = new JSDOM("<body></body>");
  const root = dom.window.document.body;
  const draft = {
    version: 1,
    name: "<img src=x>",
    role: "Writer",
    contact: "writer@example.org",
    location: "",
    link: "",
    summary: "",
    skills: "Editing",
    font: "Modern",
    accent: "Indigo",
    entries: [
      {
        kind: "Experience",
        dates: "2024",
        title: "Editor",
        place: "Local press",
        points: "- Wrote stories\n• Revised copy",
      },
    ],
  };
  renderResume(root, parseResume(JSON.stringify(draft)));
  assert.equal(root.querySelector("img"), null);
  assert.equal(root.querySelector("h1").textContent, draft.name);
  assert.deepEqual(
    [...root.querySelectorAll("li")].map((e) => e.textContent),
    ["Wrote stories", "Revised copy"],
  );
  assert.throws(() => parseResume("null"));
  assert.throws(() =>
    parseResume(
      JSON.stringify({ ...draft, entries: Array(25).fill(draft.entries[0]) }),
    ),
  );
  dom.window.close();
});

test("canvas coordinates become PDF image geometry on rotated and offset pages", async () => {
  const rect = { left: 30, top: 50, width: 80, height: 20 };
  const mappings = [
    [(x, y) => [10 + x / 2, 420 - y / 2], 25, 385],
    [(x, y) => [10 + y / 2, 20 + x / 2], 45, 35],
    [(x, y) => [310 - x / 2, 20 + y / 2], 295, 55],
    [(x, y) => [310 - y / 2, 420 - x / 2], 275, 405],
  ];
  for (const [i, [convertToPdfPoint, x, y]] of mappings.entries()) {
    const rotation = i * 90;
    const pos = pdfPlacement({ rotation, convertToPdfPoint }, rect);
    assert.deepEqual(pos, {
      x,
      y,
      width: 40,
      height: 10,
      rotate: degrees(rotation),
    });
    const doc = await PDFDocument.create();
    doc.addPage([320, 440]).setRotation(degrees(rotation));
    const original = new Blob([await doc.save()]);
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVQIHWMYAAAAAgAB4iG8MwAAAABJRU5ErkJggg==",
      "base64",
    );
    const bytes = await imprint(original, 1, pos, png);
    const result = await PDFDocument.load(bytes);
    const page = result.getPage(0);
    assert.equal(page.getRotation().angle, rotation);
    assert.equal(
      page.node.Resources().lookup(PDFName.of("XObject")).keys().length,
      1,
    );
  }
});
test("each document tool registers in PDF", () => {
  const cards = [];
  registerDocuments({ tool: (...args) => cards.push(args) });
  assert.equal(cards.length, 4);
  assert.ok(cards.every(([, category]) => category === "PDF"));
});
