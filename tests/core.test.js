import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import {
  pages,
  pdfWork,
  csv,
  base64,
  wordStats,
  password,
  color,
} from "../src/core.js";
test("Page ranges preserve order and reject out-of-bounds pages", () => {
  assert.deepEqual(pages("3-4,1", 4), [2, 3, 0]);
  assert.deepEqual(pages("", 2), [0, 1]);
  for (const s of ["0", "5", "4-2", "1,", "junk"])
    assert.throws(() => pages(s, 4));
});
test("Round-trip PDF merge, reorder, rotation and image placement", async () => {
  const pdf = async (widths) => {
    const doc = await PDFDocument.create();
    for (const w of widths) doc.addPage([w, 500]);
    return new Blob([await doc.save()], { type: "application/pdf" });
  };
  const merged = await pdfWork("merge", [
    await pdf([101, 102]),
    await pdf([103]),
  ]);
  const output = await pdfWork("extract", [new Blob([merged])], "3,1-2");
  const rotated = await pdfWork("rotate", [new Blob([output])], "90");
  const doc = await PDFDocument.load(rotated);
  assert.deepEqual(
    doc.getPages().map((p) => [p.getWidth(), p.getRotation().angle]),
    [
      [103, 90],
      [101, 90],
      [102, 90],
    ],
  );
  const png = new Blob(
    [
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
        "base64",
      ),
    ],
    { type: "image/png" },
  );
  assert.equal(
    (
      await PDFDocument.load(await pdfWork("images", [png, png]))
    ).getPageCount(),
    2,
  );
});
test("CSV handles quotes, extra headers and spreadsheet formula escapes", () => {
  const rows = [
    { name: "A, B", note: '"quoted"' },
    { name: "C", other: "=2+1" },
  ];
  const data = JSON.parse(
    csv(csv(JSON.stringify(rows), "JSON to CSV"), "CSV to JSON"),
  );
  assert.equal(data[0].name, rows[0].name);
  assert.equal(data[0].note, rows[0].note);
  assert.equal(data[1].other, "'=2+1");
  assert.throws(() => csv("[2]", "JSON to CSV"));
});
test("Unicode text survives Base64 across byte boundaries", () => {
  const s = "Hi 🌙 سلام".repeat(3000);
  assert.equal(base64(base64(s, "Encode"), "Decode"), s);
  assert.match(wordStats("a 🌙"), /^2 words\n3 characters/);
});
test("Colors and generated passwords use the selected formats", () => {
  assert.match(color("#ff0000"), /hsl\(0, 100%, 50%\)/);
  assert.match(color("#ffffff"), /hsl\(0, 0%, 100%\)/);
  assert.throws(() => color("#fff"));
  assert.equal(password(32, "All characters").length, 32);
  assert.match(password(100, "Letters and digits"), /^[A-Za-z0-9]{100}$/);
  assert.throws(() => password(7, "All characters"));
});
