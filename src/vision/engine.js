import * as pin from "./pin.js";
import { verifiedBytes } from "../packs.js";
import { unzipSync } from "fflate";
import {
  boxes,
  combineDetections,
  detectionCount,
  placeDetections,
  prepare,
  scanWindows,
} from "./inference.js";
import { checkDimensions, enhanceTiles } from "./upscale.js";
import { enhanceRGB } from "./detail.js";
import { fitSource, refineMatte } from "./refine.js";
import { openMax, MAX_SIZE, profile } from "./max-pack.js";

// Serialized alongside the authenticated runtime in a disposable, local worker.
// The model stays a file slice until this worker is ready to run.
function workerBody(ort, upscale, correct) {
  self.onmessage = async ({ data }) => {
    let session;
    try {
      const { wasm, input, size, gpu, cutout, model } = data;
      if (gpu) {
        const adapter = await self.navigator.gpu?.requestAdapter();
        if (!adapter || adapter.info?.isFallbackAdapter) throw Error("No GPU.");
      }
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
      ort.env.wasm.wasmBinary = wasm;
      ort.env.logLevel = "error";
      session = await ort.InferenceSession.create(model, {
        executionProviders: [gpu ? "webgpu" : "wasm"],
        logSeverityLevel: 3,
        ...(data.max && !gpu
          ? { enableCpuMemArena: false, enableMemPattern: false }
          : {}),
      });
      self.postMessage({ ready: true });
      let values;
      if (!size) {
        values = await upscale(ort, session, data, (done, total) =>
          self.postMessage({ done, total }),
        );
      } else {
        let view = input;
        const output = session.outputNames[0];
        for (let i = 0; i <= data.extra; i++) {
          const tensor = new ort.Tensor("float32", view, [1, 3, size, size]);
          const result = await session.run(
            { [session.inputNames[0]]: tensor },
            [output],
          );
          values = result[output].data.slice();
          tensor.dispose?.();
          result[output].dispose?.();
          if (!values.every(Number.isFinite))
            throw Error("Invalid model output.");
          if (i === data.extra) break;
          // Keep a single model session. Request one view at a time, sending
          // the previous prediction back before allocating the next input.
          const next = new Promise((resolve) => {
            self.onmessage = (event) => resolve(event.data);
          });
          self.postMessage({ view: i, values }, [values.buffer]);
          view = await next;
        }
        // BiRefNet emits logits, whereas the compact model emits probabilities.
        if (cutout && data.max)
          for (let i = 0; i < values.length; i++)
            values[i] = 1 / (1 + Math.exp(-values[i]));
      }
      await session.release();
      if (correct)
        correct(values, input, size || data.width, data.height, data.factor);
      self.postMessage({ values }, [values.buffer]);
    } catch {
      self.postMessage({ failure: true });
    }
  };
}

