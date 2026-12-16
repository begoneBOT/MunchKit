import { sequencer } from "./sequencer.js";
import { ringtoneTool } from "./ringtone.js";
import { rate, checkSize, inspect, wav, edit, synth } from "./engine.js";
import { draw } from "./view.js";

const edits = [
  [
    "trim",
    "Audio trimmer",
    "Cut a section by time and save it as WAV.",
    "mp3 cutter crop",
  ],
  [
    "volume",
    "Audio volume",
    "Raise or lower gain in decibels.",
    "boost amplify quieter",
  ],
  [
    "normalize",
    "Normalize audio",
    "Set peak headroom across both channels.",
    "level peak",
  ],
  [
    "reverse",
    "Reverse audio",
    "Play a clip backwards and save a copy.",
    "backward",
  ],
  [
    "fade",
    "Audio fade",
    "Apply linear fades at either end of a clip.",
    "fade in out",
  ],
  [
    "speed",
    "Audio speed",
    "Change playback speed and pitch together.",
    "faster slower resample",
  ],
  [
    "channels",
    "Stereo to mono",
    "Mix both channels, isolate one or duplicate mono.",
    "left right stereo mono",
  ],
  [
    "join",
    "Join audio",
    "Combine clips in order with optional gaps.",
    "merge concatenate",
  ],
  [
    "silence",
    "Remove silence",
    "Cut quiet sections longer than a chosen interval.",
    "pause trim",
  ],
  [
    "clean",
    "Voice cleanup",
    "Reduce rumble and quiet background noise with a gate.",
    "noise reducer remover enhancer high pass",
  ],
  [
    "wav",
    "Audio to WAV",
    "Decode supported audio to 16-bit PCM at a chosen rate.",
    "mp3 to wav flac ogg m4a converter",
  ],
  [
    "view",
    "Audio inspector",
    "Measure levels and save a waveform or spectrogram.",
    "waveform viewer audio spectrogram frequency analysis peak rms",
  ],
];
const generators = [
  [
    "tone",
    "Tone generator",
    "Create sine, triangle, square or sawtooth waves.",
    "oscillator signal",
  ],
  [
    "noise",
    "Noise generator",
    "Generate white, pink or brown noise.",
    "random",
  ],
  [
    "sweep",
    "Frequency sweep",
    "Glide linearly between two frequencies.",
    "chirp tone",
  ],
  [
    "beats",
    "Binaural beats",
    "Send slightly different tones to each headphone.",
    "beat stereo generator",
  ],
  [
    "dtmf",
    "DTMF generator",
    "Turn a keypad sequence into paired tones.",
    "dial phone",
  ],
  [
    "click",
    "Metronome",
    "Create a click track with an accented first beat.",
    "bpm tempo",
  ],
  [
    "chime",
    "Chime maker",
    "Make a rising or falling four-note sound effect.",
    "music sfx generator arpeggio",
  ],
];

