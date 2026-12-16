import * as pin from "./pin.js";
import { verifiedBytes } from "../packs.js";
import { unzipSync } from "fflate";
import { SIDE, MASK } from "./inference.js";
import { checkDimensions, enhanceTiles } from "./upscale.js";

// This function runs inside a short-lived classic worker, alongside the
// authenticated ORT module. No external imports or WASM fetches are needed.
function workerBody(ort, upscale) {
  self.onmessage = async ({ data }) => {
    try {
      const { wasm, model, input, size } = data;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmBinary = wasm;
      ort.env.logLevel = "error";
      const session = await ort.InferenceSession.create(model, {
        executionProviders: ["wasm"],
        logSeverityLevel: 3,
      });
      let values;
      if (!size) {
        values = await upscale(ort, session, data, (done, total) =>
          self.postMessage({ done, total }),
        );
      } else {
        const feeds = {
          [session.inputNames[0]]: new ort.Tensor("float32", input, [
            1,
            3,
            size,
            size,
          ]),
        };
        const output = session.outputNames[0];
        const result = await session.run(feeds, [output]);
        values = result[output].data.slice();
      }
      await session.release();
      self.postMessage({ values }, [values.buffer]);
    } catch {
      self.postMessage({
        failure:
          "Local inference could not run. Use a current browser with WebAssembly SIMD support.",
      });
    }
  };
}

function start(verified, mode, { input, size, width, height }, progress) {
  const detect = mode === "detect",
    scale = mode === "upscale";
  if (scale) checkDimensions(width, height);
  if (
    scale
      ? size !== undefined || input.length !== width * height
      : (!detect && mode !== "cutout") ||
        size !== (detect ? SIDE : MASK) ||
        input.length !== size * size * 3
  )
    throw Error("Invalid model input.");
  const filename = scale
    ? "super-resolution-10.onnx"
    : detect
      ? "yolox_nano.onnx"
      : "u2netp.onnx";
  const expected = scale
    ? width * height * 9
    : detect
      ? 3549 * 85
      : MASK * MASK;
  const entries = unzipSync(verified, {
    filter: ({ name }) =>
      name === filename ||
      name === "ort.worker.js" ||
      name === "ort-wasm-simd-threaded.wasm",
  });
  const wasm = entries["ort-wasm-simd-threaded.wasm"],
    model = entries[filename];
  const source = URL.createObjectURL(
    new Blob(
      [
        entries["ort.worker.js"],
        "\n;(",
        workerBody.toString(),
        ")(MunchVisionORT,",
        enhanceTiles.toString(),
        ");",
      ],
      { type: "text/javascript" },
    ),
  );
  let worker, timer, stop;
  function cleanup() {
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(source);
  }
  const output = new Promise((resolve, reject) => {
    stop = () => reject(Error("Analysis stopped."));
    timer = setTimeout(() => reject(Error("Local analysis timed out.")), 90000);
    worker = new Worker(source);
    worker.onerror = () =>
      reject(Error("Could not open the local vision worker."));
    worker.onmessageerror = () =>
      reject(Error("Could not read the analysis results."));
    worker.onmessage = ({ data }) => {
      if (data.failure) reject(Error(data.failure));
      else if (data.done) progress?.(data.done, data.total);
      else if (data.values?.length !== expected)
        reject(Error("Unexpected model output."));
      else resolve(data.values);
    };
    worker.postMessage({ wasm, model, input, size, width, height }, [
      wasm.buffer,
      model.buffer,
      input.buffer,
    ]);
  }).finally(cleanup);
  return { output, stop };
}

export async function verifyVision(file) {
  const bytes = await verifiedBytes(file, pin);
  return (mode, image, progress) => start(bytes, mode, image, progress);
}