function start(
  pack,
  kind,
  image,
  progress,
  { level = 2, cpu = false, scan } = {},
) {
  const spec = profile(kind, level);
  const { size, width, height, input } = image;
  const scale = kind === "upscale",
    detect = kind === "detect";
  const factor = image.factor ?? spec.factor;
  const regions = detect && spec.max && scan ? scanWindows(width, height) : [];
  if (scale) {
    if (spec.max ? ![2, 4].includes(factor) : factor !== 3)
      throw Error("Invalid enlargement scale.");
    checkDimensions(width, height, factor);
  }
  if (
    (spec.max && !pack.slice) ||
    size !== spec.size ||
    input.length !==
      (scale ? width * height * (spec.max ? 4 : 1) : 3 * size * size)
  )
    throw Error("Invalid model input.");
  const expected = scale
    ? width * height * (spec.max ? 3 * factor * factor : 9)
    : detect
      ? detectionCount(size) * 85
      : size * size;
  const { filename } = spec;
  let timer,
    worker,
    source,
    stop,
    stopped = false;
  const cleanup = () => {
    clearTimeout(timer);
    worker?.terminate();
    if (source) URL.revokeObjectURL(source);
    worker = source = null;
  };
  const output = new Promise((resolve, reject) => {
    stop = () => {
      stopped = true;
      cleanup();
      reject(Error("Analysis stopped."));
    };
    async function run(gpu) {
      if (stopped) return;
      let instance;
      const failed = () => {
        if (worker !== instance || stopped) return;
        cleanup();
        if (gpu) {
          progress?.(0, 0, "retry");
          run(false);
        } else
          reject(
            Error(
              "The model could not finish on this device. Close other tabs or choose a lighter quality setting.",
            ),
          );
      };
      const resetTimer = () => {
        clearTimeout(timer);
        timer = setTimeout(failed, spec.max ? 240000 : 90000);
      };
      try {
        const entries = gpu
          ? null
          : unzipSync(pack.compact, {
              filter: ({ name }) =>
                name === "ort.worker.js" ||
                name === "ort-wasm-simd-threaded.wasm" ||
                name === filename,
            });
        const wasm = gpu ? pack.wasm : entries["ort-wasm-simd-threaded.wasm"];
        // WebKit can verify a local file here but fail to read its slices in a
        // worker. Read only the chosen model asynchronously, then transfer its
        // buffer without copying it. A GPU retry gets a fresh transfer.
        let model;
        if (spec.max) {
          try {
            model = new Uint8Array(await pack.slice(filename).arrayBuffer());
          } catch {
            if (!stopped)
              reject(
                Error(
                  "The vision pack is no longer readable. Choose Forget pack and select the file again.",
                ),
              );
            return;
          }
          if (stopped) return;
        } else model = entries[filename];
        source = URL.createObjectURL(
          new Blob(
            [
              gpu ? pack.script : entries["ort.worker.js"],
              "\n;(",
              workerBody.toString(),
              ")(MunchVisionORT,",
              (spec.max ? enhanceRGB : enhanceTiles).toString(),
              ",",
              !spec.max || detect
                ? "null"
                : (scale ? fitSource : refineMatte).toString(),
              ");",
            ],
            { type: "text/javascript" },
          ),
        );
        instance = worker = new Worker(source);
        worker.onerror = worker.onmessageerror = failed;
        let index = 0;
        const predictions = [];
        worker.onmessage = ({ data }) => {
          if (worker !== instance || stopped) return;
          if (data.failure) return failed();
          if (data.ready || data.done) {
            resetTimer();
            progress?.(data.done || 0, data.total || 0, gpu ? "GPU" : "CPU");
          } else if (data.values?.length !== expected) failed();
          else if (!detect) resolve(data.values);
          else {
            const region = regions[index - 1];
            const found = boxes(
              data.values,
              region?.width ?? width,
              region?.height ?? height,
              size,
            );
            predictions.push(...placeDetections(found, region, width, height));
            if (index === regions.length) {
              resolve(
                regions.length ? combineDetections(predictions, true) : found,
              );
              return;
            }
            if (data.view !== index) return failed();
            try {
              const next = prepare(scan, true, size, regions[index++]).input;
              resetTimer();
              progress?.(index, regions.length + 1, gpu ? "GPU" : "CPU");
              worker.postMessage(next, [next.buffer]);
            } catch (e) {
              reject(e);
            }
          }
        };
        resetTimer();
        // Retain input for a possible GPU retry. Never detach cached runtime bytes.
        worker.postMessage(
          {
            wasm,
            model,
            ...image,
            extra: regions.length,
            gpu,
            cutout: kind === "cutout",
            max: spec.max,
          },
          spec.max ? [model.buffer] : [],
        );
      } catch (e) {
        cleanup();
        if (gpu) run(false);
        else reject(e);
      }
    }
    run(Boolean(spec.max && !cpu && globalThis.navigator?.gpu));
  }).finally(cleanup);
  return { output, stop };
}

export async function verifyVision(file, progress, active) {
  const max = file?.size === MAX_SIZE;
  if (
    !max &&
    file?.size !== pin.PACK_SIZE &&
    /Vision-Max/i.test(file?.name || "")
  )
    throw Error(
      "This Vision Max file did not pass verification. Wait for the download to finish or download a fresh copy.",
    );
  const pack = max
    ? await openMax(file, progress, active)
    : { compact: await verifiedBytes(file, pin) };
  const analyze = (mode, image, progress, options) =>
    start(pack, mode, image, progress, options);
  analyze.max = max;
  return analyze;
}
