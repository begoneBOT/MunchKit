import * as pin from "./pin.js";
import { verifiedBytes } from "../packs.js";
import { gunzipSync, unzipSync } from "fflate";

// This function runs in a local dedicated worker. Keep it self-contained.
// Only grayscale samples, language names and layout mode cross that boundary.
function workerProgram(createEngine) {
  let engine, api;
  self.onmessage = async ({ data }) => {
    try {
      if (data.wasm) {
        engine = await createEngine({
          wasmBinary: data.wasm,
          printErr: () => {},
          TesseractProgress: (n) => self.postMessage({ progress: n }),
        });
        for (const [lang, model] of Object.entries(data.models)) {
          engine.FS.writeFile(lang + ".traineddata", model);
        }
        api = new engine.TessBaseAPI();
        if (api.Init(".", data.language, 1) !== 0) throw Error();
        api.SetPageSegMode(data.layout);
        self.postMessage({ ready: true });
        return;
      }
      const { gray, width, height } = data;
      const ptr = engine._malloc(gray.length);
      if (!ptr) throw Error();
      try {
        engine.HEAPU8.set(gray, ptr);
        api.SetImage(ptr, width, height, 1, width);
        api.SetSourceResolution(300);
        const text = api.GetUTF8Text().trim();
        self.postMessage({ text, confidence: api.MeanTextConf() });
      } finally {
        api.Clear();
        engine._free(ptr);
      }
    } catch {
      self.postMessage({
        error: data.wasm
          ? "Could not start the offline OCR engine. Use a browser with WebAssembly enabled."
          : "Recognition failed. Try a smaller or clearer page.",
      });
    }
  };
}

function launch(verified, language, layout, onProgress) {
  if (
    !["eng", "hin", "eng+hin"].includes(language) ||
    ![3, 6, 11].includes(layout)
  )
    throw Error("Choose an OCR language and layout.");
  const files = unzipSync(verified);
  const source = new Blob(
    [
      files["tesseract-core-lstm.js"],
      "\n;(",
      workerProgram.toString(),
      ")(TesseractCore);",
    ],
    { type: "text/javascript" },
  );
  const wasm = files["tesseract-core-lstm.wasm"];
  const models = Object.fromEntries(
    language
      .split("+")
      .map((lang) => [lang, gunzipSync(files[lang + ".traineddata.gz"])]),
  );
  const url = URL.createObjectURL(source);
  let worker;
  try {
    worker = new Worker(url);
  } catch {
    URL.revokeObjectURL(url);
    throw Error("Your browser blocked the local OCR worker.");
  }
  let pending,
    closed = false;
  function complete(data, error) {
    if (!pending) return;
    clearTimeout(pending.timer);
    const request = pending;
    pending = null;
    if (error) request.reject(Error(error));
    else request.resolve(data);
  }
  worker.onmessage = ({ data }) => {
    if (typeof data.progress === "number") onProgress?.(data.progress);
    else complete(data, data.error);
  };
  worker.onerror = () =>
    complete(
      null,
      "The OCR engine stopped. Try a smaller image or restart your browser.",
    );
  worker.onmessageerror = () =>
    complete(null, "The OCR worker could not return this page.");
  function request(message, buffers) {
    if (closed || pending) throw Error("OCR is unavailable.");
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => complete(null, "Recognition timed out. Try a smaller image."),
        90000,
      );
      pending = { resolve, reject, timer };
      try {
        worker.postMessage(message, buffers);
      } catch {
        complete(null, "Could not pass the page to the OCR worker.");
      }
    });
  }
  return {
    init: () =>
      request({ wasm, models, language, layout }, [
        wasm.buffer,
        ...Object.values(models).map((x) => x.buffer),
      ]),
    recognize: (page) => request(page, [page.gray.buffer]),
    stop() {
      if (closed) return;
      closed = true;
      worker.terminate();
      URL.revokeObjectURL(url);
      complete(null, "Recognition stopped.");
    },
  };
}

// No code, XML, archive metadata or compressed bytes are parsed until the
// complete selected file matches both constants bundled in the application.
export async function verifyPack(file) {
  const bytes = await verifiedBytes(file, pin);
  return (lang, layout, progress) => launch(bytes, lang, layout, progress);
}
