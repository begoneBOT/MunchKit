import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { unzipSync, strFromU8 } from "fflate";
import { PDFDocument, PDFName, degrees } from "pdf-lib";
import { app } from "./helpers.js";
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

test("spreadsheet imports recognize TSV and respect an explicit delimiter", async (t) => {
  const { q, open, action, files, downloads } = app(t);
  open("CSV to Excel");
  const separator = q("[name=delimiter]");
  const load = async (name) =>
    files(new File(["Name\tCode\nTest\t0012"], name)).onchange();
  await load("values.TSV");
  assert.equal(separator.value, "Tab");
  await action("Download XLSX");
  const bytes = new Uint8Array(await downloads[0].blob.arrayBuffer());
  const sheet = strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]);
  assert.equal(sheet.match(/<c /g).length, 4);
  assert.match(sheet, /0012/);
  await load("values.csv");
  assert.equal(separator.value, "Comma");
  separator.value = "Pipe";
  separator.onchange();
  await load("values.tsv");
  assert.equal(separator.value, "Pipe");
});

test("résumé actions move rows and restore multiple removals or drafts in order", async (t) => {
  const { q, all, open, action, input, files, downloads } = app(t);
  const buttons = (name) =>
    all("#work button").filter((el) => !el.hidden && el.textContent === name);
  const title = "[name=role-degree-or-project]";
  open("Resume builder");
  await input(title, "First");
  assert.equal(buttons("Move up").length, 0);
  await action("Add entry");
  await input(".doc-editor:last-child " + title, "Second");
  assert.equal(buttons("Move up").length, 1);
  await buttons("Move up")[0].onclick();
  await action("Remove");
  await action("Remove");
  assert.equal(buttons("Undo removal").length, 1);
  await action("Undo removal");
  await action("Undo removal");
  assert.deepEqual(
    all(title).map((el) => el.value),
    ["Second", "First"],
  );
  assert.equal(buttons("Undo removal").length, 0);

  const name = "[name=full-name]";
  await input(name, "Example");
  await action("Save draft");
  for (const writer of ["A", "B"]) {
    await input(name, writer);
    await files(downloads[0].blob).onchange();
    assert.equal(q(name).value, "Example");
    assert.equal(buttons("Restore previous draft").length, 1);
  }
  await action("Restore previous draft");
  assert.equal(q(name).value, "B");
  await action("Restore previous draft");
  assert.equal(q(name).value, "A");
  assert.equal(buttons("Restore previous draft").length, 0);
});
