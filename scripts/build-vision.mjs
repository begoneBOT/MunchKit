import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { zipSync } from "fflate";
import { PACK_NAME, PACK_SIZE, PACK_HASH } from "../src/vision/pin.js";

// The ordinary build only checks the checked-in pack. To deliberately
// regenerate, pass --fetch, or --assets <directory containing the files below>.
// Never trust the current contents of an asset URL without checking its hash.
export const assets = {
  "onnxruntime-LICENSE.txt": {
    url: "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/LICENSE",
    size: 1073,
    sha256: "2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c",
  },
  "onnxruntime-ThirdPartyNotices.txt": {
    url: "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.31.1/ThirdPartyNotices.txt",
    size: 338088,
    sha256: "143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3",
  },
  "YOLOX-LICENSE.txt": {
    url: "https://raw.githubusercontent.com/Megvii-BaseDetection/YOLOX/0.1.1rc0/LICENSE",
    size: 11352,
    sha256: "577c03d505ec80f667ebf96ebd0cc4f6825c817ca1088ee348c48aaabd51bd92",
  },
  "U2Net-LICENSE.txt": {
    url: "https://raw.githubusercontent.com/xuebinqin/U-2-Net/ac7e1c817ecab7c7dff5ce6b1abba61cd213ff29/LICENSE",
    size: 11357,
    sha256: "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4",
  },
  "rembg-LICENSE.txt": {
    url: "https://raw.githubusercontent.com/danielgatis/rembg/5f6a98c372937bdaf8097b1a2dcf8de3c6f3fbd4/LICENSE.txt",
    size: 1069,
    sha256: "90a3215072968fd304669c5389f04f1274a587abdd0507d99dead0f5511f8999",
  },
  "ort.wasm.bundle.min.mjs": {
    url: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.wasm.bundle.min.mjs",
    size: 77024,
    sha256: "51bd7168175767324ab0acfcfc4ca94a096a3826e3ebac9ccc4f195eb865f8dd",
  },
  "ort-wasm-simd-threaded.wasm": {
    url: "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.wasm",
    size: 14848852,
    sha256: "4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d",
  },
  "u2netp.onnx": {
    url: "https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx",
    size: 4574861,
    sha256: "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8",
  },
  "super-resolution-10.onnx": {
    url: "https://huggingface.co/onnxmodelzoo/super-resolution-10/resolve/395472c4b6b92f788357237983d83fd913cfe7e3/super-resolution-10.onnx",
    size: 240078,
    sha256: "85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e",
  },
  "yolox_nano.onnx": {
    url: "https://github.com/Megvii-BaseDetection/YOLOX/releases/download/0.1.1rc0/yolox_nano.onnx",
    size: 3659407,
    sha256: "c789161ed43c8269fcd4e67c67eeeb4e80c622da2eb296a20bc6007bd18a0b7d",
  },
};

const notices = `MunchKit Vision
Run on CPU using the WASM backend of ONNX Runtime Web 1.31.1.
Copyright Microsoft Corporation, MIT license. See the runtime license and notices.
The JS bundle was converted to a standalone classic worker using esbuild 0.28.2.
Its unused external module loader is disabled. The WASM file is unmodified.

U²-Netp (U²-Net portable) by Xuebin Qin et al. for salient object detection.
https://github.com/xuebinqin/U-2-Net
Apache License 2.0. Unmodified ONNX release supplied by rembg v0.0.0.
https://github.com/danielgatis/rembg
See also rembg-LICENSE.txt (MIT, Daniel Gatis).

YOLOX-Nano by Megvii, Inc. and affiliates. Trained on COCO object categories.
https://github.com/Megvii-BaseDetection/YOLOX
Apache License 2.0. Unmodified official ONNX release 0.1.1rc0.

ESPCN 3× (luminance) Super Resolution from the ONNX Model Zoo, opset 10.
https://huggingface.co/onnxmodelzoo/super-resolution-10
Unmodified model, Apache License 2.0. License text in YOLOX-LICENSE.txt.

The SHA-256 digest of every upstream file and its source URL are in sources.json.
`;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export function checkAsset(name, bytes) {
  const record = assets[name];
  if (bytes.length !== record.size || sha(bytes) !== record.sha256)
    throw Error("Unexpected vision component: " + name);
}
// A single classic worker also works from file: where nested module/blob
// imports can fail. The local binary is supplied through ort.env.wasmBinary.
async function classicRuntime(bytes) {
  const { transform, version } = await import("esbuild");
  if (version !== "0.28.2") throw Error("Rebuild with esbuild 0.28.2.");
  const input = Buffer.from(bytes)
    .toString("utf8")
    .replace(
      "import(/*webpackIgnore:true*/ /*@vite-ignore*/r)",
      'Promise.reject(Error("External module loading is disabled."))',
    );
  const { code } = await transform(input, {
    format: "iife",
    globalName: "MunchVisionORT",
    target: "es2022",
    define: { "import.meta.url": "self.location.href" },
    minify: true,
    legalComments: "inline",
  });
  if (/\b(?:import|eval)\s*\(|new Function\b/.test(code))
    throw Error("Unexpected script loading in runtime.");
  return Buffer.from(code);
}
async function createPack(dir) {
  const files = {
    "NOTICE.txt": Buffer.from(notices),
    "sources.json": Buffer.from(JSON.stringify(assets, null, 2) + "\n"),
  };
  for (const [name, { url }] of Object.entries(assets)) {
    let bytes;
    if (dir) bytes = readFileSync(join(dir, name));
    else {
      const response = await fetch(url, { signal: AbortSignal.timeout(90000) });
      if (!response.ok)
        throw Error(
          "Download failed for " + name + " (" + response.status + ")",
        );
      bytes = new Uint8Array(await response.arrayBuffer());
    }
    checkAsset(name, bytes);
    if (name === "ort.wasm.bundle.min.mjs")
      files["ort.worker.js"] = await classicRuntime(bytes);
    else files[name] = bytes;
  }
  return zipSync(files, { mtime: new Date(2000, 0, 1), level: 8 });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: {
      assets: { type: "string" },
      fetch: { type: "boolean" },
      out: { type: "string", default: join("docs", PACK_NAME) },
    },
  });
  if (values.assets && values.fetch)
    throw Error("Choose either --assets or --fetch.");
  const build = values.fetch || values.assets;
  const bytes = build
    ? await createPack(values.assets)
    : readFileSync(values.out);
  const digest = sha(bytes);
  console.log(PACK_NAME, bytes.length, "bytes", digest);
  if (bytes.length !== PACK_SIZE || digest !== PACK_HASH)
    throw Error(
      "Unexpected vision pack. Confirm approved assets and pin before rebuilding.",
    );
  if (build) writeFileSync(values.out, bytes);
}
