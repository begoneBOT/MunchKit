import { edit, inspect } from "../sound/engine.js";

// Fixed-rate PCM makes the same millisecond placement work across input formats.
export const rate = 32000;
export const secondsLimit = 90;

export function finish(clip, normalize = false) {
  const { peak } = inspect(clip);
  if (peak < 1e-6)
    throw Error("The result is silent. Check the track levels and timing.");
  // Apply the same gain to every channel. Avoid introducing a compressor.
  const scale = normalize ? 10 ** (-1 / 20) / peak : Math.min(1, 0.98 / peak);
  if (scale !== 1)
    for (const ch of clip) for (let i = 0; i < ch.length; i++) ch[i] *= scale;
  return { clip, gain: 20 * Math.log10(scale) };
}

export function mix(
  a,
  b,
  length,
  { offset = 0, base = 100, extra = 100, fade = 0 } = {},
) {
  if (!Number.isInteger(length) || length < 1 || length > rate * secondsLimit)
    throw Error("Use a video up to 90 seconds.");
  if (!base && !extra) throw Error("Raise at least one track level.");
  const start = Math.round((offset * rate) / 1000);
  const first = Math.max(start, 0),
    last = Math.min(start + b[0].length, length);
  if (extra && last <= first)
    throw Error(
      "Track B falls outside the video. Move its offset closer to zero.",
    );
  const ramp = Math.min(
    Math.round((fade * rate) / 1000),
    Math.floor((last - first) / 2),
  );
  const out = Array.from({ length: Math.max(a.length, b.length) }, (_, c) => {
    const result = new Float32Array(length);
    const main = a[c] ?? a[0],
      other = b[c] ?? b[0];
    if (base)
      for (let i = 0; i < Math.min(main.length, length); i++)
        result[i] = (main[i] * base) / 100;
    for (let i = first; i < last; i++) {
      const edge =
        ramp > 0 ? Math.min(1, (i - first) / ramp, (last - 1 - i) / ramp) : 1;
      result[i] += ((other[i - start] * extra) / 100) * edge;
    }
    return result;
  });
  return finish(out);
}

// Second-order notch at the selected mains frequency. Narrow enough to
// preserve the rest of the voice band. Each channel gets independent state.
export function notch(samples, hz) {
  const angle = (2 * Math.PI * hz) / rate;
  const alpha = Math.sin(angle) / (2 * 12);
  const b0 = 1 / (1 + alpha),
    b1 = -2 * Math.cos(angle) * b0,
    a2 = (1 - alpha) * b0;
  const out = new Float32Array(samples.length);
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i],
      y = b0 * (x + x2) + b1 * (x1 - y1) - a2 * y2;
    out[i] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
  return out;
}

export function clean(
  clip,
  { hz = 0, cutoff = 80, db = -40, wet = 100, normalize = false } = {},
) {
  const filtered = hz ? clip.map((ch) => notch(ch, hz)) : clip;
  const out = edit([filtered], "clean", { cutoff, db }, rate);
  for (let c = 0; c < out.length; c++) {
    const x = clip[c],
      y = out[c];
    for (let i = 0; i < y.length; i++)
      y[i] = x[i] + ((y[i] - x[i]) * wet) / 100;
  }
  return finish(out, normalize);
}

// Positive lag places the first sample of B later on A's timeline.
// For a clap at 2 seconds in A and 1.8 in B, B moves right by 200 ms.
function windowAt(a, b, lag) {
  const from = Math.max(0, lag),
    other = Math.max(0, -lag);
  return { from, other, count: Math.min(a.length - from, b.length - other) };
}

function mono(clip) {
  if (clip.length === 1) return clip[0];
  const [l, r] = clip,
    mid = l.map((x, i) => (x + r[i]) * 0.5);
  // If left and right nearly cancel, fall back to the louder channel.
  const left = inspect([l]).rms,
    right = inspect([r]).rms;
  return inspect([mid]).rms < 0.05 * Math.max(left, right)
    ? left >= right
      ? l
      : r
    : mid;
}

