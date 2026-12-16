import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { verifyNarration } from "../scripts/build-narration.mjs";
import * as pin from "../src/narration/pin.js";
import {
  passages,
  narrationPack,
  synthesize,
  waveFile,
  narrate,
} from "../src/narration/engine.js";

const pack = await readFile(
  new URL("../docs/" + pin.PACK_NAME, import.meta.url),
);
const file = (bytes) => new File([bytes], pin.PACK_NAME);
const wasm = await narrationPack(file(pack));

test("narration pack is pinned, includes notices and rejects wrong or modified files", async () => {
  await verifyNarration();
  assert.equal(pack.length, pin.PACK_SIZE);
  assert.equal(createHash("sha256").update(pack).digest("hex"), pin.PACK_HASH);
  const files = unzipSync(pack);
  assert.equal(
    createHash("sha256").update(wasm).digest("hex"),
    "346a608066fc3ad064b2fdbd613a01e77108116264f096805b3b225a73b569af",
  );
  assert.deepEqual(
    Object.keys(files).filter((f) => !f.endsWith(".txt")),
    ["voice.wasm"],
  );
  const notice = (path) => new TextDecoder().decode(files[path]);
  assert.match(notice("Flite-COPYING.txt"), /Carnegie Mellon University/);
  assert.match(notice("Flite-authors.txt"), /cmu_us_slt\.c[\s\S]*Alan W Black/);
  assert.match(notice("WASI-LICENSE.txt"), /MIT/);
  assert.match(notice("Zig-LICENSE.txt"), /Zig contributors/);
  const changed = Uint8Array.from(pack);
  changed[44] ^= 1;
  for (const invalid of [changed, pack.subarray(0, -1), new Uint8Array(0)])
    await assert.rejects(narrationPack(file(invalid)), /matching/);
  const mod = await WebAssembly.compile(wasm);
  for (const imp of WebAssembly.Module.imports(mod)) {
    assert.equal(imp.module, "wasi_snapshot_preview1");
    assert.match(
      imp.name,
      /^(?:fd_(?:close|fdstat_get|prestat_get|prestat_dir_name|read|seek|write)|proc_exit)$/,
    );
  }
});

test("text preparation normalizes common PDF punctuation, respects words and rejects unsupported text", () => {
  assert.deepEqual(
    passages("Café — the ﬁrst “example”.\r\n\r\nHere’s a list."),
    ['Cafe - the first "example".', "Here's a list."],
  );
  const text = "Ordinary words in a long text. ".repeat(161);
  const chunks = passages(text);
  assert.equal(chunks.join(" "), text.trim());
  assert.ok(chunks.length > 1 && chunks.every((line) => line.length <= 240));
  for (const input of [
    "",
    "...",
    "Unsupported 🐈",
    "Hello\u0000",
    "x".repeat(81),
    "0".repeat(24),
    "Word\n".repeat(321),
    "word ".repeat(1201),
  ])
    assert.throws(() => passages(input));
});

test("real Flite samples form a non-silent 16 kHz PCM WAV and respect speed", async () => {
  const lines = passages(
    "Welcome to the library.\nBring a notebook on Monday.",
  );
  const progress = [];
  const standard = await synthesize(wasm, lines, 1, (n) => progress.push(n));
  const faster = await synthesize(wasm, lines, 1.3, () => {});
  assert.deepEqual(progress, [1, 2]);
  assert.ok(standard.length > 32000 && faster.length < standard.length);
  const blob = waveFile(standard);
  const data = Buffer.from(await blob.arrayBuffer());
  assert.equal(blob.type, "audio/wav");
  assert.equal(data.subarray(0, 4).toString(), "RIFF");
  assert.equal(data.readUInt32LE(4), data.length - 8);
  assert.equal(data.subarray(8, 16).toString(), "WAVEfmt ");
  assert.equal(data.readUInt16LE(20), 1);
  assert.equal(data.readUInt16LE(22), 1);
  assert.equal(data.readUInt32LE(24), 16000);
  assert.equal(data.readUInt16LE(34), 16);
  assert.equal(data.readUInt32LE(40), standard.length);
  assert.ok(
    new Int16Array(standard.buffer).some((sample) => Math.abs(sample) > 500),
  );
  assert.deepEqual(data.subarray(44), Buffer.from(standard));
  await assert.rejects(
    synthesize(wasm, ["Test"], 2, () => {}),
    /speed/,
  );
  await assert.rejects(
    synthesize(wasm, ["x".repeat(257)], 1, () => {}),
    /text/,
  );
  for (const invalid of [0, 1, 19200002])
    assert.throws(() => waveFile(new Uint8Array(invalid)), /Invalid/);
});

test("worker abort, failure and success each terminate and release the blob URL", async (t) => {
  const before = globalThis.Worker;
  t.after(() => {
    if (before) globalThis.Worker = before;
    else delete globalThis.Worker;
  });
  let worker;
  globalThis.Worker = class {
    constructor(url) {
      this.url = url;
      worker = this;
    }
    postMessage(data) {
      this.data = data;
    }
    terminate() {
      this.done = true;
    }
  };
  for (const run of ["abort", "error", "success"]) {
    const controller = new AbortController();
    const job = narrate(wasm, ["Hello"], 1, controller.signal, () => {});
    assert.equal(worker.data.rate, 1);
    const source = await (await fetch(worker.url)).text();
    assert.doesNotMatch(
      source,
      /\beval\s*\(|new Function|importScripts|\bfetch\s*\(/,
    );
    if (run === "abort") {
      controller.abort();
      await assert.rejects(job, /cancelled/);
    } else if (run === "error") {
      worker.onmessage({ data: { error: "failed" } });
      await assert.rejects(job, /failed/);
    } else {
      worker.onmessage({ data: { pcm: new Uint8Array([1, 2]) } });
      assert.equal((await job).size, 46);
    }
    assert.equal(worker.done, true);
    await assert.rejects(fetch(worker.url));
  }
});
