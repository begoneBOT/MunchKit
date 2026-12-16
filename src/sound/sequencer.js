import { rate, wav } from "./engine.js";
import {
  presets,
  pattern,
  sequence,
  repeatBar,
  timbres,
  scales,
  labels,
} from "./sequence.js";

export function sequencer({
  field,
  node,
  line,
  button,
  number,
  download,
  onClose,
  status,
  active,
}) {
  const live = active();
  const setup = line();
  const preset = field("Pattern", presets, undefined, setup);
  const scale = field("Scale", Object.keys(scales), undefined, setup);
  const voice = field("Lead", timbres, undefined, setup);
  const bars = field(
    "Bars",
    Array.from({ length: 8 }, (_, i) => String(i + 1)),
    "2",
    setup,
  );
  const params = line();
  function param(title, value, min, max) {
    const el = field(title, "number", value, params);
    Object.assign(el, { min, max, step: 1 });
    return el;
  }
  const bpm = param("Tempo (BPM)", 112, 60, 200);
  const swing = param("Swing (%)", 12, 0, 40);
  const volume = param("Volume (%)", 32, 1, 100);
  const loop = field("Loop playback", "checkbox", undefined, params);
  loop.checked = true;
  const wrap = node("div", "", "sound-roll");
  const pad = node("div", "", "sound-pad", wrap);
  pad.setAttribute("role", "group");
  pad.setAttribute("aria-label", "16-step musical pattern");
  const cells = [],
    tracks = [],
    heads = [];
  let rows = pattern(preset.value);
  node("span", "Step", "sound-axis", pad);
  for (let j = 0; j < 16; j++)
    heads.push(node("span", String(j + 1), j % 4 ? "" : "beat", pad));
  for (let r = 0; r < 12; r++) {
    if (r === 8) node("span", "", "split", pad);
    tracks.push(node("span", undefined, "sound-axis", pad));
    const row = [];
    for (let j = 0; j < 16; j++) {
      const key = node("button", undefined, j % 4 ? "" : "beat", pad);
      key.type = "button";
      key.tabIndex = r === 0 && j === 0 ? 0 : -1;
      if (r >= 8)
        key.style.setProperty("--pad", r === 11 ? "#caa1fb" : "#ffac73");
      key.onfocus = () => {
        const prior = pad.querySelector("button[tabindex='0']");
        if (prior) prior.tabIndex = -1;
        key.tabIndex = 0;
      };
      key.onclick = () => {
        rows[r][j] = !rows[r][j];
        key.setAttribute("aria-pressed", rows[r][j]);
        changed();
      };
      key.onkeydown = (e) => {
        const offsets = {
          ArrowRight: [0, 1],
          ArrowLeft: [0, -1],
          ArrowUp: [-1, 0],
          ArrowDown: [1, 0],
        };
        if (!Object.hasOwn(offsets, e.key)) return;
        const [dy, dx] = offsets[e.key];
        e.preventDefault();
        cells[(r + dy + 12) % 12][(j + dx + 16) % 16].focus();
      };
      row.push(key);
    }
    cells.push(row);
  }
  function paint() {
    labels(scale.value).forEach((name, r) => {
      tracks[r].textContent = name;
      cells[r].forEach((key, j) => {
        const label = name + " · step " + (j + 1);
        key.setAttribute("aria-label", label);
        key.setAttribute("aria-pressed", rows[r][j]);
        key.title = label;
      });
    });
  }
  const controls = line();
  const read = () =>
    sequence(rows, {
      bpm: number(bpm, 60, 200, true),
      swing: number(swing, 0, 40, true),
      volume: number(volume, 1, 100, true),
      voice: voice.value,
      scale: scale.value,
    });
  const play = button(
    "Play",
    async () => {
      if (current) {
        stop();
        return;
      }
      const data = read();
      if (!globalThis.AudioContext)
        throw Error(
          "This browser cannot play synthesized audio. Download the WAV to listen.",
        );
      context ??= new AudioContext();
      await context.resume();
      if (live()) start(data);
    },
    controls,
  );
  button(
    "Download WAV",
    () => {
      const { bar } = read();
      const samples = repeatBar(bar, +bars.value);
      download(
        "sequence.wav",
        new Blob([wav([samples])], { type: "audio/wav" }),
      );
    },
    controls,
    "secondary",
  );
  button(
    "Clear",
    () => {
      stop();
      rows = pattern("Blank");
      paint();
    },
    controls,
    "secondary",
  );
  button(
    "Reset",
    () => {
      stop();
      rows = pattern(preset.value);
      paint();
    },
    controls,
    "secondary",
  );
  const duration = node("output", undefined, "", controls);
  node(
    "small",
    "Toggle squares to layer notes, drums and the zap effect. Move with arrow keys and press Space to toggle. Four steps make a beat. Reset restores the chosen pattern. Loop repeats playback only.",
    "file-hint",
  );
  let context,
    current,
    cursor = -1,
    frame,
    timer;
  function mark(next) {
    if (next === cursor) return;
    if (cursor >= 0) {
      heads[cursor].classList.remove("playing");
      cells.forEach((row) => row[cursor].classList.remove("current"));
    }
    cursor = next;
    if (cursor >= 0) {
      heads[cursor].classList.add("playing");
      cells.forEach((row) => row[cursor].classList.add("current"));
    }
  }
  function animate() {
    if (!current) return;
    const { started, bar, at } = current;
    const pos =
      Math.max(0, (context.currentTime - started) * rate) % bar.length;
    mark(at.findIndex((t) => t > pos) - 1);
    frame = requestAnimationFrame(animate);
  }
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (current) {
      // Briefly ramp out on live edits to prevent abrupt sample jumps.
      const { source, gain } = current;
      const from = context.currentTime;
      gain.gain.cancelScheduledValues(from);
      gain.gain.setValueAtTime(gain.gain.value, from);
      gain.gain.linearRampToValueAtTime(0, from + 0.009);
      source.onended = () => {
        source.disconnect();
        gain.disconnect();
      };
      source.stop(from + 0.009);
      current = null;
    }
    play.textContent = "Play";
    mark(-1);
  }
  function start({ bar, at }) {
    const previous = current;
    const now = context.currentTime;
    const phase = previous
      ? Math.max(0, ((now - previous.started) * rate) / previous.bar.length)
      : 0;
    const count = +bars.value;
    const offset =
      ((loop.checked || phase < count ? phase : 0) * bar.length) / rate;
    const source = context.createBufferSource();
    const buffer = context.createBuffer(1, bar.length, rate);
    buffer.copyToChannel(bar, 0);
    source.buffer = buffer;
    source.loop = true;
    const gain = context.createGain();
    if (previous) {
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(1, now + 0.009);
    }
    source.connect(gain);
    gain.connect(context.destination);
    stop();
    const started = now - offset;
    current = { source, started, bar, at, gain };
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
      if (current?.source === source) {
        current = null;
        stop();
      }
    };
    source.start(now, offset % buffer.duration);
    if (!loop.checked) source.stop(started + count * buffer.duration);
    play.textContent = "Stop";
    animate();
  }
  function changed() {
    status();
    const tempo = bpm.valueAsNumber;
    duration.textContent =
      tempo >= 60 && tempo <= 200
        ? ((+bars.value * 240) / tempo).toFixed(2) + " s WAV"
        : "";
    clearTimeout(timer);
    if (current)
      timer = setTimeout(() => {
        if (!live()) return;
        try {
          start(read());
        } catch (e) {
          stop();
          status(e.message, true);
        }
      }, 65);
  }
  for (const el of [voice, bpm, swing, volume, bars, loop])
    el.oninput = changed;
  scale.onchange = () => {
    paint();
    changed();
  };
  preset.onchange = () => {
    rows = pattern(preset.value);
    paint();
    changed();
  };
  onClose(() => {
    stop();
    context?.close().catch(() => {});
  });
  paint();
  changed();
}
