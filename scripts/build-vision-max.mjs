// Release asset only. Never put the large alternate pack in a Pages build.
// node scripts/build-vision-max.mjs --fetch --out /path/to/MunchKit-Vision-Max.pack
import { Zip, ZipPassThrough, unzipSync } from "fflate";
import { transform, version } from "esbuild";
import { createHash } from "node:crypto";
import {
  createReadStream,
  openSync,
  writeSync,
  closeSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { PACK_SIZE, PACK_HASH, PACK_NAME } from "../src/vision/pin.js";

const biref =
  "https://huggingface.co/clevr-tools/birefnet-lite-web/resolve/f01535dcce4c28a8688ee631ca15719b779b3f86/";
const yolo =
  "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/";
const real =
  "https://huggingface.co/julienkay/Real-ESRGAN-onnx/resolve/1ce5efdac214aba21df96f678ccbb8f823c4ab56/onnx/";
const gpu = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
const ms = "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.22.0/";
const asset = (url, size, sha256) => ({ url, size, sha256 });
export const assets = {
  LICENSE: asset(
    biref + "LICENSE",
    1141,
    "ee3d386c9db2d5f8342e7e1e3e1ed2930b7a1ca652f61fcc006a2c9f9447ba41",
  ),
  NOTICE: asset(
    biref + "NOTICE",
    1020,
    "639ca63bbdb72082f16f0126dafad9746f4d05fb85562677cc037dc80504a57d",
  ),
  "Real-ESRGAN-LICENSE.txt": asset(
    "https://raw.githubusercontent.com/xinntao/Real-ESRGAN/a4abfb2979a7bbff3f69f58f58ae324608821e27/LICENSE",
    1519,
    "4a699ec4863d96a91fc265948a0c90033f7e8735d515524dcf3444736406e0c2",
  ),
  "onnxruntime-gpu-LICENSE.txt": asset(
    ms + "LICENSE",
    1073,
    "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c",
  ),
  "onnxruntime-gpu-ThirdPartyNotices.txt": asset(
    ms + "ThirdPartyNotices.txt",
    326866,
    "e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc",
  ),
  "gpu-1.22.0.mjs": asset(
    gpu + "ort.webgpu.bundle.min.mjs",
    400898,
    "a690203281cbeafa25b72ae30e56848eee22dc8d881d8745d1b3353b0f5f4b87",
  ),
  "ort-wasm-simd-threaded.jsep.wasm": asset(
    gpu + "ort-wasm-simd-threaded.jsep.wasm",
    21872216,
    "b45970d0632383a057c27ca5b660b216f8e00c17cf8db9f6207b5e4abc839368",
  ),
  "birefnet_lite_768_fp16w.onnx": asset(
    biref + "birefnet_lite_768_fp16w.onnx",
    104329641,
    "120ac2a3a0830a7156b5a3074d07000e0220def3b9ca68d55626b6c90a5e9b61",
  ),
  "birefnet_lite_512_fp16w.onnx": asset(
    biref + "birefnet_lite_512_fp16w.onnx",
    101066931,
    "20e3fb3e7bbb75e0b4f152759413a6ab19a599a1c2e1db7ce7741792eaf639fb",
  ),
  "yolox_x.onnx": asset(
    yolo + "yolox_x.onnx",
    396142663,
    "c892d7aaf1c4746d8a4d675bec669a4db4f434b4ee1efb654bc9b353379c7c55",
  ),
  "yolox_m.onnx": asset(
    yolo + "yolox_m.onnx",
    101259744,
    "21ff6cfdeb53b013bac2249599e55f00bff3cfdfdab37ed7a4620818c1d15b3f",
  ),
  "RealESRGAN_x4plus.onnx": asset(
    real + "RealESRGAN_x4plus.onnx",
    33732421,
    "249541812cd304f157c230e5019e2710c3ae91204e7f5bb292cd792b4a44cd0d",
  ),
  "realesr-general-x4v3.onnx": asset(
    real + "realesr-general-x4v3.onnx",
    2452487,
    "2320f29a244ab02758a81283d627d9d86f4f7621da18f3ff51f48ceff4856a8a",
  ),
};
const notices = `MunchKit Vision Max · v1

This offline pack contains third-party models and runtimes under their original
licenses. File names, exact revisions, sizes and SHA-256 are in sources.json.

BiRefNet_lite by Peng Zheng et al., Bilateral Reference for High-Resolution
Dichotomous Image Segmentation, CAAI AIR 2024, https://arxiv.org/abs/2401.03407
Unchanged 512 and 768 browser exports by clevr.tools, MIT. See LICENSE and NOTICE.

YOLOX-X and YOLOX-M by Megvii, Inc. and affiliates. Unmodified official ONNX
weights for 80 COCO categories. Apache License 2.0. See YOLOX-LICENSE.txt.
https://github.com/Megvii-BaseDetection/YOLOX

Real-ESRGAN by Xintao Wang et al. https://github.com/xinntao/Real-ESRGAN
Unchanged float16 weight exports by julienkay. See Real-ESRGAN-LICENSE.txt.
https://huggingface.co/julienkay/Real-ESRGAN-onnx

ONNX Runtime Web 1.22.0, Microsoft. MIT, see the GPU license and notices.
The bundled GPU JavaScript has been converted for a classic worker by esbuild.
It uses the bundled module only, with external imports and URL resolution
disabled. The associated GPU WebAssembly is unmodified.

MunchKit-Vision.pack is the complete original compact ZIP with the CPU runtime,
its notices, all three compact models, original source URLs and their licenses.
`;

const sha = () => createHash("sha256");
const digest = (b) => sha().update(b).digest("hex");
const gpuJS = "gpu.worker.js";
const block = 8 * 1024 ** 2;
const pins = new URL("../src/vision/max.json", import.meta.url);
async function runtime(bytes) {
  if (version !== "0.28.2") throw Error("Use the pinned version of esbuild.");
  // Blob workers have no relative base URL. The application supplies both
  // binaries directly. Never let the runtime import or fetch a second module.
  const s = bytes
    .toString()
    .replaceAll(
      'new URL("ort-wasm-simd-threaded.jsep.wasm",import.meta.url).href',
      '"ort-wasm-simd-threaded.jsep.wasm"',
    )
    .replace("if(!e&&!t&&Aa&&Ue&&Gn(Ue))", "if(!e&&!t&&Aa)")
    .replace(
      "import(/*webpackIgnore:true*/e)",
      'Promise.reject(Error("No external modules"))',
    );
  const { code } = await transform(s, {
    format: "iife",
    globalName: "MunchVisionORT",
    minify: true,
    legalComments: "inline",
    target: "es2022",
    define: { "import.meta.url": "self.location.href" },
  });
  if (/\b(?:import|eval)\s*\(|new Function\b/.test(code))
    throw Error("Unexpected runtime loader.");
  return Buffer.from(code);
}
async function* upstream(dir, name, record) {
  if (dir) yield* createReadStream(join(dir, name));
  else {
    const res = await fetch(record.url, {
      signal: AbortSignal.timeout(600000),
    });
    if (!res.ok)
      throw Error("Could not download " + name + " (" + res.status + ")");
    yield* res.body;
  }
}

// Use uncompressed ZIP entries so the offline browser can address a single
// model by slice. Disk usage is deliberate. No 740 MiB unzip in the UI.
async function build(dir, path) {
  const compact = readFileSync(
    new URL("../docs/" + PACK_NAME, import.meta.url),
  );
  if (compact.length !== PACK_SIZE || digest(compact) !== PACK_HASH)
    throw Error("Invalid compact pack");
  const entries = {};
  const fd = openSync(path, "wx");
  let offset = 0;
  try {
    const zip = new Zip((error, bytes) => {
      if (error) throw error;
      let n = 0;
      while (n < bytes.length) n += writeSync(fd, bytes, n, bytes.length - n);
      offset += bytes.length;
    });
    async function add(name, source, record, index = false) {
      const file = new ZipPassThrough(name);
      file.mtime = new Date(2000, 0, 1);
      zip.add(file);
      file.push(new Uint8Array(), false);
      const start = offset,
        hash = sha();
      for await (const bytes of source) {
        hash.update(bytes);
        file.push(bytes, false);
      }
      const size = offset - start,
        sha256 = hash.digest("hex");
      file.push(new Uint8Array(), true);
      if (record && (record.size !== size || record.sha256 !== sha256))
        throw Error("Unexpected upstream file: " + name);
      if (index) entries[name] = { start, size, sha256 };
    }
    await add("README.txt", [Buffer.from(notices)]);
    await add("sources.json", [
      Buffer.from(
        JSON.stringify(
          {
            ...assets,
            [PACK_NAME]: {
              path: "docs/" + PACK_NAME,
              size: PACK_SIZE,
              sha256: PACK_HASH,
            },
          },
          null,
          2,
        ) + "\n",
      ),
    ]);
    await add("YOLOX-LICENSE.txt", [
      unzipSync(compact, { filter: (x) => x.name === "YOLOX-LICENSE.txt" })[
        "YOLOX-LICENSE.txt"
      ],
    ]);
    await add(PACK_NAME, [compact], null, true);
    for (const [name, record] of Object.entries(assets)) {
      const input = upstream(dir, name, record);
      if (name.endsWith(".mjs")) {
        const parts = [];
        for await (const bytes of input) parts.push(bytes);
        const source = Buffer.concat(parts);
        if (source.length !== record.size || digest(source) !== record.sha256)
          throw Error("Unexpected GPU module");
        await add(gpuJS, [await runtime(source)], null, true);
      } else await add(name, input, record, /\.(onnx|wasm)$/.test(name));
    }
    zip.end();
  } finally {
    closeSync(fd);
  }
  return entries;
}

// Root commitment is SHA-256 of the ordered 32-byte SHA-256 chunk hashes.
// Also publish the standard file SHA-256 for independent verification.
async function inspect(file) {
  const full = sha(),
    pieces = sha();
  let size = 0;
  for await (const bytes of createReadStream(file, { highWaterMark: block })) {
    if (size % block) throw Error("Unexpected short block.");
    size += bytes.length;
    full.update(bytes);
    pieces.update(sha().update(bytes).digest());
  }
  return {
    size,
    block,
    root: pieces.digest("hex"),
    sha256: full.digest("hex"),
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values: v } = parseArgs({
    options: {
      assets: { type: "string" },
      fetch: { type: "boolean" },
      out: { type: "string" },
      candidate: { type: "boolean" },
    },
  });
  if (!v.out || (v.fetch && v.assets))
    throw Error("Specify --out PATH and optionally --fetch or --assets DIR.");
  const buildRequested = v.fetch || v.assets;
  const entries = buildRequested ? await build(v.assets, v.out) : undefined;
  const summary = await inspect(v.out);
  const value = { ...summary, entries };
  if (v.candidate && buildRequested)
    writeFileSync(v.out + ".json", JSON.stringify(value, null, 2) + "\n", {
      flag: "wx",
    });
  else {
    const expected = JSON.parse(readFileSync(pins, "utf8"));
    if (!entries) delete expected.entries;
    if (JSON.stringify(value) !== JSON.stringify(expected))
      throw Error("Vision Max pin mismatch.");
  }
  console.log("Vision Max", summary.size, "bytes", summary.sha256);
}