function settings({ line, field, number }, mode, gen) {
  const fields = {},
    row = line();
  const add = (key, title, value, min, max, int = false) => {
    const el = field(title, "number", value, row);
    Object.assign(el, { min, max, step: int ? 1 : "any" });
    fields[key] = () =>
      el.value === "" && value === "" && !el.validity.badInput
        ? undefined
        : number(el, min, max, int);
    return el;
  };
  const choice = (key, title, options) => {
    const el = field(title, options, undefined, row);
    fields[key] = () => el.value;
  };
  const frequency = (value = 440) =>
    add("hz", "Frequency (Hz)", value, 20, 18000);
  switch (mode) {
    case "trim":
      add("start", "Start (s)", 0, 0, 180);
      add("end", "End (s)", "", 0, 180).placeholder = "End of clip";
      break;
    case "volume":
      add("db", "Gain (dB)", 3, -60, 24);
      break;
    case "normalize":
      add("db", "Peak (dBFS)", -1, -60, 0);
      break;
    case "speed":
      add("speed", "Speed (×)", 1.25, 0.25, 4);
      break;
    case "fade":
      add("intro", "Fade in (s)", 0.25, 0, 180);
      add("outro", "Fade out (s)", 0.5, 0, 180);
      break;
    case "channels":
      choice("split", "Output", ["Mono", "Stereo", "Left only", "Right only"]);
      break;
    case "join":
      add("gap", "Gap between clips (s)", 0, 0, 60);
      break;
    case "clean":
      add("db", "Gate threshold (dBFS)", -38, -80, -6);
      add("cutoff", "Low cut (Hz)", 80, 20, 500);
      break;
    case "silence":
      add("db", "Threshold (dBFS)", -45, -90, -6);
      add("ms", "Minimum pause (ms)", 300, 10, 30000);
      break;
    case "wav":
      choice("sr", "Sample rate (Hz)", [
        "44100",
        "48000",
        "32000",
        "24000",
        "16000",
        "8000",
      ]);
      break;
    case "view":
      choice("view", "Graph", ["Waveform", "Spectrogram · first channel"]);
      break;
    case "tone":
      frequency();
      choice("wave", "Shape", ["Sine", "Triangle", "Square", "Sawtooth"]);
      break;
    case "noise":
      choice("color", "Color", ["White", "Pink", "Brown"]);
      break;
    case "beats":
      frequency(220);
      add("offset", "Right offset (Hz)", 6, 0.1, 100);
      break;
    case "sweep":
      frequency(100);
      add("endHz", "End (Hz)", 1600, 20, 18000);
      break;
    case "dtmf": {
      const digits = field("Keys", "text", "123#", row);
      digits.maxLength = 128;
      fields.keys = () => digits.value;
      add("ms", "Tone (ms)", 150, 40, 1000);
      add("pause", "Gap (ms)", 75, 0, 1000);
      break;
    }
    case "chime":
      add("hz", "Root (Hz)", 523, 40, 3000);
      choice("pattern", "Melody", ["Rising", "Falling"]);
      break;
    case "click":
      add("bpm", "Beats per minute", 120, 20, 300);
      add("bar", "Beats per bar", 4, 1, 16, true);
      break;
  }
  if (gen) {
    if (mode !== "dtmf")
      add(
        "seconds",
        "Length (s)",
        mode === "chime" ? 1 : mode === "click" ? 8 : 3,
        0.05,
        180,
      );
    add("level", "Level (%)", 15, 1, 100);
  }
  if (!row.childElementCount) row.remove();
  return () =>
    Object.fromEntries(
      Object.entries(fields).map(([key, get]) => [key, get()]),
    );
}

async function decode(files, sr, current, recordedSeconds = Infinity) {
  if (!globalThis.OfflineAudioContext)
    throw Error("This browser cannot decode audio locally.");
  if (
    files.length > 16 ||
    files.reduce((n, f) => n + f.size, 0) > 32 * 1024 ** 2
  )
    throw Error("Use up to 16 files and 32 MiB total.");
  const ctx = new OfflineAudioContext(2, 1, sr);
  let frames = 0;
  const tracks = [];
  for (const file of files) {
    const data = await file.arrayBuffer();
    if (!current()) return;
    const buf = await ctx.decodeAudioData(data).catch(() => {
      throw Error(
        "Cannot decode this clip. Try a browser-supported WAV or MP3.",
      );
    });
    if (!current()) return;
    if (buf.numberOfChannels > 2) throw Error("Use mono or stereo audio.");
    const length = Math.min(buf.length, recordedSeconds * sr);
    frames = checkSize(frames + length, sr);
    tracks.push(
      Array.from({ length: buf.numberOfChannels }, (_, i) =>
        buf.getChannelData(i).subarray(0, length),
      ),
    );
  }
  return tracks;
}

async function speed(clip, factor) {
  const len = checkSize(Math.round(clip[0].length / factor));
  const ctx = new OfflineAudioContext(clip.length, len, rate);
  const source = ctx.createBufferSource();
  const buffer = ctx.createBuffer(clip.length, clip[0].length, rate);
  clip.forEach((ch, i) => buffer.copyToChannel(ch, i));
  source.buffer = buffer;
  source.playbackRate.value = factor;
  source.connect(ctx.destination);
  source.start();
  const out = await ctx.startRendering();
  return clip.map((_, i) => out.getChannelData(i));
}

