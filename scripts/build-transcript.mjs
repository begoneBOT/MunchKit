import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { zipSync } from "fflate";
import { PACK_HASH, PACK_NAME, PACK_SIZE } from "../src/transcript/pin.js";

const {
  values: { fetch: retrieve, model, out },
} = parseArgs({
  options: {
    fetch: { type: "boolean" },
    model: { type: "string" },
    out: { type: "string", default: "docs/" + PACK_NAME },
  },
});
const hash = (buf) => createHash("sha256").update(buf).digest("hex");
function requireHash(data, digest, name) {
  if (hash(data) !== digest) throw Error("Unexpected SHA-256 for " + name);
  return data;
}
const base = "node_modules/@fugood/node-whisper-wasm/wasm/";
const revision = "5359861c739e955e79d9a303bcbc70fb988958b1";
const url =
  "https://huggingface.co/ggerganov/whisper.cpp/resolve/" +
  revision +
  "/ggml-tiny-q5_1.bin";
const modelHash =
  "818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7";
async function acquire() {
  if (retrieve && model) throw Error("Choose either --model or --fetch.");
  if (model) return readFile(model);
  const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!response.ok)
    throw Error("Model download failed. HTTP " + response.status);
  return new Uint8Array(await response.arrayBuffer());
}
async function prepare() {
  const modelData = requireHash(
    await acquire(),
    modelHash,
    "Whisper tiny q5_1",
  );
  const wasm = requireHash(
    await readFile(base + "whisper-node.wasm"),
    "b59f45402049480b1ecc697cacb1ea1cdbe47022e0db74d5bdcd0b194e27ab72",
    "single threaded WASM",
  );
  const js = requireHash(
    await readFile(base + "whisper-node.js"),
    "6c8c1b9ac89e65e6da97016672d74808c42b5592d5e67b922dd4460c20ecf349",
    "WASM loader",
  );
  // Classic workers work from both file: and https: without cross-origin isolation.
  const worker = js
    .toString()
    .replaceAll("import.meta.url", "self.location.href")
    .replace("export default createWhisperNodeModule;", "");
  if (/\b(?:eval|new Function)\s*\(|\bimport\.meta\b/.test(worker))
    throw Error("Unexpected code in worker.");
  const notes = [
    "MunchKit local transcription pack",
    "Quantized multilingual Whisper tiny. Model from " + url,
    "Whisper source https://github.com/openai/whisper",
    "whisper.cpp https://github.com/ggml-org/whisper.cpp",
    "@fugood/node-whisper-wasm 1.2.0-rc.3, single-thread build, adapted for classic worker loading.",
    "https://github.com/mybigday/whisper.node/tree/b474a15d218825d2e8d5acecf5140680db760cab",
    ...(await Promise.all(
      ["whisper", "whisper-cpp", "whisper-node"].map((name) =>
        readFile("licenses/" + name + ".txt", "utf8"),
      ),
    )),
  ];
  return zipSync(
    {
      "README.txt": Buffer.from(notes.join("\n\n")),
      "engine.js": Buffer.from(worker),
      "engine.wasm": wasm,
      "tiny.bin": [modelData, { level: 0 }],
    },
    { level: 8, mtime: new Date(2000, 0, 1) },
  );
}
const rebuilding = retrieve || model;
const pack = rebuilding ? await prepare() : await readFile(out);
console.log(PACK_NAME, pack.length, "bytes", hash(pack));
if (pack.length !== PACK_SIZE || hash(pack) !== PACK_HASH)
  throw Error("Review assets and digest before changing src/transcript/pin.js");
if (rebuilding) await writeFile(out, pack);
