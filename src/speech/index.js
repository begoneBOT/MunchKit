import { mountNarration } from "../narration/index.js";
import { extractPages } from "../reader/text.js";

const speechLimit = 120000;
export function localVoices(synth) {
  try {
    return (synth?.getVoices() ?? []).filter((v) => v?.localService === true);
  } catch {
    return [];
  }
}
const voiceKey = (v) => JSON.stringify([v.voiceURI, v.name, v.lang]);

// Explicitly select a verified local voice on every chunk. Cancel rather
// than leave a paused browser queue that might resume after the tool closes.
export function speaker(api, report) {
  const synth = api.speechSynthesis;
  let job = null,
    current = null;
  function stop() {
    const speaking = !!current;
    current = job = null;
    if (speaking) synth.cancel();
    report("idle");
  }
  function fail(message) {
    stop();
    report("error", message);
  }
  function next() {
    if (!job || job.paused) return;
    const voice = localVoices(synth).find((v) => voiceKey(v) === job.key);
    if (!voice) return fail("The selected local voice is unavailable.");
    const part = job.chunks[job.index];
    try {
      const u = new api.SpeechSynthesisUtterance(part.slice(job.offset));
      u.voice = voice;
      if (u.voice?.localService !== true) throw Error();
      u.lang = voice.lang;
      u.rate = job.rate;
      const base = job.offset;
      u.onboundary = (event) => {
        if (current !== u || event.name !== "word") return;
        const at = base + event.charIndex;
        if (
          Number.isInteger(at) &&
          at >= base &&
          at < part.length &&
          !/[\uDC00-\uDFFF]/.test(part[at])
        )
          job.offset = at;
      };
      u.onend = () => {
        if (current !== u) return;
        current = null;
        job.offset = 0;
        if (++job.index === job.chunks.length) {
          job = null;
          report("done");
          return;
        }
        next();
      };
      u.onerror = () => {
        if (current === u)
          fail(
            "The local voice could not play this passage. Try another voice.",
          );
      };
      current = u;
      report("playing", job.index + 1, job.chunks.length, u.text);
      synth.speak(u);
    } catch {
      fail("This browser could not use the selected local voice.");
    }
  }
  return {
    start(text, voice, rate) {
      if (!text.trim()) throw Error("Enter text to play.");
      if (text.length > speechLimit)
        throw Error("Use up to 120,000 characters.");
      if (voice?.localService !== true || !api.SpeechSynthesisUtterance)
        throw Error("Choose an available local voice first.");
      stop();
      const chunks = text.trim().match(/.{1,180}(?=\s|$)|.{1,180}/gsu);
      job = {
        chunks,
        index: 0,
        offset: 0,
        paused: false,
        key: voiceKey(voice),
        rate,
      };
      next();
    },
    pause() {
      if (!current) return;
      current = null;
      job.paused = true;
      synth.cancel();
      report("paused", job.index + 1, job.chunks.length, job.chunks[job.index]);
    },
    resume(rate) {
      if (!job?.paused) return;
      job.rate = rate;
      job.paused = false;
      next();
    },
    verify() {
      if (job && !localVoices(synth).some((v) => voiceKey(v) === job.key))
        fail("Playback stopped because the selected voice disappeared.");
    },
    stop,
  };
}