function preview({ node, button, download, onClose }, mode) {
  const result = node("div");
  let url, player;
  function reset() {
    if (url) {
      player.pause();
      player.removeAttribute("src");
      player.load();
      URL.revokeObjectURL(url);
      url = null;
    }
    result.replaceChildren();
    result.hidden = true;
  }
  reset();
  onClose(reset);
  return {
    reset,
    show(clip, sr, spectral = false) {
      reset();
      const { peak, rms } = inspect(clip);
      const db = (x) => (x ? (20 * Math.log10(x)).toFixed(1) : "−∞");
      const blob = new Blob([wav(clip, sr)], { type: "audio/wav" });
      result.hidden = false;
      const summary = [
        (clip[0].length / sr).toFixed(3) + " s",
        sr + " Hz",
        clip.length === 1 ? "Mono" : "Stereo",
        "Peak " + db(peak) + " dBFS",
        "RMS " + db(rms) + " dBFS",
      ].join(" · ");
      node("p", summary, "result", result);
      if (peak > 1)
        node(
          "p",
          "Peaks above 0 dBFS clip in the preview and WAV. Lower gain for clean audio.",
          "",
          result,
        );
      if (spectral)
        node(
          "p",
          "First channel · kHz vertically · brighter colors show stronger frequencies.",
          "",
          result,
        );
      const canvas = node("canvas", undefined, "", result);
      canvas.setAttribute("role", "img");
      canvas.setAttribute(
        "aria-label",
        (spectral ? "Spectrogram" : "Waveform") + " · " + summary,
      );
      draw(canvas, clip, sr, spectral);
      player = node("audio", undefined, "", result);
      player.controls = true;
      player.style.width = "100%";
      player.volume = 0.45;
      player.src = url = URL.createObjectURL(blob);
      const actions = node("div", "", "line", result);
      button("Download WAV", () => download(mode + ".wav", blob), actions);
      button(
        "Save graph",
        async () => {
          const png = await new Promise((resolve) => canvas.toBlob(resolve));
          if (!png) throw Error("This browser could not save the graph.");
          if (canvas.isConnected)
            download((spectral ? "spectrogram" : "waveform") + ".png", png);
        },
        actions,
        "secondary",
      );
    },
  };
}

function editor(kit, mode, gen) {
  const { files, selected, node, button, work, status, active } = kit;
  const alive = active();
  const picker = gen
    ? null
    : files("audio/*,.flac,.mp3,.m4a,.ogg,.wav,.webm", mode === "join");
  const order = mode === "join" ? node("ol", undefined, "file-order") : null;
  const read = settings(kit, mode, gen);
  node(
    "p",
    gen
      ? "Start at low playback volume. Save up to 180 seconds of 16-bit WAV."
      : "Use browser-supported mono or stereo clips up to 32 MiB and 180 seconds total. Output is 16-bit WAV at " +
          (mode === "wav" ? "the selected rate." : "44.1 kHz."),
  );
  let version = 0,
    list = [];
  button(
    gen
      ? "Generate preview"
      : mode === "view"
        ? "Inspect audio"
        : "Preview audio",
    async () => {
      const v = ++version,
        current = () => alive() && version === v;
      result.reset();
      const p = read(),
        sr = Number(p.sr) || rate;
      if (gen) return result.show(synth(mode, p), sr);
      const chosen = selected(picker);
      if (order && chosen.length < 2) throw Error("Choose at least two clips.");
      status("Decoding audio…");
      try {
        const tracks = await decode(
          order && list.length ? list : chosen,
          sr,
          current,
        );
        if (!current()) return;
        const clip =
          mode === "speed"
            ? await speed(tracks[0], p.speed)
            : edit(tracks, mode, p, sr);
        if (!current()) return;
        status();
        result.show(clip, sr, p.view?.startsWith("Spectrogram"));
      } catch (error) {
        if (current()) throw error;
      }
    },
  );
  const result = preview(kit, mode);
  function invalidate() {
    version++;
    result.reset();
    status();
  }
  for (const field of work.querySelectorAll("input,select")) {
    field.oninput = invalidate;
    field.onchange = invalidate;
  }
  if (order) {
    const display = () => {
      order.replaceChildren();
      list.forEach((file, i) => {
        const row = node("li", undefined, "", order);
        node("span", file.name, "", row);
        if (i)
          button(
            "Move up",
            () => {
              invalidate();
              [list[i], list[i - 1]] = [list[i - 1], list[i]];
              display();
              order.children[i - 1].querySelector("button")?.focus();
            },
            row,
            "secondary",
          );
      });
    };
    picker.onchange = () => {
      invalidate();
      list = [...picker.files];
      if (list.length > 16) {
        list = [];
        status("Choose up to 16 clips.", true);
      }
      display();
    };
  }
}