const hop = 256; // 8 ms
function features(samples) {
  const energy = new Float32Array(Math.floor(samples.length / hop));
  // Small box filter followed by decimation for the waveform refinement.
  const wave = new Float32Array(Math.floor(samples.length / 8));
  for (let i = 0; i < wave.length; i++) {
    let total = 0;
    for (let j = i * 8; j < i * 8 + 8; j++) total += samples[j];
    wave[i] = total / 8;
  }
  let sum = 0,
    sum2 = 0;
  for (let i = 0; i < energy.length; i++) {
    let power = 0;
    for (let j = i * hop; j < i * hop + hop; j++) power += samples[j] ** 2;
    const level = Math.sqrt(power / hop);
    energy[i] = level;
    sum += level;
    sum2 += level ** 2;
  }
  if (sum2 / energy.length < 1e-10)
    throw Error("A track is silent. Choose clips with a shared sound.");
  const variation = 1 - sum ** 2 / (energy.length * sum2);
  if (variation < 0.00001)
    throw Error("The sound is too steady to locate a reliable match.");
  return { energy, wave };
}

// Pearson correlation on the shared time interval only. Searching the
// activity envelope first avoids scanning the full PCM at every offset.
function correlation(a, b, lag, stride = 1) {
  const { from, other, count } = windowAt(a, b, lag);
  let sx = 0,
    sy = 0,
    xx = 0,
    yy = 0,
    xy = 0,
    n = 0;
  for (let i = 0; i < count; i += stride) {
    const x = a[from + i],
      y = b[other + i];
    sx += x;
    sy += y;
    xx += x * x;
    yy += y * y;
    xy += x * y;
    n++;
  }
  const variance = (xx - (sx * sx) / n) * (yy - (sy * sy) / n);
  return variance > 1e-18 ? (xy - (sx * sy) / n) / Math.sqrt(variance) : 0;
}

export function sync(a, b, searchSeconds = 10) {
  if (
    !Number.isFinite(searchSeconds) ||
    searchSeconds <= 0 ||
    searchSeconds > 30
  )
    throw Error("Use a search range up to 30 seconds.");
  const shorter = Math.min(a[0].length, b[0].length);
  if (shorter < rate)
    throw Error("Use two recordings of at least one second each.");
  const A = features(mono(a)),
    B = features(mono(b));
  // Avoid impressive but accidental correlations on tiny edge segments.
  const floor = Math.max(
    Math.ceil((0.75 * rate) / hop),
    Math.ceil((0.2 * shorter) / hop),
  );
  const max = Math.floor((searchSeconds * rate) / hop);
  const offsets = [];
  for (let lag = -max; lag <= max; lag++) {
    if (windowAt(A.energy, B.energy, lag).count < floor) continue;
    const score = correlation(A.energy, B.energy, lag);
    offsets.push({ lag, score });
  }
  offsets.sort((a, b) => b.score - a.score);
  if (!offsets.length || offsets[0].score < 0.25)
    throw Error(
      "No strong shared sound found. Try a wider range or a clearer recording.",
    );
  const peaks = [];
  for (const candidate of offsets) {
    if (peaks.every((p) => Math.abs(p.lag - candidate.lag) > 10))
      peaks.push(candidate);
    if (peaks.length === 5) break;
  }
  const stride = Math.max(1, Math.floor(shorter / 8 / 6000));
  // Allow inverted microphone polarity. A strong waveform match can
  // disambiguate similar beats that have almost identical loudness.
  for (const item of peaks) {
    const center = (item.lag * hop) / 8;
    item.waveScore = 0;
    for (let shift = center - 48; shift <= center + 48; shift++) {
      if (Math.abs(shift) > (searchSeconds * rate) / 8) continue;
      const score = Math.abs(correlation(A.wave, B.wave, shift, stride));
      if (score > item.waveScore) {
        item.waveScore = score;
        item.refined = shift;
      }
    }
    item.rank = item.score + 0.65 * item.waveScore;
  }
  peaks.sort((x, y) => y.rank - x.rank);
  const best = peaks[0];
  const precise = best.waveScore >= 0.25;
  if (
    (!precise && best.score < 0.67) ||
    (peaks[1] && best.rank - peaks[1].rank < 0.055)
  )
    throw Error(
      "Several offsets sound alike or the match is weak. Try clips with a distinct shared event.",
    );
  const offset = Math.round(
    ((precise ? best.refined * 8 : best.lag * hop) * 1000) / rate,
  );
  const shared = windowAt(a[0], b[0], (offset * rate) / 1000);
  return {
    offset,
    score: Math.min(1, best.score),
    precise,
    overlap: shared.count / rate,
  };
}

export function comparison(a, b, offset) {
  const first = mono(a),
    second = mono(b);
  const { from, other, count } = windowAt(
    first,
    second,
    Math.round((offset * rate) / 1000),
  );
  if (count <= 0) throw Error("The tracks do not overlap. Check the offset.");
  return [first.slice(from, from + count), second.slice(other, other + count)];
}
