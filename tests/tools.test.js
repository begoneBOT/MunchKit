import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import { unzipSync } from "fflate";
import {
  base64,
  csv,
  formatJSON,
  imageLayout,
  pages,
  pdfPageCount,
  pdfWork,
  timestamp,
  wordStats,
  zipFiles,
} from "../src/core.js";

test("JSON formatting preserves duplicate keys, exact numbers and escaped strings", () => {
  const compact = String.raw`{"a":9007199254740993,"a":1e500,"0":-0,"s":"a } [ \" \\ : ,","e":[{},[]]}`;
  const pretty = formatJSON("\uFEFF" + compact);
  assert.match(pretty, /^\{\n  "a": 9007199254740993,/);
  assert.equal(formatJSON(pretty, "Minify"), compact);
  assert.throws(() => formatJSON('{"a":}'));
  const data = { name: "🌙", nested: [1, null, {}, true, "\t\n"] };
  assert.equal(formatJSON(JSON.stringify(data)), JSON.stringify(data, null, 2));
});

test("CSV preserves unusual header names, nested values and empty last cells", () => {
  const fromCSV = (s) => JSON.parse(csv(s, "CSV to JSON"));
  const toCSV = (s) => csv(s, "JSON to CSV");
  const input =
    '[{"__proto__":"ok","constructor":"safe","nested":{"a":1}},{"toString":"plain"}]';
  const rows = fromCSV(toCSV(input));
  assert.equal(rows[0].__proto__, "ok");
  assert.equal(rows[0].constructor, "safe");
  assert.equal(rows[0].toString, "");
  assert.equal(rows[0].nested, '{"a":1}');
  assert.equal(rows[1].toString, "plain");
  assert.deepEqual(fromCSV(toCSV('[{"a":""},{},{"a":null}]')), [
    { a: "" },
    { a: "" },
    { a: "" },
  ]);
  assert.deepEqual(fromCSV('col\r\n""\r\nx\r\n'), [{ col: "" }, { col: "x" }]);
  for (const bad of ["a,a\n1,2", "a,\n1,2", "a,b\n1", "a,b\n1,2,3"])
    assert.throws(() => fromCSV(bad));
  assert.throws(() => toCSV('[{"value":{"id":9007199254740993}}]'), /Quote/);
});

test("Unicode text keeps the initial BOM, supplementary characters and CRLF line counts", () => {
  const s = "\uFEFF🌙\r\nسلام";
  assert.equal(base64(base64(s, "Encode"), "Decode"), s);
  assert.throws(() => base64("/w==", "Decode"), /UTF-8/);
  assert.match(
    wordStats("a\rb\r\nc"),
    /^3 words\n6 characters\n3 non-space characters\n3 lines/,
  );
});

test("Explicit timestamp units handle dates near 1970 and fractional seconds", () => {
  assert.match(timestamp("1000", "Milliseconds"), /^1970-01-01T00:00:01\.000Z/);
  assert.match(timestamp("1.001", "Seconds"), /1001 milliseconds$/);
  assert.match(timestamp("-0.5"), /-0\.5 seconds\n-500 milliseconds$/);
  assert.match(timestamp("2024-02-29"), /^2024-02-29T/);
  assert.throws(() => timestamp("2023-02-29"));
  assert.throws(() => timestamp(" "));
});

test("Native crops avoid upscaling and rotated exports preserve dimensions", () => {
  const bitmap = { width: 4000, height: 3000 };
  const square = imageLayout(bitmap, "1:1");
  assert.equal(square.width, 3000);
  assert.equal(square.height, 3000);
  const rotated = imageLayout(bitmap, "16:9", 1600, 270);
  assert.deepEqual(
    [rotated.w, rotated.h, rotated.width, rotated.height],
    [4000, 2250, 900, 1600],
  );
  for (const [width, height] of [
    [13105, 7625],
    [9000, 9000],
    [5000, 32000],
  ]) {
    const scaled = imageLayout({ width, height });
    assert.ok(scaled.width * scaled.height <= 32000000);
    assert.ok(scaled.height <= 16000);
  }
  assert.throws(() => imageLayout(bitmap, null, 12000), /Reduce/);
});

test("PDF page count reuses the selected file parse and validates the export range", async () => {
  const source = await PDFDocument.create();
  source.addPage([100, 500]);
  source.addPage([200, 500]);
  let reads = 0;
  const file = {
    async arrayBuffer() {
      reads++;
      return (await source.save()).buffer;
    },
  };
  assert.equal(await pdfPageCount(file), 2);
  const result = await PDFDocument.load(
    await pdfWork("extract", [file], "2,1,2"),
  );
  assert.deepEqual(
    result.getPages().map((p) => p.getWidth()),
    [200, 100, 200],
  );
  assert.equal(reads, 1);
  assert.throws(() => pages("", 10001), /10,000/);
  await assert.rejects(pdfPageCount(new File(["oops"], "bad.pdf")), /bad\.pdf/);
  await assert.rejects(
    pdfWork("images", [new File(["oops"], "bad.jpg")]),
    /bad\.jpg/,
  );
});

test("ZIP round-trips compressed, stored, empty and Unicode files using bounded reads", async () => {
  const bytes = Uint8Array.from({ length: 800000 }, (_, i) => (i * 137) % 251);
  let maxRead = 0;
  class SlicedFile extends File {
    async arrayBuffer() {
      throw Error("Read the whole file");
    }
    slice(a, b) {
      maxRead = Math.max(maxRead, b - a);
      return super.slice(a, b);
    }
  }
  const progress = [];
  const zip = await zipFiles(
    [
      new SlicedFile([bytes], "سلام.txt"),
      new SlicedFile([bytes], "photo.jpg"),
      new File([], "empty"),
    ],
    (done) => progress.push(done),
  );
  const files = unzipSync(new Uint8Array(await zip.arrayBuffer()));
  assert.equal(zip.type, "application/zip");
  assert.deepEqual(files["سلام.txt"], bytes);
  assert.deepEqual(files["photo.jpg"], bytes);
  assert.equal(files.empty.length, 0);
  assert.ok(maxRead > 0 && maxRead <= 256 * 1024);
  assert.equal(progress.at(-1), bytes.length * 2);
});

test("ZIP rejects invalid and colliding names before reading any files", async () => {
  let reads = 0;
  const fake = (name) => ({
    name,
    size: 1,
    slice() {
      reads++;
      throw Error("Unexpected read");
    },
  });
  for (const name of ["../a", ".", "..", "C:test", "__proto__", "a\\b", ""]) {
    await assert.rejects(zipFiles([fake(name)]), /simple names/);
  }
  await assert.rejects(
    zipFiles([fake("café.txt"), fake("CAFE\u0301.TXT")]),
    /Duplicate/,
  );
  assert.equal(reads, 0);
});

test("CSV handles mixed record endings without rewriting quoted line breaks", () => {
  const input = 'name,notes\r\nfirst,"one\r\ntwo"\nlast,end\r\n';
  assert.deepEqual(JSON.parse(csv(input, "CSV to JSON")), [
    { name: "first", notes: "one\r\ntwo" },
    { name: "last", notes: "end" },
  ]);
  assert.deepEqual(JSON.parse(csv('col\nanswer\n""\n', "CSV to JSON")), [
    { col: "answer" },
    { col: "" },
  ]);
  assert.deepEqual(JSON.parse(csv("col\nanswer\n\n", "CSV to JSON")), [
    { col: "answer" },
    { col: "" },
  ]);
});

test("Generated table and indentation expansion stop before overflowing the result field", () => {
  const table = "column".repeat(1024) + "\n" + "v\n".repeat(5500);
  assert.throws(() => csv(table, "CSV to JSON"), /too large/);
  const nested = "[".repeat(500) + "1,".repeat(35000) + "0" + "]".repeat(500);
  assert.throws(() => formatJSON(nested), /Minify/);
  assert.equal(formatJSON(nested, "Minify"), nested);
});

test("Unix time reads its own extended ISO dates and accepts space-separated UTC", () => {
  const iso = timestamp("253402300800", "Seconds").split("\n")[0];
  assert.match(timestamp(iso), /253402300800000 milliseconds$/);
  assert.match(timestamp("1970-01-01 00:00:01Z"), /1000 milliseconds$/);
});
