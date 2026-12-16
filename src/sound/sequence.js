import { rate, inspect } from "./engine.js";
export const scales = {
  "C major": [72, 71, 69, 67, 65, 64, 62, 60],
  "A minor": [69, 67, 65, 64, 62, 60, 59, 57],
  "D minor": [74, 72, 70, 69, 67, 65, 64, 62],
  "G major": [79, 78, 76, 74, 72, 71, 69, 67],
};
export const timbres = ["Glass", "Pluck", "Pixel", "Soft"];
const drums = ["Kick", "Snare", "Hi-hat", "Zap"];
const sets = {
  "Porch lights": [
    [7, 0, 10],
    [5, 3, 8],
    [3, 6, 12],
    [0, 14],
    [8, 0, 6, 10],
    [9, 4, 12],
    [10, 2, 6, 10, 14],
  ],
  Arcade: [
    [7, 0, 8],
    [3, 1, 9],
    [5, 4],
    [2, 5],
    [0, 11, 12],
    [8, 0, 4, 8],
    [10, 2, 6, 10],
    [11, 14],
  ],
  "Side street": [
    [7, 0, 7],
    [4, 3, 14],
    [5, 6],
    [3, 9, 12],
    [8, 0, 3, 8, 11],
    [9, 4, 12],
    [10, 0, 2, 4, 6, 8, 10, 12, 14],
  ],
  Blank: [],
};
export const presets = Object.keys(sets);
export function pattern(name) {
  const rows = Array.from({ length: 12 }, () => Array(16).fill(false));
  for (const [row, ...hits] of sets[name])
    for (const hit of hits) rows[row][hit] = true;
  return rows;
}
export function labels(scale) {
  const names = [
    "C",
    "C♯",
    "D",
    "D♯",
    "E",
    "F",
    "F♯",
    "G",
    "G♯",
    "A",
    "B♭",
    "B",
  ];
  return [
    ...scales[scale].map((n) => names[n % 12] + (Math.floor(n / 12) - 1)),
    ...drums,
  ];
}
export function ticks(bpm, swing) {
  if (
    !Number.isFinite(bpm) ||
    bpm < 60 ||
    bpm > 200 ||
    !Number.isFinite(swing) ||
    swing < 0 ||
    swing > 40
  )
    throw Error("Use 60–200 BPM and 0–40% swing.");
  const samples = (rate * 15) / bpm;
  return Array.from({ length: 17 }, (_, n) =>
    Math.round((n + (n % 2 ? swing / 100 : 0)) * samples),
  );
}

function sound(index, note, voice, length) {
  const hz = 440 * 2 ** (((note ?? 69) - 69) / 12),
    sample = new Float32Array(length);
  const sin = (n) => Math.sin(2 * Math.PI * n);
  let seed = 164723 + index,
    previous = 0;
  for (let i = 0; i < length; i++) {
    const t = i / rate,
      f = t * hz;
    // Deterministic percussion so the download matches playback.
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    let value;
    if (index === 8)
      value =
        0.96 * Math.exp(-t * 17) * sin(51 * t + 2.2 * (1 - Math.exp(-45 * t)));
    else if (index === 9)
      value = (0.42 * noise + 0.3 * sin(193 * t)) * Math.exp(-t * 22);
    else if (index === 10)
      value = 0.24 * (noise - previous) * Math.exp(-t * 55);
    else if (index === 11)
      value =
        0.48 * sin(114 * t + 94 * (1 - Math.exp(-14 * t))) * Math.exp(-t * 13);
    else if (voice === "Pixel")
      value =
        0.46 * (sin(f) + sin(3 * f) / 3 + sin(5 * f) / 5) * Math.exp(-t * 6);
    else if (voice === "Pluck")
      value =
        0.62 *
        (sin(f) + 0.42 * sin(2 * f) + 0.16 * sin(3 * f)) *
        Math.exp(-t * 16);
    else if (voice === "Soft")
      value = 0.57 * (sin(f) + 0.2 * sin(f * 1.008)) * Math.exp(-t * 3);
    else
      value =
        0.54 *
        (sin(f) + 0.33 * sin(2.008 * f) + 0.17 * sin(3.98 * f)) *
        Math.exp(-t * 8);
    const edge = Math.min(
      1,
      i / (index < 8 ? 130 : 14),
      (length - 1 - i) / 300,
    );
    sample[i] = value * edge;
    previous = noise;
  }
  return sample;
}
export function sequence(rows, { bpm, swing, scale, voice, volume }) {
  const at = ticks(bpm, swing);
  if (
    !Object.hasOwn(scales, scale) ||
    !timbres.includes(voice) ||
    !Number.isFinite(volume) ||
    volume < 1 ||
    volume > 100
  )
    throw Error("Choose an instrument, scale and volume from 1–100%.");
  if (
    rows.length !== 12 ||
    rows.some((r) => r.length !== 16) ||
    !rows.some((r) => r.some(Boolean))
  )
    throw Error("Select at least one square before playing or saving.");
  const bar = new Float32Array(at[16]);
  for (let row = 0; row < rows.length; row++) {
    if (!rows[row].some(Boolean)) continue;
    const length = Math.min(Math.round(0.42 * rate), at[2]);
    const hit = sound(row, scales[scale][row], voice, length);
    for (let j = 0; j < 16; j++)
      if (rows[row][j]) {
        const n = Math.min(length, bar.length - at[j]);
        for (let i = 0; i < n; i++)
          bar[at[j] + i] += hit[i] * Math.min(1, (n - 1 - i) / 240);
      }
  }
  const factor = volume / 100 / Math.max(1, inspect([bar]).peak);
  for (let i = 0; i < bar.length; i++) bar[i] *= factor;
  return { bar, at };
}
export function repeatBar(bar, count) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 8 ||
    bar.length > 4 * rate
  )
    throw Error("Save 1–8 bars.");
  const out = new Float32Array(bar.length * count);
  for (let i = 0; i < count; i++) out.set(bar, bar.length * i);
  return out;
}
