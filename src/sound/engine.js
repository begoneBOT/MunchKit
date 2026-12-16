// A clip is one or two parallel arrays of linear PCM, at a common sample rate.
export const rate = 44100;
// An AudioEncoder constructor does not imply support for AAC. Ask about
// the actual mono/stereo profile before offering a downloadable ringtone.
export async function ringtoneAAC(channels, encoder = globalThis.AudioEncoder) {
  const config = {
    codec: "mp4a.40.2",
    numberOfChannels: channels,
    sampleRate: rate,
    bitrate: channels === 1 ? 96000 : 160000,
  };
  try {
    return (await encoder?.isConfigSupported?.(config))?.supported
      ? config
      : null;
  } catch {
    return null;
  }
}
export function checkSize(length, sr = rate) {
  if (!Number.isInteger(length) || length < 1 || length > sr * 180)
    throw Error(
      "Use 0–180 seconds of nonempty audio, including gaps and speed changes.",
    );
  return length;
}

export function inspect(clip) {
  let peak = 0,
    sum = 0;
  for (const ch of clip)
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      peak = Math.max(peak, Math.abs(x));
      sum += x * x;
    }
  if (!Number.isFinite(sum))
    throw Error("This audio contains invalid samples.");
  return { peak, rms: Math.sqrt(sum / (clip.length * clip[0].length)) };
}

export function wav(clip, sr = rate) {
  const channels = clip.length,
    samples = checkSize(clip[0].length, sr),
    frame = channels * 2;
  const bytes = new ArrayBuffer(44 + frame * samples);
  const view = new DataView(bytes);
  const write = (i, s) => {
    for (let j = 0; j < s.length; j++) view.setUint8(i + j, s.charCodeAt(j));
  };
  const short = (i, x) => view.setUint16(i, x, true);
  const long = (i, x) => view.setUint32(i, x, true);
  write(0, "RIFF");
  long(4, bytes.byteLength - 8);
  write(8, "WAVEfmt ");
  long(16, 16);
  short(20, 1);
  short(22, channels);
  long(24, sr);
  long(28, frame * sr);
  short(32, frame);
  short(34, 16);
  write(36, "data");
  long(40, bytes.byteLength - 44);
  for (let i = 0, k = 44; i < samples; i++)
    for (let c = 0; c < channels; c++, k += 2) {
      const x = Math.min(1, Math.max(-1, clip[c][i]));
      view.setInt16(k, Math.round(x * (x < 0 ? 32768 : 32767)), true);
    }
  return bytes;
}

function concatenate(tracks, gap, sr) {
  const n = checkSize(
    tracks.reduce((sum, t) => sum + t[0].length, 0) + gap * (tracks.length - 1),
    sr,
  );
  return Array.from(
    { length: Math.max(...tracks.map((t) => t.length)) },
    (_, k) => {
      const out = new Float32Array(n);
      let at = 0;
      for (const t of tracks) {
        out.set(t[k] ?? t[0], at);
        at += t[0].length + gap;
      }
      return out;
    },
  );
}

function strip(clip, db, ms, sr) {
  const threshold = 10 ** (db / 20),
    min = Math.round((ms * sr) / 1000),
    n = clip[0].length;
  const out = clip.map(() => new Float32Array(n));
  let kept = 0,
    from = 0,
    last = 0;
  // Keep both channels aligned. A quiet run ends when either channel becomes audible.
  for (let i = 0; i <= n; i++) {
    if (
      i < n &&
      Math.abs(clip[0][i]) < threshold &&
      (!clip[1] || Math.abs(clip[1][i]) < threshold)
    )
      continue;
    if (i - last >= min) {
      for (let c = 0; c < clip.length; c++)
        out[c].set(clip[c].subarray(from, last), kept);
      kept += last - from;
      from = i;
    }
    last = i + 1;
  }
  if (!kept && from === n)
    throw Error("All audio is below the threshold. Try a lower threshold.");
  return out.map((ch, c) => {
    ch.set(clip[c].subarray(from), kept);
    return ch.subarray(0, kept + n - from);
  });
}

function gate(clip, db, cutoff, sr) {
  // Linked, smoothed downward gate after a one-pole high-pass filter.
  const out = clip.map((x) => new Float32Array(x.length)),
    a = Math.exp((-2 * Math.PI * cutoff) / sr);
  const threshold = 10 ** (db / 20),
    release = Math.exp(-1 / (sr * 0.06)),
    attack = 1 - Math.exp(-1 / (sr * 0.002));
  let envelope = 0,
    gain = 0;
  for (let i = 0; i < clip[0].length; i++) {
    envelope *= release;
    for (let c = 0; c < clip.length; c++) {
      const x = clip[c],
        y = out[c];
      y[i] = i ? a * (y[i - 1] + x[i] - x[i - 1]) : x[0];
      envelope = Math.max(envelope, Math.abs(y[i]));
    }
    const target = Math.min(1, (envelope / threshold) ** 2);
    gain += (target - gain) * (target > gain ? attack : 1 - release);
    // Delay scaling by one frame to preserve the previous unscaled filter state.
    if (i) for (let c = 0; c < out.length; c++) out[c][i - 1] *= gain;
  }
  for (const ch of out) ch[ch.length - 1] *= gain;
  return out;
}

