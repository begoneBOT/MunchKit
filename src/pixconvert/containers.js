import { gunzipSync } from "fflate";
import { from64 } from "../bench/crypto.js";
import { limitImage } from "./tiff.js";

// A fresh worker per file lets cancellation release large WASM heaps immediately.
export async function openContainer(file, format, signal) {
  if (file.size > 96 * 1024 ** 2)
    throw Error("Use HEIC or TIFF files up to 96 MiB each.");
  if (signal.aborted) throw Error("Canceled.");
  const embedded = document.getElementById("pack-containers");
  if (embedded?.type !== "application/octet-stream")
    throw Error("This copy is missing its HEIC and TIFF decoder.");
  const bytes = await file.arrayBuffer();
  if (signal.aborted) throw Error("Canceled.");
  const script = gunzipSync(from64(embedded.textContent));
  const url = URL.createObjectURL(
    new Blob([script], { type: "text/javascript" }),
  );
  let worker, timer, abort;
  try {
    worker = new Worker(url);
    const { width, height, data } = await new Promise((resolve, reject) => {
      abort = () => reject(Error("Canceled."));
      signal.addEventListener("abort", abort, { once: true });
      timer = setTimeout(
        () => reject(Error("Decoding took too long. Use a smaller image.")),
        45000,
      );
      worker.onerror = () =>
        reject(Error("Could not run the local image decoder."));
      worker.onmessage = ({ data }) =>
        data.error ? reject(Error(data.error)) : resolve(data);
      worker.postMessage({ bytes, format }, [bytes]);
    });
    limitImage(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error("Could not open this image. Try a smaller file.");
    ctx.putImageData(new ImageData(data, width, height), 0, 0);
    canvas.close = () => {
      canvas.width = 0;
    };
    return canvas;
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
    worker?.terminate();
    URL.revokeObjectURL(url);
  }
}
