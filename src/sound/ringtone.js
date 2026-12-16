import { mediaWorker } from "../bench/engines.js";
import { decodeMedia, mp3 } from "../bench/conversion.js";
import { rate, edit, wav, inspect, ringtoneAAC } from "./engine.js";
import { draw } from "./view.js";

export const maxRing = 29.8;
export function ringtone(clip, { start, end, intro, outro, normalize }) {
  const length = Math.round((end - start) * rate);
  if (
    ![start, end, intro, outro].every(Number.isFinite) ||
    start < 0 ||
    Math.round(end * rate) > clip[0].length ||
    length < rate / 4 ||
    length > maxRing * rate
  )
    throw Error("Choose 0.25–29.8 seconds inside the recording.");
  if (intro < 0 || outro < 0 || intro + outro > end - start + 1e-8)
    throw Error("Fit both fades inside the selection.");
  const region = edit([clip], "trim", { start, end });
  const faded = edit([region], "fade", { intro, outro });
  const { peak } = inspect(faded);
  if (!peak)
    throw Error("The selection is silent. Choose a different section.");
  return normalize || peak > 1 ? edit([faded], "normalize", { db: -1 }) : faded;
}

function encodeAAC(clip, signal) {
  const worker = mediaWorker();
  let timer;
  return new Promise((resolve, reject) => {
    timer = setTimeout(
      () => reject(Error("AAC encoding took too long. Choose MP3 or WAV.")),
      45000,
    );
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
    worker.onerror = worker.onmessageerror = () =>
      reject(Error("The AAC encoder stopped. Use MP3 or WAV."));
    worker.onmessage = ({ data }) =>
      data.error ? reject(Error(data.error)) : resolve(data.buffer);
    const channels = clip.map((ch) => ch.slice());
    worker.postMessage(
      { operation: "ringtone", channels },
      channels.map((ch) => ch.buffer),
    );
  }).finally(() => {
    clearTimeout(timer);
    worker.terminate();
  });
}

export async function m4r(clip, signal) {
  const bytes = await encodeAAC(clip, signal);
  signal.throwIfAborted();
  const decoded = await new OfflineAudioContext(2, 1, rate)
    .decodeAudioData(bytes.slice(0))
    .catch(() => {
      throw Error(
        "The encoded AAC failed playback verification. Try MP3 or WAV.",
      );
    });
  if (
    decoded.duration > 30 ||
    Math.abs(decoded.duration - clip[0].length / rate) > 0.18 ||
    decoded.numberOfChannels !== clip.length
  )
    throw Error("AAC changed the duration or channel count. Try MP3 or WAV.");
  return new Blob([bytes], { type: "audio/mp4" });
}

