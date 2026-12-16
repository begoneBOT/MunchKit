import { unzipSync } from "fflate";
import { verifiedBytes } from "../packs.js";
import * as pin from "./pin.js";
import { time } from "../speech/index.js";

export const MAX_SECONDS = 300;
export const sampleRate = 16000;

// Keep a single channel, even if a recording has been saved as stereo.
// An out-of-phase pair can cancel out in the average. Fall back to the
// louder channel if that would discard almost all of the recording.
export function mono(audio) {
  if (
    !audio.length ||
    audio.duration > MAX_SECONDS ||
    audio.numberOfChannels > 2 ||
    audio.sampleRate !== sampleRate
  )
    throw Error("Use a mono or stereo clip up to 5 minutes.");
  const first = audio.getChannelData(0);
  let samples = first;
  if (audio.numberOfChannels === 2) {
    const second = audio.getChannelData(1);
    const avg = new Float32Array(first.length);
    let powerA = 0,
      powerB = 0,
      powerAvg = 0;
    for (let i = 0; i < avg.length; i++) {
      const a = first[i],
        b = second[i],
        v = (a + b) * 0.5;
      avg[i] = v;
      powerA += a * a;
      powerB += b * b;
      powerAvg += v * v;
    }
    samples =
      powerAvg < 0.02 * Math.max(powerA, powerB)
        ? powerA >= powerB
          ? first
          : second
        : avg;
  }
  let peak = 0;
  for (let i = 0; i < samples.length; i++)
    peak = Math.max(peak, Math.abs(samples[i]));
  if (!Number.isFinite(peak) || peak < 0.0001)
    throw Error("No audible signal detected. Check the recording.");
  return samples;
}

export async function decodeClip(file) {
  if (!file?.size || file.size > 64 * 1024 ** 2)
    throw Error("Choose a nonempty audio or video file up to 64 MiB.");
  if (!globalThis.OfflineAudioContext)
    throw Error("This browser cannot decode local audio.");
  const ctx = new OfflineAudioContext(1, 1, sampleRate);
  const result = await ctx
    .decodeAudioData(await file.arrayBuffer())
    .catch(() => {
      throw Error(
        "No readable audio track. Try a WAV or MP3 recording, or another browser.",
      );
    });
  return mono(result);
}

export function cuesFrom(result, durationMs) {
  const rows = [];
  for (const seg of result.segments || []) {
    const s = seg.text?.trim().replace(/\s+/g, " ");
    if (!s || !Number.isFinite(seg.t0) || !Number.isFinite(seg.t1)) continue;
    const start = Math.max(0, Math.round(seg.t0)),
      end = Math.min(durationMs, Math.round(seg.t1));
    if (start >= end) continue;
    rows.push({ start: time(start), end: time(end), text: s });
  }
  if (!rows.length)
    throw Error(
      "No speech found. Try a clearer recording or choose the spoken language.",
    );
  return rows;
}

// Appended to the pinned engine in an isolated classic worker. Pass the
// WASM instance directly so Emscripten never needs a fetch or a server.
function voiceWorker(create) {
  self.onmessage = async ({ data }) => {
    try {
      const compiled = await WebAssembly.compile(data.wasm);
      const engine = await create({
        instantiateWasm(info, ready) {
          ready(new WebAssembly.Instance(compiled, info));
        },
        print() {},
        printErr() {},
      });
      engine.FS.writeFile("/model.bin", data.model);
      const init = await engine.__wasm_init_whisper(
        "/model.bin",
        false,
        false,
        "",
        -1,
      );
      if (!init?.ok) throw Error();
      engine.FS.unlink("/model.bin");
      const result = await engine.__wasm_transcribe(init.id, data.samples, {
        maxThreads: 1,
        language: data.language,
        temperature: 0,
        onProgress: (n) => self.postMessage({ progress: n }),
      });
      engine.__wasm_free_whisper(init.id);
      if (!result?.ok || result.isAborted) throw Error();
      self.postMessage({
        segments: result.segments,
        language: result.language,
      });
    } catch {
      self.postMessage({
        error:
          "The local speech engine could not finish. Try a shorter recording and a current desktop browser.",
      });
    }
  };
}

function recognize(bytes, samples, language, signal, progress) {
  signal.throwIfAborted();
  const files = unzipSync(bytes);
  const wasm = files["engine.wasm"],
    model = files["tiny.bin"];
  const duration = Math.round((1000 * samples.length) / sampleRate);
  const source = URL.createObjectURL(
    new Blob(
      [
        files["engine.js"],
        "\n;(",
        voiceWorker.toString(),
        ")(createWhisperNodeModule);",
      ],
      { type: "text/javascript" },
    ),
  );
  let worker, timer, stop;
  return new Promise((resolve, reject) => {
    worker = new Worker(source);
    stop = () => reject(Error("Transcription stopped."));
    signal.addEventListener("abort", stop, { once: true });
    timer = setTimeout(
      () =>
        reject(Error("This recording took too long. Try a shorter section.")),
      Math.min(1800000, 120000 + duration * 6),
    );
    worker.onerror = (e) => {
      e.preventDefault();
      reject(
        Error(
          "Could not start the local speech engine. Try an updated desktop browser.",
        ),
      );
    };
    worker.onmessage = ({ data }) => {
      if (data.error) return reject(Error(data.error));
      if (typeof data.progress === "number")
        return progress(Math.max(0, Math.min(100, Math.round(data.progress))));
      try {
        resolve({ language: data.language, rows: cuesFrom(data, duration) });
      } catch (e) {
        reject(e);
      }
    };
    worker.postMessage({ model, wasm, samples, language }, [
      model.buffer,
      wasm.buffer,
      samples.buffer,
    ]);
  }).finally(() => {
    if (stop) signal.removeEventListener("abort", stop);
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(source);
  });
}
export async function voicePack(file) {
  const bytes = await verifiedBytes(file, pin);
  return (samples, language, signal, progress) =>
    recognize(bytes, samples, language, signal, progress);
}
