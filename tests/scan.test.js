import test from "node:test";
import assert from "node:assert/strict";
import { PDFDocument } from "pdf-lib";
import {
  fitPDF,
  fullFrame,
  makePDF,
  mapping,
  rectify,
  scanSize,
} from "../src/scan/engine.js";
test("projective coordinates reach all four chosen corners", () => {
  const points = [
    [0.2, 0.1],
    [0.85, 0.2],
    [0.92, 0.9],
    [0.05, 0.8],
  ];
  const [a, b, c, d, e, f, g, h] = mapping(points);
  fullFrame().forEach(([u, v], i) => {
    const den = g * u + h * v + 1;
    assert.ok(Math.abs((a * u + b * v + c) / den - points[i][0]) < 1e-9);
    assert.ok(Math.abs((d * u + e * v + f) / den - points[i][1]) < 1e-9);
  });
  assert.throws(() => mapping(fullFrame().reverse()));
  assert.throws(() =>
    mapping([
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
    ]),
  );
  assert.deepEqual(scanSize(fullFrame(), 2400, 1600, 900), [900, 600]);
});
test("identity preserves image samples and threshold produces opaque binary pixels", () => {
  const src = {
    width: 2,
    height: 1,
    data: new Uint8ClampedArray([20, 55, 12, 255, 210, 230, 240, 255]),
  };
  const target = { ...src, data: new Uint8ClampedArray(8) };
  rectify(src, target, fullFrame(), "Color", 100, 128);
  assert.deepEqual(src, target);
  rectify(src, target, fullFrame(), "Black and white", 100, 128);
  assert.deepEqual([...target.data], [0, 0, 0, 255, 255, 255, 255, 255]);
});
test("rendered JPEGs make one card page or separate pages within measured limit", async () => {
  const bytes = Uint8Array.from(
    Buffer.from(
      "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAADAAQDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgf/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCtASg0f//Z",
      "base64",
    ),
  );
  for (const id of [false, true]) {
    const render = () => makePDF([bytes, bytes], { id, paper: "Letter" });
    const result = await fitPDF(render, 10000, () => true);
    assert.ok(result.blob.size <= 10000);
    const doc = await PDFDocument.load(await result.blob.arrayBuffer());
    assert.equal(doc.getPageCount(), id ? 1 : 2);
    assert.equal(doc.getPages()[0].getWidth(), 612);
    await assert.rejects(fitPDF(render, 100, () => true));
  }
});
test("cancelled export cannot return a previous document", async () => {
  const result = await fitPDF(
    async () => new Blob(["PDF"], { type: "application/pdf" }),
    500,
    () => false,
  );
  assert.equal(result, null);
});
