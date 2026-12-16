import { encoding, output } from "../video/index.js";
import { detach, loadVideo, seek, transcode } from "../video/media.js";
import { layout, interval } from "../video/layout.js";
import { inspect, wav } from "../sound/engine.js";
import { draw } from "../sound/view.js";
import { mix, clean, sync, comparison, rate, secondsLimit } from "./audio.js";
import { stabilizer } from "./stabilize.js";

const acceptVideo = "video/*,.mp4,.mov,.webm,.m4v,.mkv";
const acceptRecording = acceptVideo + ",audio/*,.wav,.flac,.mp3,.ogg,.m4a";

async function openSource(file, picture, signal) {
  signal.throwIfAborted();
  if (!file.size || file.size > 64 * 1024 ** 2)
    throw Error("Use nonempty files up to 64 MiB each.");
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  signal.addEventListener(
    "abort",
    () => {
      detach(video);
      URL.revokeObjectURL(url);
    },
    { once: true },
  );
  await loadVideo(video, url, signal, picture);
  signal.throwIfAborted();
  if (video.duration > secondsLimit)
    throw Error("Use clips up to " + secondsLimit + " seconds each.");
  return { file, video, url };
}

async function decode(source, signal, label) {
  if (!globalThis.OfflineAudioContext)
    throw Error("This browser does not support local audio decoding.");
  const ctx = new OfflineAudioContext(2, 1, rate);
  const data = await source.file.arrayBuffer();
  signal.throwIfAborted();
  const buffer = await ctx.decodeAudioData(data).catch(() => {
    throw Error(
      "Could not decode audio in " +
        label +
        ". Try a clip with a supported soundtrack.",
    );
  });
  signal.throwIfAborted();
  if (
    buffer.numberOfChannels > 2 ||
    buffer.duration > secondsLimit ||
    !buffer.length
  )
    throw Error("Use mono or stereo recordings up to 90 seconds each.");
  return Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  );
}

function audioBuffer(clip) {
  const buffer = new AudioBuffer({
    numberOfChannels: clip.length,
    length: clip[0].length,
    sampleRate: rate,
  });
  clip.forEach((ch, i) => buffer.copyToChannel(ch, i));
  return buffer;
}

function preview(kit) {
  const { node, button, download, onClose } = kit;
  const box = node("div");
  let player, url;
  function reset() {
    if (url) {
      detach(player);
      URL.revokeObjectURL(url);
      url = null;
    }
    box.hidden = true;
    box.replaceChildren();
  }
  reset();
  onClose(reset);
  return {
    reset,
    show(clip, name, timing) {
      reset();
      const blob = new Blob([wav(clip, rate)], { type: "audio/wav" });
      box.hidden = false;
      const canvas = node("canvas", undefined, "", box);
      canvas.setAttribute("aria-label", "Audio waveform");
      draw(canvas, clip, rate, false);
      player = node("audio", undefined, "", box);
      player.style.width = "100%";
      player.controls = true;
      player.volume = 0.45;
      player.src = url = URL.createObjectURL(blob);
      const row = node("div", "", "line", box);
      button("Save WAV", () => download(name + ".wav", blob), row);
      if (timing)
        button(
          "Save timing",
          () =>
            download(
              "alignment.txt",
              new Blob([timing], { type: "text/plain;charset=utf-8" }),
            ),
          row,
          "secondary",
        );
    },
  };
}

function timingText(offset, clip, match) {
  const instructions =
    offset > 0
      ? "Delay B by " + offset + " ms."
      : offset < 0
        ? "Advance B by " + -offset + " ms."
        : "Start A and B together.";
  const first = Math.max(offset, 0),
    second = Math.max(-offset, 0);
  const start =
    "Shared section starts at " +
    first +
    " ms in A and " +
    second +
    " ms in B.";
  const length = "Overlap " + (clip[0].length / rate).toFixed(3) + " s.";
  const detail = match
    ? "Envelope correlation " +
      match.score.toFixed(3) +
      " · " +
      (match.precise ? "waveform refinement" : "approximate envelope match") +
      "."
    : "Manual offset.";
  return [
    instructions,
    start,
    length,
    detail,
    "The review WAV has A on the left and B on the right.",
  ].join(" ");
}

