import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { PDFDocument } from "pdf-lib";
import { zipSync, strToU8 } from "fflate";
import { readXmp, writeXmp } from "../src/tag/xmp.js";
import { inspect } from "../src/tag/inspect.js";
import { decode, imagePacket } from "../src/tag/images.js";
const { window } = new JSDOM("");
globalThis.DOMParser = window.DOMParser;
globalThis.XMLSerializer = window.XMLSerializer;
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const load = (bytes, name) => inspect(new File([bytes], name));
test("PNG replacement preserves original bytes and writes one packet", async () => {
  const file = new File([png], "wrong.jpg");
  const data = await inspect(file);
  assert.equal(data.format, "PNG");
  assert.ok(data.allow);
  const fields = {
    author: "Maria; Renée",
    description: "<Test> & 🌙",
    rating: "4",
    keywords: "a,b",
  };
  const first = await data.exportFile(fields, false);
  const reopened = await load(first, "first.png");
  assert.deepEqual(reopened.details.XMP, { ...fields, keywords: "a; b" });
  const second = await reopened.exportFile(
    { author: "Revised", rating: "" },
    false,
  );
  assert.equal(
    Buffer.from(second).toString().split("XML:com.adobe.xmp").length,
    2,
  );
  assert.deepEqual(readXmp(imagePacket(second).packet), {
    author: "Revised",
    description: fields.description,
    keywords: "a; b",
  });
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), png);
  assert.deepEqual(Buffer.from(second.slice(-35)), png.slice(-35));
  await assert.rejects(reopened.exportFile({}, false), /Edit at least/);
});
test("XMP merges existing namespaces, alternate languages and rating attributes", () => {
  const source =
    '<r:RDF xmlns:r="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:d="http://purl.org/dc/elements/1.1/" xmlns:t="http://ns.adobe.com/xap/1.0/"><r:Description t:Rating="1"><d:language>en</d:language><d:title><r:Alt><r:li xml:lang="fr">Bonjour</r:li></r:Alt></d:title></r:Description></r:RDF>';
  const edited = writeXmp(source, { title: "New", rating: "5" });
  assert.match(edited, /Bonjour/);
  assert.match(edited, />en</);
  assert.deepEqual(readXmp(edited), { title: "New", rating: "5" });
});
test("malformed and disguised XML cannot be embedded", async () => {
  for (const input of [
    "<!DOCTYPE x>" + writeXmp("", {}),
    "<invalid>",
    '<svg xmlns="http://www.w3.org/2000/svg">' + writeXmp("", {}) + "</svg>",
  ]) {
    const data = await load(input, "file.xmp");
    assert.equal(data.allow, false);
    assert.throws(() => readXmp(input));
  }
  assert.throws(() => writeXmp("", { title: "bad\u0001" }));
});
test("unknown, truncated and corrupt files allow separate XMP only", async () => {
  const damaged = Buffer.from(png);
  damaged[44] ^= 1;
  for (const b of [
    damaged,
    png.subarray(0, 36),
    Uint8Array.of(255, 216, 255, 225),
    Buffer.from("plain text"),
  ]) {
    const data = await load(b, "test.png");
    assert.equal(data.allow, false);
    await assert.rejects(
      data.exportFile({ author: "Creator" }, false),
      /separate/,
    );
    const xml = await data.exportFile({ author: "Creator" }, true);
    assert.equal(readXmp(decode(xml)).author, "Creator");
  }
});
test("large inputs read only a header", async () => {
  const data = await inspect({
    size: 121 * 1024 ** 2,
    name: "large.bin",
    slice(start, end) {
      assert.equal(start, 0);
      assert.equal(end, 65536);
      return new Blob([png]);
    },
  });
  assert.equal(data.allow, false);
  assert.match(data.reason, /120 MiB/);
});
test("Office core properties can be extracted to XMP without rewriting the archive", async () => {
  const data = await load(
    zipSync({
      "docProps/core.xml": strToU8(
        '<coreProperties xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Jane</dc:creator><dc:title>Book</dc:title></coreProperties>',
      ),
    }),
    "book.docx",
  );
  assert.equal(data.fields.author, "Jane");
  assert.equal(data.allow, false);
  assert.deepEqual(
    readXmp(decode(await data.exportFile({ title: "Next" }, true))),
    { author: "Jane", title: "Next" },
  );
});
test("PDF credits round-trip while the original stays intact and forms use sidecars", async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([128, 256]);
  pdf.setAuthor("Original");
  const bytes = await pdf.save();
  const data = await load(bytes, "doc.pdf");
  assert.equal(data.fields.author, "Original");
  const updated = await data.exportFile(
    { author: "New", city: "Paris" },
    false,
  );
  const saved = await PDFDocument.load(updated);
  assert.equal(saved.getAuthor(), "New");
  assert.equal(saved.getPage(0).getHeight(), 256);
  assert.equal((await load(updated, "copy.pdf")).details.XMP.city, "Paris");
  assert.equal((await PDFDocument.load(bytes)).getAuthor(), "Original");
  pdf.getForm().createTextField("Details");
  assert.equal((await load(await pdf.save(), "form.pdf")).allow, false);
});