function reader(kit, pdf) {
  const {
    field,
    node,
    line,
    files,
    selected,
    button,
    number,
    status,
    active,
    onClose,
    openPDF,
  } = kit;
  const alive = active();
  const api = kit.work.ownerDocument.defaultView;
  const synth = api.speechSynthesis;
  const picker = pdf ? files("application/pdf,.pdf") : null;
  const range = pdf ? field("Pages · leave blank for all", "text", "") : null;
  let document,
    closed = false;
  if (pdf) {
    range.placeholder = "1, 3-5";
    node(
      "p",
      "Use a PDF with selectable text, up to 16 MiB. Check the extracted text before playing. Scanned images need OCR first.",
    );
    button("Extract text", async () => {
      const [file] = selected(picker);
      reset();
      picker.disabled = range.disabled = text.disabled = true;
      function check() {
        if (closed || !alive()) throw Error("Closed.");
      }
      try {
        status("Reading PDF…");
        document = await openPDF(file);
        check();
        const pages = await extractPages(document, range.value, check);
        check();
        const value = pages
          .map((p) => p.text)
          .filter(Boolean)
          .join("\n\n");
        if (!value) throw Error("No selectable text found on these pages.");
        if (value.length > speechLimit)
          throw Error("Choose fewer pages to stay within 120,000 characters.");
        text.value = value;
        status("Review the extracted text before playback or WAV export.");
      } finally {
        picker.disabled = range.disabled = text.disabled = false;
        const doc = document;
        document = null;
        await doc?.destroy().catch(() => {});
      }
    });
  }
  const text = field(
    pdf ? "Extracted text · editable" : "Text to read",
    "area",
    "",
  );
  text.rows = 7;
  const row = line();
  const voices = field("Local voice", [], undefined, row);
  const rate = field("Speed (×)", "number", 1, row);
  Object.assign(rate, { min: 0.5, max: 2, step: 0.1 });
  const availability = node("p");
  const actions = line();
  const progress = node("p");
  progress.setAttribute("role", "status");
  const passage = node("div", "", "result");
  const play = button(
    "Play",
    () =>
      player.start(
        text.value,
        list[voices.selectedIndex],
        number(rate, 0.5, 2),
      ),
    actions,
  );
  const pause = button("Pause", () => player.pause(), actions, "secondary");
  const resume = button(
    "Resume",
    () => player.resume(number(rate, 0.5, 2)),
    actions,
  );
  const stop = button("Stop", () => player.stop(), actions, "secondary");
  node(
    "p",
    "System playback supports up to 120,000 characters. Resume repeats the current word or short passage when word tracking is unavailable. Editing text or closing this tool stops playback.",
  );
  let list = [];
  const player = speaker(api, (state, i, n, excerpt) => {
    const busy = state === "playing" || state === "paused";
    play.hidden = busy;
    pause.hidden = state !== "playing";
    resume.hidden = state !== "paused";
    stop.hidden = !busy;
    voices.disabled = busy;
    rate.disabled = state === "playing";
    passage.textContent = excerpt || "";
    progress.textContent = busy
      ? (state === "playing" ? "Playing" : "Paused") + " · " + i + " of " + n
      : state === "done"
        ? "Finished."
        : "";
    if (state === "error") status(i, true);
  });
  function refresh() {
    if (closed || !alive()) return;
    const prior = list[voices.selectedIndex];
    player.verify();
    list = api.SpeechSynthesisUtterance ? localVoices(synth) : [];
    voices.replaceChildren();
    for (const v of list) {
      const opt = node("option", v.name + " · " + v.lang, "", voices);
      opt.value = voiceKey(v);
    }
    if (prior && list.some((v) => voiceKey(prior) === voiceKey(v)))
      voices.value = voiceKey(prior);
    else
      voices.selectedIndex = Math.max(
        0,
        list.findIndex((v) => v.default),
      );
    play.disabled = !list.length;
    availability.textContent = list.length
      ? "Only voices marked local by this browser are offered."
      : "No local playback voice is available. You can still export an English WAV below.";
  }
  const cancelNarration = mountNarration(kit, text, () => player.stop());
  function reset() {
    cancelNarration();
    player.stop();
    text.value = "";
    status();
  }
  text.oninput = () => {
    player.stop();
    status();
  };
  if (pdf) picker.onchange = range.oninput = reset;
  player.stop();
  refresh();
  synth?.addEventListener?.("voiceschanged", refresh);
  onClose(() => {
    closed = true;
    synth?.removeEventListener?.("voiceschanged", refresh);
    player.stop();
    document?.destroy().catch(() => {});
    document = null;
  });
}

