import { packLink } from "../packs.js";
import { paper } from "../documents/index.js";
import { encodeCaptions, parseTime } from "../speech/index.js";
import { decodeClip, voicePack } from "./engine.js";
import * as pin from "./pin.js";

const languages = {
  English: "en",
  Hindi: "hi",
  "Auto-detect": "auto",
  Spanish: "es",
  French: "fr",
  German: "de",
  Italian: "it",
  Portuguese: "pt",
  Persian: "fa",
  Arabic: "ar",
  Chinese: "zh",
  Japanese: "ja",
  Korean: "ko",
  Russian: "ru",
  Dutch: "nl",
  Turkish: "tr",
  Urdu: "ur",
  Bengali: "bn",
  Vietnamese: "vi",
};

export function registerTranscript(kit) {
  const {
    tool,
    node,
    files,
    button,
    field,
    status,
    active,
    line,
    onClose,
    textFile,
  } = kit;
  let engine;
  tool(
    "Transcribe audio & video",
    "Audio",
    "audio-lines",
    "Edit a local transcript and export text, captions or a PDF.",
    () => {
      const current = active();
      const source = files(
        "audio/*,video/*,.wav,.mp3,.flac,.m4a,.ogg,.aac,.mp4,.m4v,.mov,.mkv,.webm",
      );
      node(
        "small",
        "Choose one clear recording with a browser-readable audio track, up to 5 minutes and 64 MiB.",
        "file-hint",
      );
      const setup = node("div", "", "mk-pack");
      packLink(setup, pin, "voice");
      const pack = field(
        "Select the downloaded pack",
        "file",
        undefined,
        setup,
      );
      pack.accept = ".pack";
      node(
        "small",
        "Save the multilingual Whisper tiny model once. Select the saved pack offline whenever you need it. Only the verified model stays in this tab until reload.",
        "file-hint",
        setup,
      );
      const loaded = line();
      node("span", "Voice pack verified.", "", loaded);
      const forget = button(
        "Forget pack",
        () => {
          engine = undefined;
          pack.value = "";
          sync();
        },
        loaded,
        "secondary",
      );
      const lang = field("Spoken language", Object.keys(languages));
      node(
        "small",
        "Speech recognition can miss or invent words. Check the draft and timing against your recording. Local processing can take several minutes.",
        "file-hint",
      );
      const actions = line();
      const start = button("Transcribe", run, actions);
      const stop = button(
        "Stop",
        () => cancel("Transcription stopped."),
        actions,
        "secondary",
      );
      const progress = node("progress");
      progress.max = 100;
      progress.setAttribute("aria-label", "Transcription progress");
      const results = node("section", "", "transcript-results");
      results.hidden = true;
      const heading = node("h3", "Review transcript", "", results);
      const list = node("div", "", "transcript-list", results);
      const downloads = node("div", "", "line", results);
      const entries = () =>
        [...list.querySelectorAll("textarea")]
          .map((x, i) => ({ ...cues[i], text: x.value.trim() }))
          .filter((c) => c.text.length);
      const text = () =>
        entries()
          .map((x) => x.text)
          .join("\n\n");
      const save = (ext) => {
        const str =
          ext === "txt" ? text() : encodeCaptions(entries(), ext === "srt");
        if (!str) throw Error("Enter some transcript text before saving.");
        textFile("MunchKit-transcript." + ext, str);
      };
      for (const ext of ["txt", "srt", "vtt"])
        button(
          "Save " + ext.toUpperCase(),
          () => save(ext),
          downloads,
          ext === "txt" ? "primary" : "secondary",
        );
      const print = node("div", "", "transcript-paper", results);
      const sheet = paper(
        {
          ...kit,
          line: () => node("div", "", "line", print),
          node: (tag, body, cls, parent = print) =>
            node(tag, body, cls, parent),
        },
        refreshSheet,
      );
      sheet.preview.hidden = true;
      function refreshSheet() {
        sheet.preview.hidden = false;
        sheet.preview.replaceChildren();
        node("h1", "Transcript", "", sheet.preview);
        const rows = entries();
        if (!rows.length)
          throw Error("Enter some transcript text before printing.");
        for (const c of rows) node("p", c.text, "", sheet.preview);
      }
      let checks = 0,
        checking = false,
        job,
        cues = [],
        player,
        url;
      function sync() {
        setup.hidden = !!engine;
        loaded.hidden = !engine;
        const running = !!job;
        start.disabled = !!(
          running ||
          checking ||
          !engine ||
          !source.files.length
        );
        lang.disabled = source.disabled = forget.disabled = running;
        stop.hidden = progress.hidden = !running;
      }
      function reset() {
        results.hidden = true;
        list.replaceChildren();
        sheet.preview.replaceChildren();
        sheet.preview.hidden = true;
        cues = [];
        player?.pause();
        player?.removeAttribute("src");
        player?.remove();
        if (url) URL.revokeObjectURL(url);
        url = player = undefined;
        status();
        sync();
      }
      function cancel(message) {
        const task = job;
        job = null;
        task?.abort();
        sync();
        if (task && current()) status(message);
      }
      source.onchange = reset;
      pack.onchange = async () => {
        const task = ++checks;
        checking = true;
        engine = undefined;
        sync();
        status("Checking voice pack…");
        try {
          const ready = pack.files.length
            ? await voicePack(pack.files[0])
            : undefined;
          if (!current() || task !== checks) return;
          engine = ready;
          status(ready ? "Voice pack ready." : "");
        } catch (e) {
          if (current() && task === checks) status(e.message, true);
        } finally {
          if (current() && task === checks) {
            pack.value = "";
            checking = false;
            sync();
          }
        }
      };
      function render(result, file) {
        reset();
        cues = result.rows;
        results.hidden = false;
        heading.textContent =
          "Review transcript" +
          (result.language ? " · " + result.language.toUpperCase() : "");
        player = document.createElement("audio");
        player.controls = true;
        player.preload = "metadata";
        player.src = url = URL.createObjectURL(file);
        heading.after(player);
        for (const [i, cue] of cues.entries()) {
          const block = node("div", "", "transcript-cue", list);
          const play = button(
            "Play " + cue.start.slice(0, 8),
            async () => {
              player.currentTime = parseTime(cue.start) / 1000;
              await player.play();
            },
            block,
            "secondary",
          );
          play.setAttribute("aria-label", "Play from " + cue.start);
          const input = field("Passage " + (i + 1), "area", cue.text, block);
          input.rows = 3;
          input.maxLength = 12000;
          input.oninput = () => {
            sheet.preview.hidden = true;
          };
        }
        status(
          "Draft ready. Edit each passage before saving. Empty passages are skipped.",
        );
      }
      async function run() {
        const task = (job = new AbortController());
        const file = source.files[0];
        sync();
        progress.removeAttribute("value");
        status("Reading audio…");
        try {
          const samples = await decodeClip(file);
          task.signal.throwIfAborted();
          status("Starting local transcription…");
          const data = await engine(
            samples.slice(),
            languages[lang.value],
            task.signal,
            (n) => {
              if (current() && job === task) {
                progress.value = n;
                status("Transcribing on this device · " + n + "%");
              }
            },
          );
          if (current() && job === task) render(data, file);
        } catch (e) {
          if (current() && job === task && !task.signal.aborted)
            status(e.message, true);
        } finally {
          if (job === task) {
            job = null;
            sync();
          }
        }
      }
      onClose(() => {
        checks++;
        cancel();
        reset();
      });
      sync();
    },
    "mp3 to text speech to text transcribe audio hindi audio to text video to text audio to pdf SRT VTT subtitles captions dictation",
  );
}
