import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { PDFDocument, PDFName, PDFHexString, degrees } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { unzlibSync } from "fflate";
import { imageAssets } from "../src/pdfassets/images.js";
import { properties } from "../src/pdfassets/properties.js";
import { place, annotate, labelFont } from "../src/pdfassets/annotations.js";
import { registerPDFAssets } from "../src/pdfassets/index.js";
import { readXmp, writeXmp } from "../src/tag/xmp.js";

const dom = new JSDOM("");
globalThis.DOMParser = dom.window.DOMParser;
globalThis.XMLSerializer = dom.window.XMLSerializer;
const key = PDFName.of;
async function viewer(t, data) {
  const task = getDocument({
    data: data.slice(),
    verbosity: 0,
    useSystemFonts: true,
  });
  t.after(() => task.destroy());
  return task.promise;
}
async function simple() {
  const doc = await PDFDocument.create();
  const first = doc.addPage([500, 700]);
  first.drawText("Original", { x: 28, y: 550 });
  const page = doc.addPage([400, 550]);
  page.setCropBox(15, 20, 370, 490);
  page.setRotation(degrees(90));
  return doc.save();
}

test("Image resources keep exact JPEG bytes, resolve nested forms and de-duplicate shared references", async (t) => {
  const pdf = await viewer(t, await simple());
  const { canvas, context } = pdf.canvasFactory.create(28, 14);
  context.fillStyle = "red";
  context.fillRect(0, 0, 28, 14);
  const jpg = canvas.toBuffer("image/jpeg", 90);
  const doc = await PDFDocument.create();
  const img = await doc.embedJpg(jpg);
  doc.addPage().drawImage(img);
  const nested = doc.context.formXObject([], {
    Resources: { XObject: { Photo: img.ref } },
  });
  doc.addPage().node.setXObject(key("Nested"), doc.context.register(nested));
  const bytes = await doc.save();
  const [a, b] = await imageAssets(bytes);
  assert.equal(b, undefined);
  assert.deepEqual(a.pages, [1, 2]);
  assert.equal(a.w, 28);
  assert.equal(a.h, 14);
  assert.deepEqual(Buffer.from(a.data), jpg);
  assert.deepEqual((await imageAssets(bytes, "2"))[0].pages, [2]);
});

test("Embedded samples reconstruct alpha and PNG predictors and report unsupported filters", async () => {
  const doc = await PDFDocument.create(),
    ctx = doc.context,
    page = doc.addPage();
  const base = {
    Type: "XObject",
    Subtype: "Image",
    ColorSpace: "DeviceRGB",
    BitsPerComponent: 8,
    Width: 2,
    Height: 1,
  };
  const smask = ctx.register(
    ctx.flateStream(Uint8Array.of(255, 0), {
      ...base,
      ColorSpace: "DeviceGray",
      Decode: [0, 1],
    }),
  );
  const alpha = ctx.flateStream(Uint8Array.of(1, 100, 80, 60, 0, 1, 2), {
    ...base,
    SMask: smask,
    DecodeParms: { Predictor: 15, Colors: 3, Columns: 2 },
  });
  page.node.setXObject(key("Alpha"), ctx.register(alpha));
  page.node.setXObject(
    key("JPX"),
    ctx.register(ctx.stream("test", { ...base, Filter: "JPXDecode" })),
  );
  page.node.setXObject(
    key("Broken"),
    ctx.register(ctx.flateStream(new Uint8Array(256), base)),
  );
  const [a, b, c] = await imageAssets(await doc.save());
  assert.equal(a.data[25], 6);
  const length = new DataView(a.data.buffer).getUint32(33);
  assert.deepEqual(
    [...unzlibSync(a.data.slice(41, 41 + length))],
    [0, 100, 80, 60, 255, 100, 81, 62, 0],
  );
  assert.match(b.note, /Skipped.*JPXDecode/);
  assert.match(c.note, /Skipped.*oversized/);
});