const maxTime = 359999999;
export function parseTime(value) {
  const match = /^(?:(\d{2}):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(
    value.trim(),
  );
  if (!match) throw Error("Enter a time such as 00:01:12.500.");
  return (
    Number(match[1] || 0) * 3600000 +
    Number(match[2]) * 60000 +
    Number(match[3]) * 1000 +
    Number(match[4])
  );
}
export function time(ms, srt = false) {
  if (!Number.isInteger(ms) || ms < 0 || ms > maxTime)
    throw Error("Keep cue times between 00:00:00.000 and 99:59:59.999.");
  const pad = (n) => String(Math.floor(n)).padStart(2, "0");
  return (
    [pad(ms / 3600000), pad((ms / 60000) % 60), pad((ms / 1000) % 60)].join(
      ":",
    ) +
    (srt ? "," : ".") +
    String(ms % 1000).padStart(3, "0")
  );
}
export function validate(rows) {
  if (!rows.length || rows.length > 5000) throw Error("Use 1 to 5,000 cues.");
  let last = -1,
    end = 0,
    overlap = 0,
    size = 0;
  const cues = rows.map((row, index) => {
    try {
      const start = parseTime(row.start),
        stop = parseTime(row.end);
      if (stop <= start) throw Error("End time must be after start time.");
      if (start < last) throw Error("Keep start times in ascending order.");
      const text = row.text.trim().replace(/\r\n?/g, "\n");
      if (!text || /\n[ \t]*\n|-->|\0/.test(text))
        throw Error("Enter text without blank lines, nulls or timing arrows.");
      size += text.length;
      if (size > 1000000) throw Error("Use up to one million text characters.");
      if (start < end) overlap++;
      last = start;
      end = Math.max(end, stop);
      return { ...row, text, start, end: stop };
    } catch (e) {
      throw Error("Cue " + (index + 1) + " · " + e.message);
    }
  });
  return { cues, overlap };
}
export function parseCaptions(source) {
  if (source.length > 2000000) throw Error("Use up to two million characters.");
  const blocks = source
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n(?:[ \t]*\n)+/);
  const vtt = /^WEBVTT(?:[ \t\n]|$)/.test(blocks[0]);
  if (vtt && blocks.shift().includes("-->"))
    throw Error("Add a blank line after the WEBVTT header.");
  const rows = [];
  for (const block of blocks) {
    if (vtt && /^(?:NOTE|STYLE|REGION)(?:\s|$)/.test(block)) continue;
    const lines = block.split("\n");
    const id = lines[0].includes("-->") ? "" : lines.shift().trim();
    if (!vtt && id && !/^\d+$/.test(id))
      throw Error("Use numeric SRT cue numbers or include a WEBVTT header.");
    const parts = /^\s*(\S+)\s+-->\s+(\S+)(?:[ \t]+(.*))?$/.exec(
      lines.shift() || "",
    );
    if (!parts)
      throw Error(
        "Check the timestamp line for cue " + (rows.length + 1) + ".",
      );
    rows.push({
      id: vtt ? id : "",
      start: parts[1],
      end: parts[2],
      settings: vtt ? parts[3]?.trim() || "" : "",
      text: lines.join("\n"),
    });
  }
  validate(rows);
  return rows;
}
export function shift(rows, ms) {
  const { cues } = validate(rows);
  return cues.map((row) => ({
    ...row,
    start: time(row.start + ms),
    end: time(row.end + ms),
  }));
}
export function encodeCaptions(rows, srt) {
  const { cues } = validate(rows);
  const blocks = cues.map(({ start, end, id, settings, text }, i) => {
    const prefix = srt ? i + 1 + "\n" : id ? id + "\n" : "";
    const suffix = !srt && settings ? " " + settings : "";
    return (
      prefix +
      time(start, srt) +
      " --> " +
      time(end, srt) +
      suffix +
      "\n" +
      text
    );
  });
  return (srt ? "" : "WEBVTT\n\n") + blocks.join("\n\n") + "\n";
}