function recorder(kit) {
  const { field, number, node, button, status, onClose, active } = kit;
  const alive = active();
  const limit = field("Stop after (seconds)", "number", 60);
  Object.assign(limit, { min: 1, max: 180 });
  node(
    "p",
    "Start recording requests microphone access. Closing this tool stops recording and discards unsaved audio.",
  );
  let stream, clock, deadline, rec;
  function release() {
    clearTimeout(deadline);
    clearInterval(clock);
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
  }
  function stop() {
    if (rec?.state === "recording") rec.stop();
    release();
  }
  onClose(stop);
  const toggle = button("Start recording", async () => {
    if (rec && !stream) return;
    if (stream) {
      stop();
      return;
    }
    const seconds = number(limit, 1, 180, true);
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder)
      throw Error("This browser does not support microphone recording here.");
    const chunks = [];
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive()) {
        release();
        return;
      }
      rec = new MediaRecorder(stream);
      let failed = false;
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onerror = () => {
        failed = true;
        release();
      };
      rec.onstop = async () => {
        release();
        if (!alive()) return;
        toggle.disabled = true;
        toggle.textContent = "Preparing preview…";
        try {
          if (failed)
            throw Error("Recording failed. Check your microphone and retry.");
          const tracks = await decode(
            [new Blob(chunks, { type: rec.mimeType })],
            rate,
            alive,
            seconds,
          );
          if (alive()) {
            result.show(tracks[0], rate);
            status();
          }
        } catch (e) {
          if (alive()) status(e.message, true);
        } finally {
          rec = null;
          toggle.disabled = false;
          limit.disabled = false;
          toggle.textContent = "Start recording";
        }
      };
      rec.start(1000);
      result.reset();
      limit.disabled = true;
      toggle.textContent = "Stop recording";
      const start = Date.now();
      const tick = () =>
        status(
          "Recording · " +
            Math.floor((Date.now() - start) / 1000) +
            " / " +
            seconds +
            " s",
        );
      tick();
      clock = setInterval(tick, 500);
      deadline = setTimeout(stop, seconds * 1000);
    } catch (error) {
      release();
      rec = null;
      throw error;
    }
  });
  const result = preview(kit, "recording");
}
export function registerSound(kit) {
  kit.tool(
    "Music sequencer",
    "Audio",
    "audio-lines",
    "Layer notes, drums and effects in a 16-step loop.",
    () => sequencer(kit),
    "music sfx generator sound effects synth drum machine beat maker loop step piano roll composer",
  );
  kit.tool(
    "Ringtone maker",
    "Audio",
    "audio-lines",
    "Trim a clip, fade the edges and export WAV, MP3 or M4R.",
    () => ringtoneTool(kit),
    "ringtone cutter custom phone alert notification audio ringtone maker AAC M4R",
  );

  for (const [title, items] of [
    ["edit", edits],
    ["generate", generators],
  ])
    for (const [mode, name, info, aliases] of items)
      kit.tool(
        name,
        "Audio",
        "audio-lines",
        info,
        () => editor(kit, mode, title === "generate"),
        aliases,
      );
  kit.tool(
    "Voice recorder",
    "Audio",
    "audio-lines",
    "Record from your microphone and export WAV.",
    () => recorder(kit),
    "record mic",
  );
}
