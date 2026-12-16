import { inspect, checkSize, rate, wav } from "../sound/engine.js";
import { library } from "./engines.js";

const pause = () => new Promise((done) => setTimeout(done, 0));
function check(id) {
  if (!id()) throw Error("Canceled.");
}
export function pcm(samples) {
  const out = new Int16Array(samples.length);
  for (let j = 0; j < samples.length; j++) {
    const s = Math.max(-1, Math.min(1, samples[j]));
    out[j] = Math.round(s * (s < 0 ? 32768 : 32767));
  }
  return out;
}
export async function mp3(clip, kbps, active, progress) {
  const { Mp3Encoder } = await library("mp3");
  const encoder = new Mp3Encoder(clip.length, rate, kbps);
  const size = clip[0].length,
    step = 1152 * 12;
  const parts = [];
  let last = performance.now();
  for (let start = 0; start < size; start += step) {
    check(active);
    const bytes = encoder.encodeBuffer(
      ...clip.map((c) => pcm(c.subarray(start, start + step))),
    );
    if (bytes.length) parts.push(bytes);
    if (performance.now() - last > 45) {
      progress("Encoding MP3 · " + Math.round((start / size) * 100) + "%");
      await pause();
      last = performance.now();
    }
  }
  const tail = encoder.flush();
  if (tail.length) parts.push(tail);
  return new Blob(parts, { type: "audio/mpeg" });
}
export async function decodeMedia(file, seconds = 180) {
  if (!file || !file.size || file.size > 64 * 1024 ** 2)
    throw Error("Use a nonempty file up to 64 MiB.");
  if (!globalThis.OfflineAudioContext)
    throw Error("This browser cannot decode local audio.");
  const ctx = new OfflineAudioContext(2, 1, rate);
  const audio = await ctx
    .decodeAudioData(await file.arrayBuffer())
    .catch(() => {
      throw Error(
        "No readable audio track. Try a shorter file or a different browser or codec.",
      );
    });
  if (audio.duration > seconds || audio.numberOfChannels > 2 || !audio.length)
    throw Error("Choose mono or stereo audio up to " + seconds + " seconds.");
  return Array.from({ length: audio.numberOfChannels }, (_, i) =>
    audio.getChannelData(i),
  );
}
// Waveform similarity overlap-add. Compare windows on a common channel,
// then crossfade both channels at the same boundary to preserve the stereo image.
export async function stretch(
  clip,
  scale,
  active = () => true,
  progress = () => {},
) {
  check(active);
  const n = clip[0].length,
    len = checkSize(Math.round(n * scale));
  if (n < 4096) throw Error("Use at least 0.1 seconds of audio.");
  if (scale === 1) return clip;
  const out = clip.map(() => new Float32Array(len));
  const hop = 1024,
    region = 310;
  // Use the stronger channel for timing, including recordings with one silent input.
  function energy(track) {
    let value = 0;
    for (let i = 0; i < n; i += 29) value += track[i] * track[i];
    return value;
  }
  const guide = clip.length === 2 && energy(clip[1]) > energy(clip[0]) ? 1 : 0;
  const ref = clip[guide];
  for (const [i, track] of clip.entries())
    out[i].set(track.subarray(0, Math.min(2 * hop, len)));
  const basis = out[guide];
  let last = performance.now();
  for (let dest = hop; dest < len; dest += hop) {
    const want = Math.round(dest / scale);
    let best = Math.min(n - 2 * hop, want),
      score = -Infinity;
    const overlap = Math.min(hop, len - dest);
    const low = Math.max(0, best - region),
      high = Math.min(n - 2 * hop, best + region);
    for (let c = low; c <= high; c += 4) {
      let xy = 0,
        xx = 1e-10;
      for (let k = 0; k < overlap; k += 8) {
        const x = ref[c + k];
        xx += x * x;
        xy += x * basis[dest + k];
      }
      const rank = xy / Math.sqrt(xx) - Math.abs(c - want) * 0.000001;
      if (rank > score) {
        score = rank;
        best = c;
      }
    }
    for (let i = 0; i < out.length; i++) {
      const channel = out[i];
      for (let j = 0; j < overlap; j++) {
        const mix = (j + 1) / hop;
        channel[dest + j] += mix * (clip[i][best + j] - channel[dest + j]);
      }
      if (dest + hop < len)
        channel.set(
          clip[i].subarray(best + hop, best + Math.min(2 * hop, len - dest)),
          dest + hop,
        );
    }
    if (performance.now() - last >= 32) {
      progress("Adjusting · " + Math.round((dest / len) * 100) + "%");
      await pause();
      check(active);
      last = performance.now();
    }
  }
  return out;
}
async function pitch(clip, semitones, active, progress) {
  const factor = 2 ** (semitones / 12);
  const tracks = await stretch(clip, factor, active, progress);
  if (factor === 1) return tracks;
  const ctx = new OfflineAudioContext(clip.length, clip[0].length, rate);
  const buffer = ctx.createBuffer(clip.length, tracks[0].length, rate);
  tracks.forEach((t, i) => buffer.copyToChannel(t, i));
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = factor;
  source.connect(ctx.destination);
  source.start();
  const out = await ctx.startRendering();
  return tracks.map((_, i) => out.getChannelData(i));
}
export function registerConversion(kit) {
  const {
    tool,
    field,
    files,
    node,
    button,
    download,
    line,
    status,
    number,
    onClose,
    active,
  } = kit;
  for (const [mode, title, cat, info, aliases] of [
    [
      "audio",
      "Audio converter",
      "Audio",
      "Convert music and voice clips to MP3 or WAV.",
      "audio mp3 converter m4a to mp3 wav to mp3 flac to mp3 ogg to mp3 mp3 to wav media converter",
    ],
    [
      "extract",
      "Extract video audio",
      "Video",
      "Save the soundtrack as MP3 or WAV.",
      "video to mp3 mp4 to mp3 mov to mp3 mkv to mp3 webm to mp3 extract audio media converter",
    ],
    [
      "pitch",
      "Pitch shifter",
      "Audio",
      "Shift notes and keep the same duration.",
      "audio pitch semitones key",
    ],
    [
      "tempo",
      "Audio tempo",
      "Audio",
      "Change pace while retaining pitch.",
      "audio tempo speed lecture",
    ],
  ]) {
    tool(
      title,
      cat,
      "music",
      info,
      () => {
        const edit = ["pitch", "tempo"].includes(mode);
        const f = files(
          mode === "extract"
            ? "video/*,.mp4,.m4v,.mov,.webm,.mkv"
            : "audio/*,.mp3,.ogg,.wav,.webm,.m4a,.flac,.aac",
        );
        const adj =
          edit &&
          field(
            mode === "pitch" ? "Semitones (−12 to 12)" : "Tempo (0.5× to 2×)",
            "number",
            mode === "pitch" ? 2 : 1.25,
          );
        const r = line(),
          format = field("Output", ["MP3", "WAV"], edit ? "WAV" : "MP3", r);
        const bitrate = field(
          "MP3 bitrate (kbps)",
          ["96", "128", "160", "192", "256", "320"],
          "192",
          r,
        );
        node(
          "p",
          "Browser-decodable mono or stereo · 64 MiB · " +
            (edit
              ? "90 seconds. Timing and pitch are approximate, particularly for complex music."
              : "180 seconds. Some containers and codecs may require a different browser."),
        );
        const preview = node("audio");
        preview.controls = true;
        preview.hidden = true;
        preview.preload = "metadata";
        const row = line(),
          current = active();
        let rev = 0,
          url,
          blob;
        const reset = () => {
          rev++;
          status();
          bitrate.parentElement.hidden = format.value !== "MP3";
          preview.hidden = true;
          if (url) {
            preview.pause();
            preview.removeAttribute("src");
            preview.load();
            URL.revokeObjectURL(url);
            url = null;
          }
          blob = null;
          save.hidden = cancel.hidden = true;
        };
        const convert = button(
          "Prepare audio",
          async () => {
            reset();
            const id = rev,
              here = () => current() && rev === id;
            const f1 = f.files[0];
            const progress = (msg) => {
              if (here()) status(msg);
            };
            cancel.hidden = false;
            progress("Reading audio track…");
            try {
              let clip = await decodeMedia(f1, edit ? 90 : 180);
              check(here);
              if (mode === "pitch")
                clip = await pitch(clip, number(adj, -12, 12), here, progress);
              if (mode === "tempo")
                clip = await stretch(
                  clip,
                  1 / number(adj, 0.5, 2),
                  here,
                  progress,
                );
              check(here);
              const result =
                format.value === "MP3"
                  ? await mp3(clip, +bitrate.value, here, progress)
                  : new Blob([wav(clip)], { type: "audio/wav" });
              check(here);
              blob = result;
              url = URL.createObjectURL(result);
              preview.src = url;
              preview.volume = 0.45;
              preview.hidden = false;
              save.hidden = false;
              save.textContent = "Download " + format.value;
              const peak = inspect(clip).peak;
              progress(
                (clip[0].length / rate).toFixed(2) +
                  " s · " +
                  result.size.toLocaleString() +
                  " bytes" +
                  (peak === 0 ? " · Silent audio" : ""),
              );
            } catch (e) {
              if (here()) throw e;
            } finally {
              cancel.hidden = true;
            }
          },
          row,
        );
        const save = button(
          "Download",
          () => {
            if (blob) download("MunchKit." + format.value.toLowerCase(), blob);
          },
          row,
          "secondary",
        );
        for (const el of [f, adj, format, bitrate].filter(Boolean))
          el.oninput = reset;
        const cancel = button(
          "Cancel",
          () => {
            if (convert.disabled) {
              reset();
              status("Canceled.");
            }
          },
          row,
          "secondary",
        );
        reset();
        onClose(reset);
      },
      aliases,
    );
  }
}