function subtitles(kit) {
  const {
    files,
    node,
    button,
    field,
    line,
    selected,
    active,
    status,
    number,
    download,
  } = kit;
  const alive = active();
  const picker = files(".srt,.vtt,text/vtt,application/x-subrip");
  const source = field("Or paste SRT or WebVTT", "area", "");
  source.placeholder = "1\n00:00:01,000 --> 00:00:04,000\nFirst caption";
  source.rows = 4;
  const first = line();
  let rows = [],
    page = 0,
    previous,
    version = 0;
  button("Open pasted text", () => load(source.value), first);
  button(
    "New subtitles",
    () => replace([{ start: time(0), end: time(2000), text: "" }], 0),
    first,
    "secondary",
  );
  const undo = button(
    "Restore previous cues",
    () => {
      if (!previous) return;
      rows = previous.rows;
      page = previous.page;
      previous = null;
      render();
    },
    first,
    "secondary",
  );
  undo.hidden = true;
  node(
    "p",
    "Edit cue times and text below. SRT exports are renumbered. VTT keeps cue IDs and timing settings. File headers, styles, region definitions and comments are omitted. Inline tags stay as text.",
  );
  const controls = line();
  const offset = field("Offset (ms)", "number", 0, controls);
  button(
    "Shift all",
    () => replace(shift(rows, number(offset, -maxTime, maxTime, true)), page),
    controls,
    "secondary",
  );
  button(
    "Validate",
    () => {
      const result = validate(rows);
      status(summary(result));
    },
    controls,
    "secondary",
  );
  const actions = line();
  for (const srt of [true, false])
    button(
      srt ? "Save SRT" : "Save VTT",
      () => {
        const text = encodeCaptions(rows, srt);
        download(
          srt ? "captions.srt" : "captions.vtt",
          new Blob([text], {
            type: srt
              ? "application/x-subrip;charset=utf-8"
              : "text/vtt;charset=utf-8",
          }),
        );
      },
      actions,
    );
  const report = node("p");
  report.setAttribute("role", "status");
  const pager = line();
  const back = button(
    "Previous",
    () => {
      page--;
      render();
    },
    pager,
    "secondary",
  );
  const jump = field("Go to cue", "number", 1, pager);
  button(
    "Go",
    () => {
      page = Math.floor((number(jump, 1, rows.length, true) - 1) / 10);
      render();
    },
    pager,
    "secondary",
  );
  const next = button(
    "Next",
    () => {
      page++;
      render();
    },
    pager,
    "secondary",
  );
  const list = node("div");
  Object.assign(list.style, {
    display: "grid",
    gap: "16px",
    gridTemplateColumns: "minmax(0,1fr)",
  });
  function summary({ cues, overlap }) {
    return (
      cues.length +
      " cues · ends at " +
      time(cues.reduce((n, c) => Math.max(n, c.end), 0)) +
      " · " +
      overlap +
      " overlaps"
    );
  }
  function check() {
    try {
      report.textContent = summary(validate(rows));
    } catch (e) {
      report.textContent = e.message;
    }
  }
  function replace(data, index) {
    version++;
    previous = rows.length ? { rows: rows.map((r) => ({ ...r })), page } : null;
    rows = data;
    page = index;
    render();
  }
  function load(value) {
    const data = parseCaptions(value);
    replace(data, 0);
    source.value = "";
  }
  picker.onchange = async () => {
    const current = ++version;
    try {
      const [file] = selected(picker);
      if (file.size > 4 * 1024 ** 2)
        throw Error("Use a subtitle file up to 4 MiB.");
      const data = await file.arrayBuffer();
      if (current === version && alive()) {
        status();
        let value;
        try {
          value = new TextDecoder("utf-8", { fatal: true }).decode(data);
        } catch {
          throw Error("Save the subtitles in UTF-8 first.");
        }
        load(value);
      }
    } catch (e) {
      if (current === version && alive()) status(e.message, true);
    }
  };
  function render() {
    list.replaceChildren();
    undo.hidden = !previous;
    controls.hidden = actions.hidden = !rows.length;
    pager.hidden = rows.length <= 10;
    report.textContent = "";
    if (!rows.length) return;
    check();
    back.hidden = page === 0;
    next.hidden = page * 10 + 10 >= rows.length;
    jump.value = page * 10 + 1;
    for (let i = page * 10; i < Math.min(rows.length, page * 10 + 10); i++) {
      const row = rows[i];
      const card = node("div", "", "", list);
      Object.assign(card.style, {
        padding: "12px",
        border: "1px solid var(--line)",
        borderRadius: "12px",
        display: "grid",
        gap: "10px",
        gridTemplateColumns: "minmax(0,1fr)",
      });
      const header = node("div", "", "line", card);
      node("b", "Cue " + (i + 1), "", header);
      button(
        "Insert after",
        () => {
          if (rows.length >= 5000) throw Error("Use up to 5,000 cues.");
          const start = parseTime(row.end);
          const data = rows.slice();
          data.splice(i + 1, 0, {
            start: time(start),
            end: time(start + 2000),
            text: "",
          });
          replace(data, Math.floor((i + 1) / 10));
        },
        header,
        "secondary",
      );
      button(
        "Remove",
        () => {
          const data = rows.filter((_, j) => j !== i);
          replace(
            data,
            Math.max(0, Math.min(page, Math.floor((data.length - 1) / 10))),
          );
        },
        header,
        "secondary",
      );
      const timing = node("div", "", "line", card);
      for (const [key, label] of [
        ["start", "Start"],
        ["end", "End"],
        ["text", "Caption"],
      ]) {
        const body = key === "text";
        const input = field(
          label,
          body ? "area" : "text",
          row[key],
          body ? card : timing,
        );
        if (body) input.rows = 2;
        input.oninput = () => {
          version++;
          row[key] = input.value;
          status();
          report.textContent = "Edited · validate before saving.";
        };
      }
    }
  }
  render();
}

export function registerSpeech(kit) {
  kit.tool(
    "Text to speech",
    "Audio",
    "audio-lines",
    "Listen with a local voice or export an English WAV.",
    () => reader(kit, false),
    "tts text to wav text to audio read aloud",
  );
  kit.tool(
    "PDF read aloud",
    "PDF",
    "file-text",
    "Listen to selected pages or export an English WAV.",
    () => reader(kit, true),
    "pdf to wav pdf to audio text to speech",
  );
  kit.tool(
    "Subtitle editor",
    "Video",
    "film",
    "Edit and shift captions in SRT or WebVTT.",
    () => subtitles(kit),
    "caption editor subtitles timing offset convert vtt",
  );
}
