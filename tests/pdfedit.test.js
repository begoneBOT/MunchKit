import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument, degrees } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  textLine,
  detectLines,
  inside,
  bounds,
  EditHistory,
  drawEdits,
  flatten,
} from "../src/pdfedit/engine.js";
import { registerPDFEditor } from "../src/pdfedit/index.js";

async function sample(t) {
  const doc = await PDFDocument.create();
  const first = doc.addPage([600, 352]);
  first.drawText("Hello", { x: 50, y: 262, size: 24 });
  const rotated = doc.addPage([400, 650]);
  rotated.setCropBox(20, 25, 352, 600);
  rotated.setRotation(degrees(90));
  rotated.drawText("Hello", { x: 110, y: 75, size: 24, rotate: degrees(90) });
  doc.addPage([600, 352]);
  const task = getDocument({
    data: await doc.save(),
    verbosity: 0,
    useSystemFonts: true,
  });
  t.after(() => task.destroy());
  return task.promise;
}
test("PDF editor uses the existing PDF category, icon and local render callback", () => {
  registerPDFEditor({
    tool(title, category, icon, desc, fn) {
      assert.deepEqual(
        [title, category, icon],
        ["PDF editor", "PDF", "file-pen-line"],
      );
      assert.equal(typeof fn, "function");
    },
  });
});
test("hit testing maps normal and rotated CropBoxes to the same displayed line", async (t) => {
  const doc = await sample(t);
  const page = async (n) =>
    detectLines(doc, n, (await doc.getPage(n)).getViewport({ scale: 1 }));
  const [normal] = await page(1),
    [rotated] = await page(2);
  assert.equal(normal.text, "Hello");
  assert.ok(inside(normal, { x: 60, y: 80 }));
  assert.ok(!inside(normal, { x: 60, y: 120 }));
  for (const key of ["x", "y", "w", "h", "size"])
    assert.ok(Math.abs(normal[key] - rotated[key]) < 0.01, key);
  assert.deepEqual(await page(3), []);
});
test("skip vertical, skewed and very long runs and clamp dragged edits to the sheet", () => {
  const view = { width: 250, height: 320, transform: [1, 0, 0, -1, 0, 320] };
  const run = {
    str: "A",
    dir: "ltr",
    width: 14,
    transform: [12, 0, 0, 12, 20, 250],
  };
  assert.equal(textLine(run, { vertical: true }, view), undefined);
  assert.equal(textLine({ ...run, str: "A".repeat(400) }, {}, view), undefined);
  assert.equal(
    textLine({ ...run, transform: [12, 3, 0, 12, 20, 250] }, {}, view),
    undefined,
  );
  assert.deepEqual(bounds({ x: 243, y: -3, w: 50, h: 430 }, view), {
    x: 200,
    y: 0,
    w: 50,
    h: 320,
  });
  assert.throws(() => bounds({ x: NaN, y: 0, w: 5, h: 1 }, view));
});
test("edit undo groups a typing gesture and restores deleted lines across pages", () => {
  const h = new EditHistory();
  const first = { page: 1, id: 1, text: "Hey" };
  h.record([first], 1, 1);
  h.record([{ ...first, text: "Old" }], 1, 1, "text");
  h.record([{ ...first, text: "New" }], 1, 1, "text");
  h.record([...h.items, { page: 2, id: 2, text: "Two" }], 2, 2);
  h.record([h.items[0]], 2, 2);
  assert.equal(h.step(false).page, 2);
  assert.equal(h.items[1].text, "Two");
  h.step(false);
  assert.equal(h.items[0].text, "New");
  assert.equal(h.step(false).page, 1);
  assert.equal(h.items[0].text, "Hey");
  h.step(true);
  assert.equal(h.items[0].text, "New");
  h.record([], 1, 1);
  assert.equal(h.step(true), undefined);
  assert.throws(() => h.record(Array(251).fill(first), 1, 1));
});
test("line drawing fits type, respects a blank background and touches only matching pages", async (t) => {
  const doc = await sample(t);
  const { context: ctx } = doc.canvasFactory.create(400, 200);
  ctx.fillStyle = "#ffd000";
  ctx.fillRect(0, 0, 400, 200);
  const m = {
    id: 1,
    page: 1,
    x: 10,
    y: 12,
    w: 55,
    h: 18,
    bg: "#ffffff",
    fill: "Solid",
    color: "#111111",
    font: "Sans",
    text: "Long replacement text",
    size: 20,
  };
  const fit = drawEdits(ctx, { width: 200, height: 100 }, 1, [
    m,
    { ...m, id: 2, x: 100, y: 60, fill: "None" },
    { ...m, id: 3, page: 2 },
  ]);
  assert.ok(fit.get(1) < 20 && fit.get(1) > 0);
  assert.equal(fit.size, 2);
  const rgb = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3);
  assert.deepEqual(rgb(23, 26), [255, 255, 255]);
  assert.deepEqual(rgb(204, 122), [255, 208, 0]);
  assert.deepEqual(rgb(19, 26), [255, 208, 0]);
});
test("flatten refuses blank lines, empty edits and excessive page counts before rendering", async () => {
  await assert.rejects(flatten({ numPages: 41 }, []), /40 pages/);
  await assert.rejects(flatten({ numPages: 1 }, []), /at least one line/);
  await assert.rejects(
    flatten({ numPages: 2 }, [{ text: " ", page: 2 }]),
    /page 2/,
  );
  await assert.rejects(
    flatten({ numPages: 1 }, [{ text: "ready" }], {
      check() {
        throw Error("Canceled");
      },
    }),
    /Canceled/,
  );
});
