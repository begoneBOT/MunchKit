import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, rgb } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { unzipSync } from "fflate";
import {
  extractPages,
  excerpt,
  safeName,
  registerReader,
} from "../src/reader/index.js";
import {
  compareRows,
  textHTML,
  wordReport,
  pageList,
} from "../src/reader/text.js";
import { applyMasks, images, rasterPDF } from "../src/reader/raster.js";

async function fixture(t) {
  const source = await PDFDocument.create();
  for (const text of ["First page", "Second line"]) {
    const page = source.addPage([200, 100]);
    page.drawRectangle({
      x: 10,
      y: 10,
      width: 40,
      height: 40,
      color: rgb(0.9, 0.2, 0.1),
    });
    page.drawText(text, { x: 30, y: 60, size: 14 });
  }
  await source.attach(new Uint8Array([1, 2, 3]), "note.txt");
  const task = getDocument({
    data: await source.save(),
    verbosity: 0,
    useSystemFonts: true,
  });
  t.after(() => task.destroy());
  return task.promise;
}

test("Real PDF.js extraction preserves page selection, counts and bounded excerpts", async (t) => {
  const doc = await fixture(t);
  const rows = await extractPages(doc, "2,1");
  assert.deepEqual(rows, [
    { page: 2, text: "Second line" },
    { page: 1, text: "First page" },
  ]);
  assert.equal(await excerpt(doc, "", 5), "First");
  assert.match(wordReport(rows), /^4 words/);
  assert.throws(() => pageList(doc, "3"));
  assert.throws(() => pageList({ numPages: 501 }));
  const attachments = await doc.getAttachments();
  assert.equal(attachments.get("note.txt").filename, "note.txt");
  assert.deepEqual(
    [...(await doc.getAttachmentContent("note.txt"))],
    [1, 2, 3],
  );
});

test("HTML is escaped, attachment names stay local and text changes are identified", () => {
  const s = "<script>alert(1)</script>";
  assert.ok(!textHTML([{ page: 1, text: s }], s).includes("<script>"));
  assert.equal(safeName("../foo\\bar\u202e.txt"), "attachment-bar_.txt");
  const a = [{ page: 1, text: "first\nsecond\nlast" }],
    b = [{ page: 1, text: "first\nnew\nlast" }];
  const changes = compareRows(a, b, false);
  assert.match(changes, /− 2  second/);
  assert.match(changes, /\+ 2  new/);
  assert.doesNotMatch(changes, /first|last/);
  assert.match(
    compareRows(a, [{ page: 1, text: "first second last" }], true),
    /^0 pages/,
  );
  assert.match(compareRows(a, [], false), /Missing page/);
  const cards = [];
  registerReader({ tool: (title) => cards.push(title) });
  assert.equal(new Set(cards).size, 9);
});

test("Real PDF.js renders images, repeated pages and image-only masked PDF", async (t) => {
  const doc = await fixture(t);
  const oldDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      const { canvas } = doc.canvasFactory.create(10, 10);
      canvas.toBlob = (cb, type, quality) =>
        cb(
          new Blob([canvas.toBuffer(type, Math.round(quality * 100))], {
            type,
          }),
        );
      return canvas;
    },
  };
  t.after(() => {
    if (oldDocument) globalThis.document = oldDocument;
    else delete globalThis.document;
  });
  const job = { check() {}, progress() {} };
  const { blob } = await images(doc, "2,1,2", "png", 72, 1, job);
  const archive = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assert.equal(Object.keys(archive).length, 3);
  assert.equal(archive["001-page-002.png"][0], 137);
  const { canvas, context } = doc.canvasFactory.create(100, 100);
  context.fillStyle = "#fff";
  context.fillRect(0, 0, 100, 100);
  const mask = { page: 1, x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
  applyMasks(canvas, [mask]);
  assert.equal(context.getImageData(20, 20, 1, 1).data[0], 0);
  assert.equal(context.getImageData(70, 20, 1, 1).data[0], 255);
  const output = await rasterPDF(doc, job, { masks: [mask] });
  const task = getDocument({
    data: new Uint8Array(await output.blob.arrayBuffer()),
    verbosity: 0,
  });
  t.after(() => task.destroy());
  const copy = await task.promise;
  assert.equal(copy.numPages, 2);
  assert.equal(await excerpt(copy), "");
  const small = await rasterPDF(doc, job, { limit: 15000 });
  assert.ok(small.blob.size <= 15000);
  await assert.rejects(rasterPDF(doc, job, { limit: 10 }), /target/);
});

test("Large raster PDF pages adapt to the pixel budget without resizing the sheet", async (t) => {
  const pdf = await PDFDocument.create();
  pdf.addPage([3600, 150]);
  const task = getDocument({ data: await pdf.save(), verbosity: 0 });
  t.after(() => task.destroy());
  const doc = await task.promise;
  const oldDocument = globalThis.document;
  globalThis.document = {
    createElement() {
      const { canvas } = doc.canvasFactory.create(10, 10);
      canvas.toBlob = (cb, type) =>
        cb(new Blob([canvas.toBuffer(type, 80)], { type }));
      return canvas;
    },
  };
  t.after(() => {
    if (oldDocument) globalThis.document = oldDocument;
    else delete globalThis.document;
  });
  const job = { check() {}, progress() {} };
  await assert.rejects(images(doc, "", "png", 144, 1, job), /too large/);
  const { blob, dpi } = await rasterPDF(doc, job, { limit: 1_000_000 });
  assert.ok(dpi < 144);
  assert.equal(
    (await PDFDocument.load(await blob.arrayBuffer())).getPage(0).getWidth(),
    3600,
  );
});
