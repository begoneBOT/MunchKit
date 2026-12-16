// Only the build's bundled, fixed dependencies may be imported as code.
// User input is never used here or placed in a script or worker URL.
import { gunzipSync } from "fflate";
import { from64 } from "./crypto.js";
const modules = new Map();
function moduleURL(name) {
  const el = document.getElementById("pack-" + name);
  if (!el || el.type !== "application/octet-stream")
    throw Error("Offline module is missing. Save a new copy of MunchKit.");
  return URL.createObjectURL(
    new Blob([gunzipSync(from64(el.textContent))], { type: "text/javascript" }),
  );
}
export function mediaWorker() {
  const url = moduleURL("media");
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function load(name) {
  const url = moduleURL(name);
  try {
    return await import(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
export function library(name) {
  if (!["pdf", "mp3", "qr", "gif"].includes(name))
    throw Error("Unknown module.");
  if (!modules.has(name))
    modules.set(
      name,
      load(name).catch((e) => {
        modules.delete(name);
        throw e;
      }),
    );
  return modules.get(name);
}
export async function openPDF(file, password) {
  if (!file || !file.size || file.size > 16 * 1024 ** 2)
    throw Error("Use a nonempty PDF up to 16 MiB.");
  const pdf = await library("pdf");
  // Pass a dedicated port directly. The default URL wrapper uses a cross-origin
  // nested import from file: in WebKit, which can fall back to the main thread.
  const data = new Uint8Array(await file.arrayBuffer());
  const url = moduleURL("pdf-worker");
  let port, worker, task, timer;
  let closing;
  const close = () =>
    (closing ??= (async () => {
      try {
        await task?.destroy();
      } finally {
        worker?.destroy();
        port?.terminate();
        URL.revokeObjectURL(url);
      }
    })());
  try {
    port = new Worker(url);
    worker = new pdf.PDFWorker({ port, verbosity: 0 });
    const failed = new Promise((_, reject) => {
      port.addEventListener(
        "error",
        () => reject(Error("PDF engine could not start.")),
        { once: true },
      );
      timer = setTimeout(
        () => reject(Error("PDF took too long to open.")),
        30000,
      );
    });
    task = pdf.getDocument({
      data,
      worker,
      password,
      useWorkerFetch: false,
      useWasm: false,
      useSystemFonts: true,
      isEvalSupported: false,
      enableXfa: false,
      maxImageSize: 32000000,
      verbosity: 0,
    });
    const doc = await Promise.race([task.promise, failed]);
    doc.destroy = close;
    return doc;
  } catch (err) {
    if (!port || !worker) await close().catch(() => {});
    else {
      worker.destroy();
      port.terminate();
      URL.revokeObjectURL(url);
    }
    if (err.name === "PasswordException")
      throw Error("This file requires a valid PDF password.");
    throw Error(
      "Could not open this PDF. Try another file or an updated browser.",
    );
  } finally {
    clearTimeout(timer);
  }
}

export function gifWorker() {
  const url = moduleURL("frames");
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}