export function edit(tracks, mode, p = {}, sr = rate) {
  const clip = tracks[0],
    n = clip[0].length;
  switch (mode) {
    case "join":
      return concatenate(tracks, Math.round(p.gap * sr), sr);
    case "trim": {
      const start = Math.round(p.start * sr),
        end = p.end === undefined ? n : Math.round(p.end * sr);
      if (start < 0 || end > n || start >= end)
        throw Error(
          "Choose a section inside the clip with its end after its start.",
        );
      return clip.map((x) => x.subarray(start, end));
    }
    case "reverse":
      return clip.map((x) => x.slice().reverse());
    case "fade": {
      const a = Math.round(p.intro * sr),
        b = Math.round(p.outro * sr);
      if (a > n || b > n) throw Error("Each fade must fit inside this clip.");
      return clip.map((x) =>
        x.map(
          (v, i) => v * Math.min(1, a ? i / a : 1, b ? (n - 1 - i) / b : 1),
        ),
      );
    }
    case "volume":
    case "normalize": {
      const scale =
        10 ** (p.db / 20) /
        (mode === "normalize" ? inspect(clip).peak || 1 : 1);
      return clip.map((x) => x.map((v) => v * scale));
    }
    case "channels": {
      const [left, right = left] = clip;
      if (p.split === "Stereo") return [left, right];
      if (p.split === "Left only") return [left];
      if (p.split === "Right only") return [right];
      return [left.map((v, i) => (v + right[i]) / 2)];
    }
    case "silence":
      return strip(clip, p.db, p.ms, sr);
    case "clean":
      return gate(clip, p.db, p.cutoff, sr);
    default:
      return clip;
  }
}

const tau = 2 * Math.PI;
export function synth(mode, p, random = Math.random) {
  const dual = mode === "beats",
    keys = p.keys?.toUpperCase().replace(/\s/g, "");
  if (mode === "dtmf" && !/^[0-9ABCD*#]{1,64}$/.test(keys || ""))
    throw Error("Enter 1–64 keypad symbols using 0–9, A–D, * or #.");
  const duration = keys
    ? (keys.length * p.ms + (keys.length - 1) * p.pause) / 1000
    : p.seconds;
  const length = checkSize(Math.round(duration * rate));
  const sine = (x) => Math.sin(tau * x);
  return Array.from({ length: dual ? 2 : 1 }, (_, c) => {
    const ch = new Float32Array(length);
    let brown = 0;
    const pink = new Float64Array(12);
    for (let i = 0; i < length; i++) {
      const t = i / rate,
        phase = (p.hz + c * (p.offset ?? 0)) * t;
      let v = 0,
        edge = Math.min(1, i / 220, (length - 1 - i) / 220);
      switch (mode) {
        case "tone":
          switch (p.wave) {
            case "Triangle":
              v = 1 - 4 * Math.abs((phase % 1) - 0.5);
              break;
            case "Square":
              v = phase % 1 < 0.5 ? 1 : -1;
              break;
            case "Sawtooth":
              v = 2 * (phase % 1) - 1;
              break;
            default:
              v = sine(phase);
          }
          break;
        case "beats":
          v = sine(phase);
          break;
        case "noise": {
          const x = random() * 2 - 1;
          if (p.color === "Brown")
            v = brown = Math.max(-1, Math.min(1, 0.992 * brown + x * 0.07));
          else if (p.color === "Pink") {
            // Random sources changing at octave intervals.
            const j = 31 - Math.clz32((i + 1) & -(i + 1));
            if (j < pink.length) pink[j] = random() * 2 - 1;
            v = x;
            for (let k = 0; k < pink.length; k++) v += pink[k];
            v = Math.max(-1, Math.min(1, v / 6));
          } else v = x;
          break;
        }
        case "sweep":
          v = sine(phase + ((p.endHz - p.hz) * t * t) / (2 * duration));
          break;
        case "click": {
          const beat = (t * p.bpm) / 60,
            elapsed = ((beat % 1) * 60) / p.bpm;
          const accent = Math.floor(beat) % p.bar === 0;
          v =
            sine(elapsed * (accent ? 1320 : 880)) *
            Math.exp(-elapsed * 85) *
            (accent ? 1 : 0.65);
          break;
        }
        case "dtmf": {
          const period = p.ms + p.pause,
            pos = t * 1000,
            elapsed = pos % period;
          const k = "123A456B789C*0#D".indexOf(keys[Math.floor(pos / period)]);
          edge = Math.max(0, Math.min(1, elapsed / 4, (p.ms - elapsed) / 4));
          v =
            (sine((elapsed * [697, 770, 852, 941][k >> 2]) / 1000) +
              sine((elapsed * [1209, 1336, 1477, 1633][k % 4]) / 1000)) /
            2;
          break;
        }
        case "chime": {
          const beat = (t * 4) / duration,
            u = beat % 1;
          const note = [0, 4, 7, 12][
            p.pattern === "Falling" ? 3 - Math.floor(beat) : Math.floor(beat)
          ];
          const a = ((u * duration) / 4) * p.hz * 2 ** (note / 12);
          v =
            (0.8 * sine(a) + 0.2 * sine(a * 2)) *
            Math.exp(-u * 4) *
            Math.min(1, (1 - u) * 40);
          break;
        }
      }
      ch[i] = (v * edge * p.level) / 100;
    }
    return ch;
  });
}