// After alignment, compare a pair of real frames without decoding the videos again.
function frameReview(kit) {
  const { node, field, line, button, number, status, onClose } = kit;
  const row = line();
  const at = field("Seconds into overlap", "number", 0, row);
  at.min = 0;
  at.step = "any";
  const canvas = node("canvas");
  const info = node("p");
  let context,
    version = 0;
  function clear() {
    version++;
    context = null;
    row.hidden = canvas.hidden = true;
    info.textContent = "";
  }
  clear();
  onClose(clear);
  button(
    "Compare frames",
    async () => {
      const job = context;
      if (!job) return;
      const current = ++version;
      const { a, b, signal, offset, length } = job;
      const seconds = number(at, 0, Math.max(0, length - 0.001));
      const times = [
        seconds + Math.max(offset, 0) / 1000,
        seconds + Math.max(-offset, 0) / 1000,
      ];
      try {
        await Promise.all([
          seek(a, times[0], signal),
          seek(b, times[1], signal),
        ]);
        if (signal.aborted || version !== current) return;
        canvas.width = 1000;
        canvas.height = 320;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#12141a";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        [a, b].forEach((v, i) => {
          const scale = Math.min(496 / v.videoWidth, 320 / v.videoHeight);
          const w = v.videoWidth * scale,
            h = v.videoHeight * scale;
          ctx.drawImage(v, 500 * i + (500 - w) / 2, (320 - h) / 2, w, h);
        });
        info.textContent =
          "Left A · " +
          times[0].toFixed(3) +
          " s  /  Right B · " +
          times[1].toFixed(3) +
          " s";
        canvas.hidden = false;
      } catch (e) {
        if (version === current && !signal.aborted) status(e.message, true);
      }
    },
    row,
    "secondary",
  );
  return {
    clear,
    show(a, b, signal, offset, samples) {
      if (!a.videoWidth || !b.videoWidth) return false;
      const length = Math.min(
        samples / rate,
        a.duration - Math.max(offset, 0) / 1000,
        b.duration - Math.max(-offset, 0) / 1000,
      );
      if (length <= 0.05) return false;
      row.hidden = false;
      at.value = (length * 0.5).toFixed(3);
      at.max = length - 0.001;
      context = { a, b, signal, offset, length };
      return true;
    },
  };
}

