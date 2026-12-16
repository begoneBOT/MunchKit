import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { zlibSync } from "fflate";
import { decodeTiff, limitImage } from "../src/pixconvert/tiff.js";
import { buildContainers } from "../scripts/build-containers.mjs";
import {
  archiveName,
  fileType,
  outputSize,
  staticSVG,
} from "../src/pixconvert/index.js";
test("format signatures are independent of extensions", () => {
  for (const [s, type] of [
    ["GIF89a", "gif"],
    ["BM", "bmp"],
    ["xxxxftypavif", "avif"],
    ["xxxxftypavis", "avif"],
    ["xxxxftypheic", "heic"],
    ["xxxxftypmif1", "heic"],
    ["II*\x00", "tiff"],
    ["MM\x00*", "tiff"],
    ["\0\0\x01\0", "ico"],
    ["<svg/>", null],
  ])
    assert.equal(fileType(Buffer.from(s)), type);
});
test("ZIP names never use source paths and avoid duplicate file collisions", () => {
  assert.doesNotMatch(archiveName("../foo.jpg", 0, "png"), /[\\/]/);
  assert.notEqual(
    archiveName("a.jpg", 0, "png"),
    archiveName("a.jpg", 1, "png"),
  );
});
test("edge limits downscale proportionately without upscaling", () => {
  assert.deepEqual(outputSize(300, 400, 200), [150, 200]);
  assert.deepEqual(outputSize(80, 150, 400), [80, 150]);
  assert.throws(() => outputSize(6000, 6000, 0));
});
test("static SVG accepts shapes and rejects references, styles and active content", () => {
  const { window } = new JSDOM();
  const parse = (text) =>
    staticSVG(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 15">' +
        text +
        "</svg>",
      window.DOMParser,
      window.XMLSerializer,
    );
  assert.match(parse('<path d="M0 0L4 2" fill="orange"/>'), /width="12"/);
  for (const bad of [
    '<image href="https://example.com"/>',
    "<script/>",
    "<foreignObject/>",
    '<rect fill="url(#a)"/>',
    '<rect onload="run()"/>',
    '<rect style="fill:red"/>',
    "<animate/>",
  ])
    assert.throws(() => parse(bad));
  window.close();
});

// Two grayscale pixels with straight alpha. The directory can be rewritten
// independently of the data, including for invalid input checks.
function tinyTiff(payload, compression = 1, orientation = 6, little = true) {
  const items = [
    [256, 2],
    [257, 1],
    [258, 8, 8],
    [259, compression],
    [262, 1],
    [273, 160],
    [274, orientation],
    [277, 2],
    [278, 1],
    [279, payload.length],
    [338, 2],
  ];
  const bytes = new Uint8Array(160 + payload.length);
  const view = new DataView(bytes.buffer);
  const put = (i, n) => view.setUint16(i, n, little);
  bytes.fill(little ? 73 : 77, 0, 2);
  put(2, 42);
  view.setUint32(4, 8, little);
  put(8, items.length);
  items.forEach(([tag, ...values], i) => {
    const pos = 10 + 12 * i;
    put(pos, tag);
    put(pos + 2, 3);
    view.setUint32(pos + 4, values.length, little);
    values.forEach((v, k) => put(pos + 8 + k * 2, v));
  });
  bytes.set(payload, 160);
  return bytes;
}
test("common TIFF strips decode with rotation, transparency and both byte orders", () => {
  const rgba = new Uint8ClampedArray([12, 12, 12, 255, 80, 80, 80, 99]);
  const raw = Uint8Array.of(12, 255, 80, 99);
  const lzw = [256, ...raw, 257]
    .map((n) => n.toString(2).padStart(9, "0"))
    .join("")
    .padEnd(56, "0");
  for (const [compression, data] of [
    [1, raw],
    [5, lzw.match(/.{8}/g).map((s) => parseInt(s, 2))],
    [8, zlibSync(raw)],
    [32773, [3, ...raw]],
  ])
    for (const little of [false, true]) {
      assert.deepEqual(decodeTiff(tinyTiff(data, compression, 6, little)), {
        width: 1,
        height: 2,
        data: rgba,
      });
      assert.deepEqual(
        [...decodeTiff(tinyTiff(data, compression, 2, little)).data],
        [80, 80, 80, 99, 12, 12, 12, 255],
      );
    }
});
test("damaged strips and oversized dimensions are rejected", () => {
  assert.throws(() => decodeTiff(tinyTiff([1])));
  assert.throws(() => decodeTiff(tinyTiff([129, 0], 32773)));
  assert.throws(() => decodeTiff(tinyTiff([0, 0, 0, 0], 7)));
  assert.throws(() => decodeTiff(tinyTiff([0, 0, 0, 0], 1, 9)));
  assert.throws(() => limitImage(8000, 4001));
  assert.throws(() => limitImage(16001, 1));
  const bytes = tinyTiff([0, 0, 0, 0]);
  new DataView(bytes.buffer).setUint16(18, 65535, true);
  assert.throws(() => decodeTiff(bytes), /32 megapixels/);
});
test("HEIC and TIFF worker bundles all code and notices locally", async () => {
  const { worker, notices } = await buildContainers();
  assert.match(notices, /MIT License/);
  assert.match(notices, /heifer contributors/);
  const js = new TextDecoder().decode(worker);
  assert.doesNotMatch(
    js,
    /\b(fetch|importScripts|eval)\s*\(|new Function\s*\(|\.stream\(\)/,
  );
  assert.ok(worker.length > 400000 && worker.length < 750000);
});