export function ringtoneTool(kit) {
  const {
    files,
    node,
    line,
    field,
    button,
    download,
    number,
    status,
    active,
    onClose,
  } = kit;
  const live = active();
  const file = files("audio/*,.wav,.mp3,.m4a,.flac,.ogg,.webm,.aac,.m4r");
  node(
    "small",
    "Use a browser-readable mono or stereo file up to five minutes and 32 MiB. Select 0.25–29.8 seconds, leaving room for encoder padding.",
    "file-hint",
  );
  const region = node("div", "", "sound-region");
  region.hidden = true;
  const wave = node("canvas", undefined, "", region);
  wave.setAttribute("role", "img");
  const highlight = node("div", "", "highlight", region);
  const summary = node("output");
  const row = line();
  function time(label, value, max) {
    const el = field(label, "number", value, row);
    Object.assign(el, { min: 0, max, step: "0.001" });
    return el;
  }
  const start = time("Start (s)", 0, 300),
    end = time("End (s)", 15, 300);
  const intro = time("Fade in (s)", 0.04, 5),
    outro = time("Fade out (s)", 0.15, 5);
  const options = line();
  const level = field(
    "Peak level",
    ["Prevent clipping", "Normalize to −1 dB"],
    undefined,
    options,
  );
  const name = field("File name", "text", "ringtone", options);
  name.maxLength = 65;
  const actions = line();
  const supported =
    "WAV and MP3 are available locally. M4R uses this browser’s AAC encoder and is checked for playback before saving. Device installation is separate.";
  const formats = node("p", supported);
  let canEncodeAAC = false;
  const result = node("div");
  let source,
    duration = 0,
    fileRevision = 0,
    generation = 0,
    controller,
    url,
    player;
  function invalidate() {
    generation++;
    controller?.abort();
    controller = null;
    if (url) {
      player.pause();
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(url);
      url = null;
    }
    result.replaceChildren();
    result.hidden = true;
    status();
    const a = start.valueAsNumber,
      b = end.valueAsNumber;
    const valid = source && a >= 0 && b > a && b <= duration + 1e-6;
    highlight.hidden = !valid;
    if (valid) {
      highlight.style.left = ((90 + (934 * a) / duration) / 1024) * 100 + "%";
      highlight.style.width = ((((b - a) / duration) * 934) / 1024) * 100 + "%";
    }
    summary.textContent = !source
      ? ""
      : (valid ? (b - a).toFixed(3) + " s selected" : "Check start and end") +
        " · " +
        duration.toFixed(3) +
        " s total · Drag across the waveform to select.";
  }
  function select(a, b) {
    start.value = a.toFixed(3);
    end.value = b.toFixed(3);
    invalidate();
  }
  for (const el of [start, end, intro, outro, level]) el.oninput = invalidate;
  file.onchange = async () => {
    const token = ++fileRevision;
    source = null;
    region.hidden = true;
    invalidate();
    if (!file.files.length) return;
    const [item] = file.files;
    if (item.size > 32 * 1024 ** 2) {
      status("Choose a file up to 32 MiB.", true);
      return;
    }
    file.disabled = true;
    status("Reading audio…");
    try {
      const clip = await decodeMedia(item, 300);
      const aac =
        document.getElementById("pack-media") &&
        (await ringtoneAAC(clip.length));
      if (!live() || token !== fileRevision) return;
      canEncodeAAC = !!aac;
      formats.textContent = canEncodeAAC
        ? supported
        : "AAC encoding is unavailable here. Choose WAV or MP3.";
      duration = Math.floor((clip[0].length * 1000) / rate) / 1000;
      if (duration < 0.25)
        throw Error("Choose at least a quarter second of audio.");
      source = clip;
      start.max = end.max = duration;
      draw(wave, clip, rate, false);
      wave.setAttribute(
        "aria-label",
        "Source waveform · " +
          duration.toFixed(3) +
          " seconds. Set Start and End below.",
      );
      region.hidden = false;
      select(0, Math.min(15, duration));
    } catch (e) {
      if (live() && token === fileRevision) status(e.message, true);
    } finally {
      if (live() && token === fileRevision) file.disabled = false;
    }
  };
  let anchor;
  const at = (e) => {
    const box = wave.getBoundingClientRect();
    return (
      Math.max(
        0,
        Math.min(1, (((e.clientX - box.left) / box.width) * 1024 - 90) / 934),
      ) * duration
    );
  };
  region.onpointerdown = (e) => {
    if (e.button !== 0 || !source) return;
    anchor = at(e);
    region.setPointerCapture(e.pointerId);
  };
  region.onpointermove = (e) => {
    if (anchor === undefined || !region.hasPointerCapture(e.pointerId)) return;
    const other = Math.min(anchor + maxRing, Math.max(anchor - maxRing, at(e)));
    select(Math.min(anchor, other), Math.max(anchor, other));
  };
  region.onpointerup = (e) => {
    if (anchor === undefined) return;
    if (Math.abs(at(e) - anchor) < 0.25) {
      const a = Math.min(duration - 0.25, anchor);
      select(a, Math.min(duration, a + 15));
    }
    anchor = undefined;
  };
  region.onpointercancel = () => {
    anchor = undefined;
  };
  const filename = () =>
    name.value
      .trim()
      .replace(/[^a-zA-Z0-9 _-]/g, "")
      .trim()
      .slice(0, 65) || "ringtone";
  function preview() {
    if (!source) throw Error("Choose a readable audio file first.");
    invalidate();
    const clip = ringtone(source, {
      start: number(start, 0, 300),
      end: number(end, 0, 300),
      intro: number(intro, 0, 5),
      outro: number(outro, 0, 5),
      normalize: level.selectedIndex === 1,
    });
    const bytes = new Blob([wav(clip)], { type: "audio/wav" });
    result.hidden = false;
    player = node("audio", undefined, "sound-audio", result);
    player.controls = true;
    player.volume = 0.45;
    player.src = url = URL.createObjectURL(bytes);
    const save = node("div", "", "line", result);
    button(
      "Download WAV",
      () => download(filename() + ".wav", bytes),
      save,
      "secondary",
    );
    const output = (ext) =>
      button(
        "Download " + ext.toUpperCase(),
        async () => {
          if (controller)
            throw Error("Wait for the current export or cancel it.");
          const token = generation;
          const job = (controller = new AbortController());
          const current = () =>
            live() && generation === token && !job.signal.aborted;
          cancel.hidden = false;
          status("Encoding " + ext.toUpperCase() + "…");
          try {
            const data =
              ext === "mp3"
                ? await mp3(clip, 160, current, status)
                : await m4r(clip, job.signal);
            if (current()) {
              download(filename() + "." + ext, data);
              status();
            }
          } catch (error) {
            if (current()) throw error;
          } finally {
            if (controller === job) {
              controller = null;
              cancel.hidden = true;
            }
          }
        },
        save,
        ext === "m4r" ? "primary" : "secondary",
      );
    output("mp3");
    if (canEncodeAAC) output("m4r");
    const cancel = button(
      "Cancel export",
      () => {
        controller?.abort();
        status("Canceled.");
      },
      save,
      "secondary",
    );
    cancel.hidden = true;
  }
  button("Preview ringtone", preview, actions);
  button(
    "Last 15 seconds",
    () => {
      if (source) select(Math.max(0, duration - 15), duration);
      else throw Error("Choose a file first.");
    },
    actions,
    "secondary",
  );
  button(
    "Reset",
    () => {
      intro.value = 0.04;
      outro.value = 0.15;
      level.selectedIndex = 0;
      select(0, source ? Math.min(15, duration) : 15);
    },
    actions,
    "secondary",
  );
  onClose(() => {
    invalidate();
    source = null;
  });
  invalidate();
}
