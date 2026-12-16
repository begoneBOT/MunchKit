import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, PDFName, degrees, decodePDFRawStream } from "pdf-lib";
import { unzipSync } from "fflate";
import { produce, signatureOrder } from "../src/pdfplus/engine.js";

async function fixture(count = 4) {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < count; i++) {
    const page = pdf.addPage([400 + i, 600]);
    page.setRotation(degrees((i % 4) * 90));
    page.setCropBox(10, 12, 380, 570);
    page.drawText("Test " + i, { x: 20, y: 40 });
  }
  return new File([await pdf.save()], "notes.pdf");
}
const open = async (o, files) =>
  PDFDocument.load(await produce(files || [await fixture()], o));
const widths = (d) => d.getPages().map((p) => p.getWidth() - 400);
function content(page) {
  const streams = page.node.Contents();
  return streams
    .asArray()
    .map((_, i) =>
      new TextDecoder().decode(decodePDFRawStream(streams.lookup(i)).decode()),
    )
    .join(" ");
}

test("PDF organization and interleaving preserve selected order", async () => {
  for (const [mode, range, expected] of [
    ["Reorder", "3,1-2,3", [2, 0, 1, 2]],
    ["Delete", "2-3", [0, 3]],
    ["Duplicate", "1,4", [0, 0, 1, 2, 3, 3]],
    ["Reverse", "", [3, 2, 1, 0]],
    ["Odd", "", [0, 2]],
    ["Even", "", [1, 3]],
  ])
    assert.deepEqual(
      widths(await open({ action: "organize", mode, range, copies: 1 })),
      expected,
    );
  assert.deepEqual(
    widths(
      await open({ action: "interleave", reverse: true }, [
        await fixture(),
        await fixture(2),
      ]),
    ),
    [0, 1, 1, 0, 2, 3],
  );
  await assert.rejects(
    open({ action: "organize", mode: "Delete", range: "1-4" }),
    /Keep/,
  );
});

test("PDF ZIP restores independent groups and even chunks", async () => {
  for (const [groups, expected] of [
    [
      "3-4 | 1, 2",
      [
        [2, 3],
        [0, 1],
      ],
    ],
    ["", [[0, 1, 2], [3]]],
  ]) {
    const archive = unzipSync(
      await produce([await fixture()], { action: "split", groups, chunk: 3 }),
    );
    for (const [i, data] of Object.values(archive).entries())
      assert.deepEqual(widths(await PDFDocument.load(data)), expected[i]);
  }
});

test("PDF rotated crop offsets and margin, handout and booklet layouts", async () => {
  const crop = await open({
    action: "crop",
    left: 1,
    right: 2,
    top: 3,
    bottom: 4,
  });
  assert.deepEqual(crop.getPage(1).getCropBox(), {
    x: 13,
    y: 13,
    width: 373,
    height: 567,
  });
  const resized = await open({
    action: "resize",
    paper: "Original",
    margin: 12,
  });
  assert.deepEqual(resized.getPage(1).getSize(), { width: 594, height: 404 });
  assert.match(content(resized.getPage(1)), /12 392 cm/);
  const grid = await open({
    action: "nup",
    paper: "Letter",
    margin: 10,
    per: 4,
  });
  assert.equal(grid.getPageCount(), 1);
  assert.equal(content(grid.getPage(0)).match(/ Do/g).length, 4);
  assert.deepEqual(signatureOrder(5), [null, 0, 1, null, null, 2, 3, 4]);
  const booklet = await open({ action: "booklet", paper: "A4", margin: 10 }, [
    await fixture(5),
  ]);
  assert.equal(booklet.getPageCount(), 4);
  assert.ok(booklet.getPage(0).getWidth() > 800);
});

test("PDF text wraps and paginates, stamps count only chosen pages", async () => {
  const pdf = await open(
    {
      action: "text",
      text: "abc ".repeat(3500),
      paper: "A4",
      size: 12,
      font: "Helvetica",
    },
    [],
  );
  assert.ok(pdf.getPageCount() > 1);
  const opts = {
    text: "{n}/{page}/{total}",
    range: "2,4",
    size: 12,
    start: 12,
    digits: 3,
    color: "#000000",
  };
  const stamp = await open({
    ...opts,
    action: "stamp",
    edge: "Header",
    align: "Right",
  });
  assert.match(content(stamp.getPage(3)), /3031332F342F34/i);
  const mark = await open({
    ...opts,
    action: "watermark",
    angle: 30,
    opacity: 35,
  });
  assert.match(content(mark.getPage(1)), /3031322F322F34/i);
});

test("Inspect PDF resource details, flatten forms and bound reads", async () => {
  const report = await produce([await fixture()], { action: "inspect" });
  assert.match(report, /PDF header 1.7/);
  assert.match(report, /Helvetica/);
  assert.match(report, /570.00 × 380.00/);
  const form = await PDFDocument.create();
  const text = form.getForm().createTextField("Test");
  text.setText("Value");
  text.addToPage(form.addPage());
  const flat = await open({ action: "flatten" }, [
    new File([await form.save()], "form.pdf"),
  ]);
  assert.equal(flat.catalog.has(PDFName.of("AcroForm")), false);
  assert.equal(flat.getForm().getFields().length, 0);
  assert.match(content(flat.getPage(0)), / Do/);
  await assert.rejects(
    produce([{ size: 34 * 1024 ** 2, arrayBuffer: () => assert.fail() }], {
      action: "inspect",
    }),
    /32 MiB/,
  );
});