function mount(kit, mode) {
  const {
    field,
    node,
    button,
    selected,
    number,
    line,
    status,
    work,
    active,
    onClose,
  } = kit;
  const alive = active();
  const syncOnly = mode === "sync",
    mixing = mode === "mix",
    steady = mode === "steady";
  const paired = syncOnly || mixing;
  const a = field(
    syncOnly ? "Reference A · video or audio" : mixing ? "Video A" : "Video",
    "file",
  );
  a.accept = syncOnly ? acceptRecording : acceptVideo;
  let b,
    base,
    extra,
    offset,
    fade,
    search,
    hum,
    cutoff,
    gate,
    wet,
    normalize,
    margin,
    damping,
    sound;
  function numeric(label, start, min, max, parent, step = 1) {
    const f = field(label, "number", start, parent);
    Object.assign(f, { min, max, step });
    return f;
  }
  const read = (f) => number(f, Number(f.min), Number(f.max), f.step === "1");
  if (paired) {
    b = field("Recording B · video or audio", "file");
    b.accept = acceptRecording;
    const timing = line();
    offset = numeric("B offset (ms)", 0, -90000, 90000, timing);
    search = numeric("Search ± seconds", 10, 1, 30, timing);
    node(
      "p",
      "Positive offsets delay B. Negative offsets skip the start of B. Auto-align needs a distinct sound in both recordings. Check the match by ear. Clock drift is not corrected.",
    );
    if (mixing) {
      const levels = line();
      base = numeric("Original A (%)", 100, 0, 300, levels);
      extra = numeric("Added B (%)", 50, 0, 300, levels);
      fade = numeric("B fades (ms)", 0, 0, 10000, levels);
      node(
        "p",
        "Set A to zero to replace its soundtrack or add sound to a silent video. B is trimmed to the video length. Peaks are reduced together if needed.",
      );
    }
  } else if (steady) {
    const row = line();
    margin = numeric("Crop per edge (%)", 8, 2, 20, row);
    damping = numeric("Smoothing (s)", 0.35, 0.05, 1, row, 0.05);
    sound = field("Sound", ["Keep audio", "Mute"], undefined, row);
    node(
      "p",
      "Reduces small horizontal and vertical camera shakes. Crops all edges to hide movement. Use scenes with a textured background. Rotation, zoom, fast pans and moving subjects can still cause jumps.",
    );
  } else {
    const filters = line();
    hum = field("Hum notch", ["Off", "50 Hz", "60 Hz"], undefined, filters);
    cutoff = numeric("Low cut (Hz)", 80, 20, 500, filters);
    gate = numeric("Gate (dBFS)", -42, -90, -6, filters);
    const levels = line();
    wet = numeric("Processed (%)", 100, 0, 100, levels);
    normalize = field(
      "Peak level",
      ["Keep level", "Normalize to −1 dBFS"],
      undefined,
      levels,
    );
    node(
      "p",
      "Low cut reduces rumble. The gate turns quiet gaps down. Reduce the processed percentage to blend the original back in. Noise during speech may remain.",
    );
  }
  const encode = syncOnly ? null : encoding(kit, mode);
  node(
    "p",
    "Use browser-supported clips up to 90 seconds and 64 MiB each." +
      (steady ? "" : " Sound is processed as mono or stereo at 32 kHz.") +
      (syncOnly
        ? ""
        : " Video export runs in real time at up to 30 fps and 1280 px on the long edge. Keep this tab visible. Timing may vary."),
  );
  const fields = [...work.querySelectorAll("input,select")];
  const actions = line(),
    runButtons = [];
  const progress = node("progress");
  progress.max = 1;
  progress.hidden = true;
  progress.setAttribute("aria-label", "Export progress");
  const info = node("p");
  info.setAttribute("role", "status");
  const audio = steady ? null : preview(kit);
  const pair = paired ? frameReview(kit) : null;
  const canvas = syncOnly ? null : node("canvas");
  const video = syncOnly ? null : output(kit, mode);
  if (canvas) canvas.hidden = true;
  let controller;
  const cancel = button(
    "Cancel",
    () => controller?.abort(),
    actions,
    "secondary",
  );
  cancel.hidden = true;
  function reset() {
    pair?.clear();
    controller?.abort();
    controller = null;
    audio?.reset();
    video?.reset();
    info.textContent = "";
    if (canvas) canvas.hidden = true;
  }
  onClose(reset);
  for (const f of fields)
    f.oninput = () => {
      reset();
      status();
    };
  function lock(busy) {
    for (const input of [...fields, ...runButtons]) input.disabled = busy;
    cancel.hidden = !busy;
  }
  function add(label, action, primary = false) {
    runButtons.push(
      button(
        label,
        async () => {
          reset();
          const [first] = selected(a),
            second = b ? selected(b)[0] : null;
          controller = new AbortController();
          const { signal } = controller;
          let keepFrames = false;
          lock(true);
          try {
            const videoExport = action === "export";
            const params = videoExport
              ? {
                  ...encode(),
                  edge: 1280,
                  mute: steady && sound.value === "Mute",
                }
              : null;
            status("Checking recordings…");
            const A = await openSource(first, !syncOnly, signal);
            const B = second ? await openSource(second, false, signal) : null;
            const effects = {};
            let stabilizing;
            if (!steady) {
              status("Decoding audio…");
              const compare = action === "auto" || syncOnly;
              const original =
                mixing && !compare && !read(base)
                  ? []
                  : await decode(A, signal, "A");
              const added = B ? await decode(B, signal, "B") : null;
              signal.throwIfAborted();
              if (compare) {
                const match =
                  action === "auto"
                    ? sync(original, added, read(search))
                    : null;
                if (match) offset.value = match.offset;
                const ms = read(offset);
                const clip = comparison(original, added, ms);
                const report = timingText(ms, clip, match);
                info.textContent = report;
                audio.show(clip, "alignment", report);
                keepFrames = pair.show(
                  A.video,
                  B.video,
                  signal,
                  ms,
                  clip[0].length,
                );
                status();
                return;
              }
              const result = mixing
                ? mix(original, added, Math.round(A.video.duration * rate), {
                    base: read(base),
                    extra: read(extra),
                    offset: read(offset),
                    fade: read(fade),
                  })
                : clean(original, {
                    hz: parseInt(hum.value) || 0,
                    db: read(gate),
                    cutoff: read(cutoff),
                    wet: read(wet),
                    normalize: normalize.selectedIndex === 1,
                  });
              const { peak } = inspect(result.clip);
              info.textContent =
                "Peak " +
                (20 * Math.log10(peak)).toFixed(1) +
                " dBFS · " +
                (result.clip[0].length / rate).toFixed(2) +
                " s" +
                (result.gain
                  ? " · output gain " + result.gain.toFixed(1) + " dB"
                  : "");
              if (!videoExport) {
                audio.show(result.clip, mode + "-soundtrack");
                status();
                return;
              }
              effects.soundtrack = audioBuffer(result.clip);
            }
            const area = layout(
              A.video.videoWidth,
              A.video.videoHeight,
              params,
            );
            if (steady) {
              stabilizing = stabilizer(area, {
                margin: read(margin),
                damping: read(damping),
              });
              effects.paint = stabilizing.paint;
            }
            canvas.width = area.cw;
            canvas.height = area.ch;
            canvas.hidden = progress.hidden = false;
            progress.value = 0;
            status("Exporting in real time…");
            const blob = await transcode(
              A.url,
              canvas,
              area,
              params,
              interval(A.video.duration, {}),
              signal,
              (f) => (progress.value = f),
              first,
              effects,
            );
            signal.throwIfAborted();
            if (stabilizing) info.textContent = stabilizing.report();
            video.show(blob);
            status();
          } catch (e) {
            if (!signal.aborted) throw e;
            if (alive()) status("Canceled.");
          } finally {
            if (!keepFrames) controller?.abort();
            if (canvas) canvas.hidden = true;
            progress.hidden = true;
            lock(false);
          }
        },
        actions,
        primary ? "primary" : "secondary",
      ),
    );
  }
  if (paired) add("Auto-align", "auto", syncOnly);
  if (syncOnly) add("Review offset", "review");
  else {
    if (!steady) add("Preview audio", "audio");
    add("Export video", "export", true);
  }
  actions.append(cancel);
}

export function registerVideoExtra(kit) {
  for (const [mode, title, description, icon, aliases] of [
    [
      "mix",
      "Mix video audio",
      "Blend a soundtrack with a second recording.",
      "audio-lines",
      "music overlay add sound replace offset",
    ],
    [
      "clean",
      "Clean video audio",
      "Reduce quiet noise, rumble and mains hum.",
      "audio-lines",
      "soundtrack noise gate high pass voice",
    ],
    [
      "sync",
      "Multicam sync",
      "Match recordings by sound and compare their timing.",
      "camera",
      "waveform alignment sync video cameras offset",
    ],
    [
      "steady",
      "Video stabilizer",
      "Smooth small camera shakes with a moving crop.",
      "film",
      "steady stabilize jitter shake",
    ],
  ])
    kit.tool(
      title,
      "Video",
      icon,
      description,
      () => mount(kit, mode),
      aliases,
    );
}
