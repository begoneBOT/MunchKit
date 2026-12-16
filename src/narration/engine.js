import { unzipSync } from "fflate";
import { verifiedBytes } from "../packs.js";
import * as pin from "./pin.js";

const tokenMap = {
  æ: "ae",
  Æ: "AE",
  œ: "oe",
  Œ: "OE",
  ß: "ss",
  ø: "o",
  Ø: "O",
  ł: "l",
  Ł: "L",
  "£": " pounds ",
  "€": " euros ",
  "×": " times ",
  "÷": " divided by ",
  "°": " degrees ",
  "½": " one half ",
  "¼": " one quarter ",
  "¾": " three quarters ",
};

export function passages(value) {
  if (value.length > 6000)
    throw Error("Keep WAV narration to 6,000 characters or fewer.");
  const normalized = value
    .replace(/[æÆœŒßøØłŁ£€×÷°½¼¾]/gu, (x) => tokenMap[x])
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u00ad]/gu, "")
    .replace(/[‘’‚‛]/gu, "'")
    .replace(/[“”„‟]/gu, '"')
    .replace(/[‐‑‒–—―−]/gu, "-")
    .replace(/[•·]/gu, ", ")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/gu, " ")
    .trim();
  const bad = normalized.match(/[^\x20-\x7e\n]/u);
  if (bad)
    throw Error(
      "Use English text. Replace unsupported character U+" +
        bad[0].codePointAt(0).toString(16).toUpperCase().padStart(4, "0") +
        " before exporting.",
    );
  if (/\S{81}|\d{24}/.test(normalized))
    throw Error("Shorten long links, codes or numbers before exporting.");
  const chunks = [];
  let current = "";
  function flush() {
    if (/[a-z0-9]/i.test(current)) chunks.push(current);
    current = "";
  }
  for (const paragraph of normalized.split(/\n+/)) {
    for (const token of paragraph.trim().split(/ +/)) {
      if (
        current.length + 1 + token.length > 240 ||
        (current.length > 90 && /[.?!]$/.test(current))
      )
        flush();
      current += current ? " " + token : token;
    }
    flush();
  }
  if (!chunks.length)
    throw Error("Enter English text with words or numbers first.");
  if (chunks.length > 320)
    throw Error(
      "Choose fewer than 320 short passages or combine lines before exporting.",
    );
  return chunks;
}

export async function narrationPack(file) {
  const bytes = await verifiedBytes(file, pin);
  return unzipSync(bytes, { filter: (entry) => entry.name === "voice.wasm" })[
    "voice.wasm"
  ];
}

// Serialized into a classic worker below. Do not depend on outer variables.
// No WASI filesystem, network, audio device or command line is provided.
export async function synthesize(bytes, lines, rate, progress) {
  const fail = () => 8;
  const { instance } = await WebAssembly.instantiate(bytes, {
    wasi_snapshot_preview1: {
      fd_close: fail,
      fd_fdstat_get: fail,
      fd_prestat_get: fail,
      fd_prestat_dir_name: fail,
      fd_read: fail,
      fd_seek: fail,
      fd_write: fail,
      proc_exit() {
        throw Error("The English voice stopped unexpectedly.");
      },
    },
  });
  const mod = instance.exports;
  mod._initialize();
  const chunks = [],
    encoder = new TextEncoder();
  let total = 0;
  for (const line of lines) {
    const input = encoder.encode(line);
    if (!input.length || input.length > 256 || !(rate >= 0.7 && rate <= 1.5))
      throw Error("Check the text and WAV speed.");
    new Uint8Array(mod.memory.buffer, mod.input(), input.length).set(input);
    const count = mod.render(input.length, rate);
    if (count <= 0 || count > 1920000)
      throw Error("Could not read a passage. Try shorter English sentences.");
    total += count;
    if (total > 16000 * 600)
      throw Error("Narration exceeds ten minutes. Choose a shorter passage.");
    // WASM linear memory is little endian. Copy each finished segment before
    // the next render releases and replaces the sample buffer.
    const ptr = mod.samples();
    chunks.push(new Uint8Array(mod.memory.buffer, ptr, count * 2).slice());
    progress(chunks.length);
    // Yield between synchronous WASM calls so the browser can apply worker
    // cancellation promptly, including during a long passage list.
    if (chunks.length < lines.length)
      await new Promise((resolve) => setTimeout(resolve, 0));
  }
  const pcm = new Uint8Array(2 * total);
  let at = 0;
  for (const chunk of chunks) {
    pcm.set(chunk, at);
    at += chunk.length;
  }
  return pcm;
}

export function waveFile(pcm) {
  if (
    !(pcm instanceof Uint8Array) ||
    pcm.length % 2 ||
    !pcm.length ||
    pcm.length > 19200000
  )
    throw Error("Invalid WAV sample data.");
  const header = new Uint8Array(44),
    view = new DataView(header.buffer);
  function tag(i, name) {
    header.set(new TextEncoder().encode(name), i);
  }
  tag(0, "RIFF");
  view.setUint32(4, pcm.length + 36, true);
  tag(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 16000, true);
  view.setUint32(28, 32000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, pcm.length, true);
  return new Blob([header, pcm], { type: "audio/wav" });
}

function workerMain(render) {
  self.onmessage = async ({ data }) => {
    try {
      const pcm = await render(data.wasm, data.lines, data.rate, (n) =>
        self.postMessage({ n }),
      );
      self.postMessage({ pcm }, [pcm.buffer]);
    } catch (e) {
      self.postMessage({
        error:
          e instanceof WebAssembly.RuntimeError
            ? "Could not read a passage. Try shorter English sentences."
            : e.message || "Narration failed.",
      });
    }
  };
}

export function narrate(wasm, lines, rate, signal, progress) {
  signal.throwIfAborted();
  const src = URL.createObjectURL(
    new Blob(["(", workerMain.toString(), ")(", synthesize.toString(), ");"], {
      type: "text/javascript",
    }),
  );
  let worker, timer, stop;
  return new Promise((resolve, reject) => {
    worker = new Worker(src);
    stop = () => reject(Error("WAV export cancelled."));
    signal.addEventListener("abort", stop, { once: true });
    timer = setTimeout(
      () => reject(Error("WAV export timed out. Choose a shorter passage.")),
      120000,
    );
    worker.onerror = (e) => {
      e.preventDefault();
      reject(
        Error(
          "Could not start the offline voice. Try a current desktop browser.",
        ),
      );
    };
    worker.onmessageerror = () =>
      reject(Error("Unable to receive the narration."));
    worker.onmessage = ({ data }) => {
      if (data.error) return reject(Error(data.error));
      if (data.n) return progress(data.n, lines.length);
      try {
        resolve(waveFile(data.pcm));
      } catch (e) {
        reject(e);
      }
    };
    worker.postMessage({ wasm, lines, rate });
  }).finally(() => {
    if (stop) signal.removeEventListener("abort", stop);
    clearTimeout(timer);
    worker?.terminate();
    URL.revokeObjectURL(src);
  });
}
