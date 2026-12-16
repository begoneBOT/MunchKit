import { packLink } from "../packs.js";
import { narrate, narrationPack, passages } from "./engine.js";
import * as pin from "./pin.js";

// Only verified engine bytes are reused between readers in the current tab.
let voice;
export function mountNarration(kit, text, stopPlayback) {
  const { field, node, button, status, active, onClose, download, number } =
    kit;
  const alive = active();
  const details = node("details");
  node("summary", "Export English WAV · optional narration pack", "", details);
  const panel = node("div", "", "transcript-list", details);
  node(
    "p",
    "WAV export uses a separate US English voice. Up to 6,000 characters and 10 minutes, in 16 kHz mono. Accents and punctuation are simplified. Check names and numbers.",
    "",
    panel,
  );
  const setup = node("div", "", "", panel);
  packLink(setup, pin, "narration");
  const picker = field(
    "Select MunchKit-Narration.pack",
    "file",
    undefined,
    setup,
  );
  picker.accept = ".pack";
  node(
    "small",
    "Save the file once and select it offline. The verified voice stays in this tab until you forget it or reload.",
    "file-hint",
    setup,
  );
  const loaded = node("div", "", "line", panel);
  node("span", "Narration pack verified.", "", loaded);
  const forget = button(
    "Forget pack",
    () => {
      voice = undefined;
      picker.value = "";
      sync();
      status("Narration pack forgotten.");
    },
    loaded,
    "secondary",
  );
  const speed = field("WAV speed (×)", "number", 1, panel);
  Object.assign(speed, { min: 0.7, max: 1.5, step: 0.1 });
  const actions = node("div", "", "line", panel);
  const start = button("Download English WAV", run, actions);
  const stop = button(
    "Cancel export",
    () => {
      cancel();
      status("WAV export cancelled.");
    },
    actions,
    "secondary",
  );
  const progress = node("progress", "", "", panel);
  progress.max = 1;
  progress.setAttribute("aria-label", "WAV export progress");
  let current;
  function sync() {
    setup.hidden = !!voice;
    loaded.hidden = !voice;
    const running = !!current;
    forget.disabled = speed.disabled = picker.disabled = running;
    stop.hidden = progress.hidden = !running;
    start.hidden = running;
  }
  function cancel() {
    current?.abort();
    sync();
  }
  async function run() {
    if (current) return;
    if (text.disabled) throw Error("Wait for the text to finish loading.");
    const lines = passages(text.value),
      rate = number(speed, 0.7, 1.5);
    const file = picker.files[0];
    if (!voice && !file)
      throw Error("Choose " + pin.PACK_NAME + " to export English speech.");
    stopPlayback();
    const job = new AbortController();
    current = job;
    progress.removeAttribute("value");
    sync();
    try {
      if (!voice) {
        status("Verifying narration pack…");
        const checked = await narrationPack(file);
        if (job.signal.aborted || !alive()) return;
        voice = checked;
        picker.value = "";
        sync();
      }
      status("Preparing narration…");
      const blob = await narrate(voice, lines, rate, job.signal, (n, total) => {
        if (!job.signal.aborted && alive()) {
          progress.value = n / total;
          status("Narrating passage " + n + " of " + total + "…");
        }
      });
      if (job.signal.aborted || !alive()) return;
      download("MunchKit-narration.wav", blob);
      status(
        "WAV ready · " +
          ((blob.size - 44) / 32000).toFixed(1) +
          " seconds · " +
          blob.size.toLocaleString() +
          " bytes.",
      );
    } catch (error) {
      if (!job.signal.aborted && alive()) throw error;
    } finally {
      current = undefined;
      if (alive()) sync();
    }
  }
  text.addEventListener("input", cancel);
  onClose(() => {
    text.removeEventListener("input", cancel);
    cancel();
  });
  sync();
  return cancel;
}
