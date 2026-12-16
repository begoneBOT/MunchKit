import test from "node:test";
import assert from "node:assert/strict";
import { posix } from "node:path";
import { JSDOM } from "jsdom";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { PDFDocument } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { docx, slides, readDocx } from "../src/office/packages.js";
import { infer, csvForDownload, editedRows } from "../src/office/grid.js";
import { readWorkbook, workbook } from "../src/bench/tables.js";
import { extractPages } from "../src/reader/text.js";
import { produce } from "../src/pdfplus/engine.js";
import { registerOffice } from "../src/office/index.js";

globalThis.DOMParser = new JSDOM("").window.DOMParser;

async function fixture(t) {
  const pdf = await PDFDocument.create();
  const first = pdf.addPage([420, 545]);
  const rows = [
    ["Item", "Code", "Qty"],
    ["Pencil", "001", "7"],
    ["Paper", "", "12"],
  ];
  rows.forEach((row, i) =>
    row.forEach((text, j) => {
      if (text)
        first.drawText(text, { x: 30 + j * 110, y: 500 - 35 * i, size: 12 });
    }),
  );
  pdf.addPage([600, 400]).drawText("A < B & C", { x: 20, y: 100, size: 20 });
  const task = getDocument({
    data: await pdf.save(),
    useSystemFonts: true,
    verbosity: 0,
  });
  t.after(() => task.destroy());
  return { doc: await task.promise, rows };
}

function parts(bytes) {
  const files = unzipSync(bytes),
    documents = {};
  for (const [key, data] of Object.entries(files)) {
    if (!/\.(xml|rels)$/.test(key)) continue;
    const parsed = new DOMParser().parseFromString(
      strFromU8(data),
      "application/xml",
    );
    assert.equal(
      parsed.getElementsByTagNameNS("*", "parsererror").length,
      0,
      key,
    );
    for (const link of parsed.getElementsByTagNameNS("*", "Relationship")) {
      const file = posix.join(
        posix.dirname(posix.dirname(key)),
        link.getAttribute("Target"),
      );
      assert.ok(files[file], "Missing " + file);
    }
    documents[key] = parsed;
  }
  assert.ok(documents["[Content_Types].xml"]);
  assert.ok(documents["_rels/.rels"]);
  return { files, documents };
}
test("DOCX reopens extracted PDF text and produces a reflowed PDF", async (t) => {
  const { doc } = await fixture(t);
  const rows = await extractPages(doc, "2,1"),
    data = docx(rows);
  const { files } = parts(data);
  assert.match(strFromU8(files["word/document.xml"]), /A &lt; B &amp; C/);
  const text = await readDocx(data);
  assert.match(text, /A < B & C/);
  const pdf = await produce([], {
    action: "text",
    text,
    paper: "Letter",
    font: "Helvetica",
    size: 12,
  });
  const reopened = getDocument({ data: pdf, verbosity: 0 });
  t.after(() => reopened.destroy());
  assert.match(
    (await extractPages(await reopened.promise))[0].text,
    /A < B & C/,
  );
  const cards = [];
  registerOffice({ tool: (name) => cards.push(name) });
  assert.equal(cards.length, 4);
});
test("DOCX rejects active declarations and macro archives and skips deleted content", async () => {
  const data = docx([{ text: "Hello\twörld" }]);
  const dict = unzipSync(data);
  const key = "word/document.xml";
  assert.equal(await readDocx(data), "Hello\twörld");
  dict[key] = strToU8(
    strFromU8(dict[key]).replace(
      "<w:p>",
      "<w:p><w:del><w:r><w:t>removed</w:t></w:r></w:del>",
    ),
  );
  assert.equal(await readDocx(zipSync(dict)), "Hello\twörld");
  dict[key] = strToU8("<!DOCTYPE x><x/>");
  await assert.rejects(readDocx(zipSync(dict)), /Unsupported/);
  await assert.rejects(
    readDocx(zipSync({ ...dict, "word/vbaProject.bin": new Uint8Array() })),
    /macros/,
  );
});
test("PDF tables preserve missing cells, zeroes and text-only spreadsheet exports", async (t) => {
  const { doc, rows } = await fixture(t);
  assert.deepEqual((await infer(doc, { range: "1" })).rows, rows);
  assert.deepEqual(
    (await infer(doc, { range: "1", breaks: "20,45", top: 12 })).rows,
    rows.slice(1),
  );
  await assert.rejects(infer(doc, { breaks: "42,14" }), /increasing/);
  assert.throws(() => editedRows("a,b\n1"), /cells/);
  const values = editedRows("A,B,C\n=4+3,001,  +4");
  assert.match(csvForDownload(values), /'=4\+3/);
  assert.match(csvForDownload(values), /'  \+4/);
  const bytes = workbook(values);
  const { files } = parts(bytes);
  assert.doesNotMatch(strFromU8(files["xl/worksheets/sheet1.xml"]), /<f>/);
  assert.deepEqual(await (await readWorkbook(bytes)).sheet(0), values);
});
test("PPTX resolves masters, layout, image and slide relationships with correct page order", async (t) => {
  const { doc } = await fixture(t);
  const old = globalThis.document;
  globalThis.document = {
    createElement() {
      const { canvas } = doc.canvasFactory.create(10, 10);
      canvas.toBlob = (cb, type) =>
        cb(new Blob([canvas.toBuffer(type, 90)], { type }));
      return canvas;
    },
  };
  t.after(() => {
    if (old) globalThis.document = old;
    else delete globalThis.document;
  });
  const data = await slides(doc, "2,1", false, { check() {}, progress() {} });
  const { documents, files } = parts(data);
  const all = (path, tag) => documents[path].getElementsByTagNameNS("*", tag);
  const size = all("ppt/presentation.xml", "sldSz")[0];
  assert.equal(+size.getAttribute("cx") / +size.getAttribute("cy"), 1.5);
  assert.equal(all("ppt/presentation.xml", "sldId").length, 2);
  for (const i of [1, 2]) {
    const path = "ppt/slides/slide" + i + ".xml";
    assert.equal(all(path, "cNvPr")[1].getAttribute("name"), "Page " + (3 - i));
    assert.equal(all(path, "blip")[0].getAttribute("r:embed"), "rId2");
    assert.deepEqual(
      [...files["ppt/media/image" + i + ".jpg"].slice(0, 2)],
      [255, 216],
    );
  }
});
