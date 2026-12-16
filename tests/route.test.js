import test from "node:test";
import assert from "node:assert/strict";
import { suggest } from "../src/route.js";
import { encodeLimited } from "../src/encode-limit.js";
import { app } from "./helpers.js";
test("file suggestions keep input order and separate batches by signature", async () => {
  const pdf = new File(["%PDF-1.7"], "a.pdf"),
    png = new File(
      [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)],
      "test.png",
    );
  assert.deepEqual((await suggest([pdf, pdf])).names, [
    "Merge PDFs",
    "Interleave PDFs",
    "Compare PDFs",
    "Inspect PDFs",
    "Compare files",
    "Duplicate files",
    "Batch rename",
    "Zip files",
  ]);
  assert.ok((await suggest([pdf])).names.includes("Extract PDF pages"));
  assert.deepEqual((await suggest([pdf, png])).names, [
    "Compare files",
    "Duplicate files",
    "Batch rename",
    "Zip files",
  ]);
  assert.equal((await suggest([png])).names[0], "Image compressor");
  assert.deepEqual((await suggest([png, png])).names, [
    "Photos to PDF",
    "Document scanner",
    "Image and PDF OCR",
    "ID card to PDF",
    "Compare images",
    "Photo layouts",
    "Image details",
    "Photos to reel",
    "GIF maker",
    "Batch image converter",
    "Compare files",
    "Duplicate files",
    "Batch rename",
    "Zip files",
  ]);
  assert.ok(
    !(await suggest([new File(["not pdf"], "fake.pdf")])).names.includes(
      "Extract PDF pages",
    ),
  );
  assert.ok(
    (await suggest([new File(["id\n4"], "table.csv")])).names.includes(
      "CSV studio",
    ),
  );
});
test("router reads at most 12 bytes per file and skips very large files", async () => {
  const file = {
    size: 120 * 1024 ** 2 + 1,
    name: "large.png",
    slice() {
      throw Error("read");
    },
  };
  assert.deepEqual((await suggest([file])).names, ["MunchTag", "Hex viewer"]);
  await assert.rejects(suggest([file, file]), /120 MiB/);
  let reads = 0;
  const small = {
    size: 100,
    name: "x",
    slice(a, b) {
      assert.deepEqual([a, b], [0, 12]);
      reads++;
      return new Blob(["bytes"]);
    },
  };
  await suggest(Array(33).fill(small));
  assert.equal(reads, 33);
});
test("a queued dialog close must not erase a newly dropped file", async (t) => {
  const { w, q, open } = app(t);
  open("Word counter");
  q("dialog").open = false;
  const drop = new w.Event("drop", { cancelable: true });
  drop.dataTransfer = { files: [new File(["%PDF-1.4"], "private.pdf")] };
  w.dispatchEvent(drop);
  q("dialog").dispatchEvent(new w.Event("close"));
  await new Promise((r) => setTimeout(r, 25));
  assert.match(q("#routes").textContent, /Extract PDF pages/);
  assert.ok(!w.location.href.includes("private.pdf"));
  q("#routes button").click();
  assert.equal(q("#routes").textContent, "");
});
test("limit search is bounded and never accepts an oversized image", async () => {
  let n = 0;
  const encode = async (q) => {
    n++;
    return { type: "image/jpeg", size: Math.round(q * 10000) };
  };
  const result = await encodeLimited(
    encode,
    "image/jpeg",
    82,
    2550,
    () => true,
  );
  assert.equal(result.quality, 25);
  assert.ok(n <= 7);
  await assert.rejects(
    encodeLimited(encode, "image/jpeg", 82, 99, () => true),
    /Reduce/,
  );
  n = 0;
  assert.equal(
    (await encodeLimited(encode, "image/jpeg", 82, 0, () => true)).blob.size,
    8200,
  );
  assert.equal(n, 1);
  assert.equal(
    await encodeLimited(encode, "image/jpeg", 82, 3000, () => false),
    null,
  );
});
test("PNG never retries lossy quality and unsupported codecs signal fallback", async () => {
  let calls = 0;
  const encode = async () => {
    calls++;
    return { type: "image/png", size: 3001 };
  };
  await assert.rejects(
    encodeLimited(encode, "image/png", 100, 3000, () => true),
    /Reduce/,
  );
  assert.equal(calls, 1);
  assert.equal(
    (await encodeLimited(encode, "image/webp", 82, 3000, () => true)).blob.type,
    "image/png",
  );
});

test("Legacy video suggestions check both the signature and the file extension", async () => {
  const asf = Uint8Array.of(
    0x30,
    0x26,
    0xb2,
    0x75,
    0x8e,
    0x66,
    0xcf,
    0x11,
    0xa6,
    0xd9,
    0x00,
    0xaa,
  );
  const avi = "RIFF0123AVI ";
  const pick = async (name, bytes) =>
    (await suggest([new File([bytes], name)])).names;
  for (const [name, data] of [
    ["clip.AVI", avi],
    ["demo.wmv", asf],
    ["demo.ASF", asf],
  ]) {
    assert.equal((await pick(name, data))[0], "AVI and WMV to MP4");
  }
  for (const [name, data] of [
    ["clip.avi", asf],
    ["demo.wmv", avi],
    ["test.asf", "not a clip"],
  ]) {
    assert.ok(!(await pick(name, data)).includes("AVI and WMV to MP4"));
  }
});

test("AVI only offers native re-encoding when supported, alongside the legacy decoder", async () => {
  const video = new File(["RIFF0123AVI "], "clip.avi");
  for (const supported of [false, true]) {
    const { names } = await suggest([video], () => supported);
    assert.equal(names[0], "AVI and WMV to MP4");
    assert.equal(names.includes("Convert video"), supported);
    assert.equal(names.includes("Video editor"), supported);
  }
  const fake = new File(["RIFF0123AVI "], "clip.mp4");
  assert.equal(
    (await suggest([fake], () => true)).names.includes("Convert video"),
    false,
  );
});