test("Edit standard, date and custom properties while preserving unrelated XMP and translations", async () => {
  const doc = await PDFDocument.create();
  doc.addPage();
  doc.setTitle("Original");
  doc.setAuthor("First");
  doc.setProducer("Test tool");
  doc.getInfoDict().set(key("Ticket"), PDFHexString.fromText("A-1"));
  const raw = writeXmp("", {
    title: "Original",
    credit: "Keep this",
    notice: "Rights untouched",
  }).replace("</rdf:Alt>", '<rdf:li xml:lang="de">Titel</rdf:li></rdf:Alt>');
  const stream = doc.context.flateStream(new TextEncoder().encode(raw), {
    Type: "Metadata",
    Subtype: "XML",
  });
  doc.catalog.set(key("Metadata"), doc.context.register(stream));
  const bytes = await doc.save();
  const props = await properties(bytes);
  assert.equal(props.values.get("Ticket"), "A-1");
  const updated = await props.save(
    new Map(
      Object.entries({
        Title: "New & improved",
        Producer: "Tool B",
        Creator: "Tool A",
        Author: "",
        Keywords: "red; blue",
        Ticket: "A-2",
        ModDate: "2026-05-18T13:30:00Z",
      }),
    ),
  );
  const changed = await PDFDocument.load(updated, { updateMetadata: false });
  assert.equal(changed.getTitle(), "New & improved");
  assert.equal(changed.getProducer(), "Tool B");
  assert.equal(changed.getAuthor(), undefined);
  assert.equal(
    changed.getModificationDate().toISOString(),
    "2026-05-18T13:30:00.000Z",
  );
  const xmp = new TextDecoder().decode(
    changed.catalog.lookup(key("Metadata")).contents,
  );
  assert.equal(readXmp(xmp).credit, "Keep this");
  assert.equal(readXmp(xmp).notice, "Rights untouched");
  assert.match(xmp, /Titel/);
  assert.match(xmp, /Tool B/);
  assert.equal((await properties(updated)).values.get("Ticket"), "A-2");
  assert.equal((await properties(bytes)).values.get("Ticket"), "A-1");
  await assert.rejects(
    props.save(new Map([["CreationDate", "not a date"]])),
    /UTC/,
  );
});

test("Rotated and cropped PDF pages keep new native notes and searchable content at visible coordinates", async (t) => {
  const data = await simple(),
    doc = await viewer(t, data);
  const page = await doc.getPage(2),
    view = page.getViewport({ scale: 1 });
  const font = await labelFont();
  const marks = ["Sticky note", "Text label", "Outline", "Highlight"].map(
    (kind, i) =>
      place(
        {
          kind,
          page: 2,
          x: 0.1,
          y: 0.1 + i * 0.2,
          w: 0.3,
          h: 0.08,
          text: "Check " + i,
          color: "#ffcb01",
          size: 16,
        },
        view,
        font,
      ),
  );
  assert.throws(() => place({ ...marks[1], x: 0.99 }, view, font), /inside/);
  const annotated = await viewer(t, await annotate(data, marks));
  const result = await annotated.getPage(2);
  const notes = await result.getAnnotations();
  assert.deepEqual(notes.map((item) => item.subtype).sort(), [
    "Highlight",
    "Square",
    "Text",
  ]);
  assert.equal(
    notes.find((a) => a.subtype === "Text").contentsObj.str,
    "Check 0",
  );
  const highlight = notes.find((a) => a.subtype === "Highlight");
  const points = [
    ...view.convertToViewportPoint(...highlight.rect.slice(0, 2)),
    ...view.convertToViewportPoint(...highlight.rect.slice(2)),
  ];
  assert.equal(Math.round(Math.min(points[0], points[2])), 49);
  assert.equal(Math.round(Math.min(points[1], points[3])), 259);
  assert.ok(
    (await result.getTextContent()).items.some((r) => r.str === "Check 1"),
  );
  const { canvas, context } = doc.canvasFactory.create(490, 370);
  await result.render({ canvas, canvasContext: context, viewport: view })
    .promise;
  const [red, green, blue] = context.getImageData(70, 270, 1, 1).data;
  assert.ok(red > blue && green > blue, [red, green, blue].join());
  assert.equal((await (await annotated.getPage(1)).getAnnotations()).length, 0);
  const cards = [];
  registerPDFAssets({ tool: (title) => cards.push(title) });
  assert.equal(cards.length, 3);
});
