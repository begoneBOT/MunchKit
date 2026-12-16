import manifest from "./max.json" with { type: "json" };
import * as small from "./pin.js";
import { verifiedBytes } from "../packs.js";

export const MAX_NAME = "MunchKit-Vision-Max.pack";
export const MAX_URL =
  "https://github.com/begoneBOT/MunchKit/releases/download/vision-max-v1/" +
  MAX_NAME;
export const MAX_SIZE = manifest.size;
export function maxLink(parent) {
  const link = document.createElement("a");
  link.className = "mk-pack-link";
  link.href = MAX_URL;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  link.textContent =
    "Download Vision Max · " + Math.round(manifest.size / 1024 ** 2) + " MiB";
  parent.append(link);
  return link;
}

// Both local profiles have the same inputs and output formats, apart from
// enlargement factor. "Quick" always selects the original compact models.
const plans = {
  cutout: [
    ["BiRefNet Lite", "birefnet_lite_768_fp16w.onnx", 768],
    ["BiRefNet Lite", "birefnet_lite_512_fp16w.onnx", 512],
    ["U²-Netp", "u2netp.onnx", 320],
  ],
  detect: [
    ["YOLOX-X", "yolox_x.onnx", 640],
    ["YOLOX-M", "yolox_m.onnx", 640],
    ["YOLOX-Nano", "yolox_nano.onnx", 416],
  ],
  upscale: [
    ["Real-ESRGAN x4plus", "RealESRGAN_x4plus.onnx", 4],
    ["Real-ESRGAN General", "realesr-general-x4v3.onnx", 4],
    ["ESPCN", "super-resolution-10.onnx", 3],
  ],
};
export function profile(kind, level = 2) {
  if (!Object.hasOwn(plans, kind) || ![0, 1, 2].includes(level))
    throw Error("Invalid model input.");
  const [name, filename, dimension] = plans[kind][level];
  const scale = kind === "upscale";
  return {
    name,
    filename,
    kind,
    level,
    max: level !== 2,
    size: scale ? undefined : dimension,
    factor: scale ? dimension : 1,
  };
}

const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
const digest = (bytes) => crypto.subtle.digest("SHA-256", bytes);

// Hash each slice separately. digest() copies its input, so digesting a whole
// Max pack at once could briefly consume more than a gigabyte in a tab.
export async function checkChunks(
  file,
  { size, root, block },
  progress,
  active = () => true,
) {
  if (file.size !== size) throw Error("Vision Max size mismatch.");
  if (!globalThis.crypto?.subtle)
    throw Error("Open this file in a browser with Web Crypto.");
  const chunks = Math.ceil(size / block);
  const hashes = new Uint8Array(chunks * 32);
  for (let i = 0; i < chunks; i++) {
    if (!active()) throw Error("Check canceled.");
    const data = await file.slice(i * block, (i + 1) * block).arrayBuffer();
    hashes.set(new Uint8Array(await digest(data)), 32 * i);
    progress?.(i + 1, chunks);
  }
  if (hex(await digest(hashes)) !== root)
    throw Error(
      "This Vision Max pack did not pass verification. Download a fresh copy.",
    );
}
export async function openMax(file, progress, active) {
  await checkChunks(file, manifest, progress, active);
  // All ranges come from the trusted HTML, never from the selected file.
  const slice = (name) => {
    const { start, size } = manifest.entries[name];
    return file.slice(start, start + size);
  };
  const pin = (name) =>
    verifiedBytes(slice(name), {
      PACK_NAME: name,
      PACK_SIZE: manifest.entries[name].size,
      PACK_HASH: manifest.entries[name].sha256,
    });
  const compact = await verifiedBytes(slice(small.PACK_NAME), small);
  const script = await pin("gpu.worker.js");
  const wasm = await pin("ort-wasm-simd-threaded.jsep.wasm");
  return { compact, script, wasm, slice };
}
