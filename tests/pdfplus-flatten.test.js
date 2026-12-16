import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, degrees } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { flattenJob } from "../src/pdfplus/flatten.js";

test("image-only pages include visible annotation pixels on a rotated crop and remove fields", async (t) => {
  // Use the same native canvas backend as PDF.js's optional Node renderer.
  const native = await import("@napi-rs/canvas").catch(() => null);
  if (!native) {
    t.skip("PDF.js optional canvas backend is unavailable.");
    return;
  }
  const src = await PDFDocument.create(),
    page = src.addPage([300, 400]);
  page.setCropBox(25, 30, 200, 300);
  page.setRotation(degrees(90));
  const ctx = src.context;
  const appearance = ctx.register(
    ctx.flateStream("q 1 0 0 rg 0 0 50 40 re f Q", {
      Type: "XObject",
      Subtype: "Form",
      BBox: [0, 0, 50, 40],
      Resources: {},
    }),
  );
  page.node.addAnnot(
    ctx.register(
      ctx.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [50, 60, 100, 100],
        F: 4,
        AP: { N: appearance },
      }),
    ),
  );
  page.node.addAnnot(
    ctx.register(
      ctx.obj({
        Type: "Annot",
        Subtype: "Square",
        Rect: [130, 60, 180, 100],
        F: 2,
        AP: { N: appearance },
      }),
    ),
  );
  const field = src.getForm().createTextField("Value");
  field.setText("Review");
  field.addToPage(page, { x: 55, y: 180, width: 100, height: 28 });
  const input = new File([await src.save()], "notes.pdf");
  const task = getDocument({
    data: new Uint8Array(await input.arrayBuffer()),
    useSystemFonts: true,
    verbosity: 0,
  });
  const doc = await task.promise;
  let closes = 0;
  doc.destroy = async () => {
    closes++;
    await task.destroy();
  };
  const previous = globalThis.document;
  t.after(() => {
    if (previous) globalThis.document = previous;
    else delete globalThis.document;
  });
  globalThis.document = { createElement: () => native.createCanvas(1, 1) };
  const job = flattenJob(
    { openPDF: async () => doc, status: () => {} },
    () => true,
  );
  const { blob, dpi } = await job.run(input);
  assert.equal(closes, 1);
  assert.equal(dpi, 144);
  const rebuilt = await PDFDocument.load(await blob.arrayBuffer());
  assert.equal(rebuilt.getPageCount(), 1);
  assert.equal(rebuilt.catalog.has(PDFName.of("AcroForm")), false);
  const flat = rebuilt.getPage(0);
  assert.deepEqual(flat.getSize(), { width: 300, height: 200 });
  assert.equal(flat.node.Annots()?.size() ?? 0, 0);
  const objects = flat.node.Resources().lookup(PDFName.of("XObject"));
  assert.equal(objects.keys().length, 1);
  const jpg = objects.lookup(objects.keys()[0]);
  assert.equal(jpg.dict.lookup(PDFName.of("Subtype")), PDFName.of("Image"));
  const bitmap = await native.loadImage(Buffer.from(jpg.contents));
  const canvas = native.createCanvas(bitmap.width, bitmap.height),
    ctx2 = canvas.getContext("2d");
  ctx2.drawImage(bitmap, 0, 0);
  const color = (x, y) =>
    ctx2.getImageData((y - 30) * 2, (x - 25) * 2, 1, 1).data;
  const visible = color(75, 80),
    hidden = color(155, 80);
  assert.ok(visible[0] > 200 && visible[1] < 35 && visible[2] < 35);
  assert.ok(hidden[0] > 230 && hidden[1] > 230 && hidden[2] > 230);
});

test("image-only flattening rejects oversized, protected, XFA and signature PDFs", async () => {
  const tooLarge = flattenJob(
    { openPDF: () => assert.fail(), status: () => {} },
    () => true,
  );
  await assert.rejects(tooLarge.run({ size: 17 * 1024 ** 2 }), /16 MiB/);
  for (const [pages, info, fields, error] of [
    [41, {}, null, /40 pages/],
    [1, { EncryptFilterName: "Standard" }, null, /unencrypted/],
    [1, { IsXFAPresent: true }, null, /XFA/],
    [1, { IsSignaturesPresent: true }, null, /signature/],
    [
      1,
      { IsAcroFormPresent: true },
      { sig: [{ type: "signature" }] },
      /signature/,
    ],
  ]) {
    let closed = 0;
    const doc = {
      numPages: pages,
      getMetadata: async () => ({ info }),
      getFieldObjects: async () => fields,
      destroy: async () => {
        closed++;
      },
    };
    const job = flattenJob(
      { openPDF: async () => doc, status: () => {} },
      () => true,
    );
    await assert.rejects(job.run({ size: 1 }), error);
    assert.equal(closed, 1);
  }
});

test("cancelling a pending flatten releases the document without saving", async () => {
  let closed = 0,
    resolve;
  const pending = new Promise((done) => {
    resolve = done;
  });
  const job = flattenJob(
    { openPDF: () => pending, status: () => {} },
    () => true,
  );
  const result = job.run({ size: 50 });
  job.cancel();
  resolve({
    destroy: async () => {
      closed++;
    },
  });
  assert.equal(await result, undefined);
  assert.equal(closed, 1);
  assert.ok(job.cancelled);
});
