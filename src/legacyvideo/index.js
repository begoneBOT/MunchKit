import { unzipSync } from "fflate";
import { mediaWorker } from "../bench/engines.js";
import { verifiedBytes, packLink } from "../packs.js";
import * as pin from "./pin.js";
import { checkFile } from "./codec.js";

export async function verifiedDecoder(file) {
  const bytes = await verifiedBytes(file, pin);
  const binary = unzipSync(bytes, {
    filter: (item) => item.name === "decoder.wasm",
  })["decoder.wasm"];
  if (!binary?.length) throw Error("This pack is missing its decoder.");
  return binary;
}

function transcode(binary, input, signal, progress) {
  const worker = mediaWorker();
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason);
    signal.addEventListener("abort", stop, { once: true });
    worker.onmessage = ({ data }) => {
      if (data.error) reject(Error(data.error));
      else if (data.buffer) resolve(data);
      else progress(data);
    };
    worker.onmessageerror = worker.onerror = () =>
      reject(
        Error(
          "The worker stopped. Try a shorter clip or a different desktop browser.",
        ),
      );
    worker.postMessage({ operation: "legacy", binary, input }, [
      binary.buffer,
      input,
    ]);
  }).finally(() => worker.terminate());
}

function mount(kit) {
  const {
    node,
    field,
    files,
    line,
    status,
    selected,
    button,
    download,
    onClose,
    active,
  } = kit;
  const live = active();
  const picker = files(
    ".avi,.wmv,.asf,video/x-msvideo,video/x-ms-wmv,video/x-ms-asf",
  );
  node(
    "small",
    "One unencrypted AVI or WMV/ASF clip up to 32 MiB and five minutes. Progressive video up to 1920 × 1080 with mono or stereo sound, or silent.",
    "file-hint",
  );
  const setup = node("div", "", "mk-pack");
  setup.style.display = "grid";
  setup.style.gap = "8px";
  packLink(setup, pin, "legacy video");
  const pack = field(
    "Select the downloaded ZIP without extracting it",
    "file",
    undefined,
    setup,
  );
  pack.accept = ".zip,application/zip";
  node(
    "small",
    "Keep the ZIP for offline use. Conversion stays on your device. The decoder uses FFmpeg 9.1 under LGPL-2.1-or-later.",
    "file-hint",
    setup,
  );
  const source = node(
    "a",
    "Decoder source, licenses and rebuild instructions",
    "mk-pack-link",
    setup,
  );
  const local = location.protocol === "file:";
  source.href =
    (local ? "https://begonebot.github.io/MunchKit/" : "./") + pin.SOURCE_NAME;
  if (local) {
    source.target = "_blank";
    source.rel = "noopener noreferrer";
  } else source.download = pin.SOURCE_NAME;
  const limits = node("details");
  node("summary", "Supported formats and limits", "", limits);
  node(
    "p",
    "For MJPEG, MPEG-4 Part 2 and Windows Media Video. Supported sound includes WMA 1 and 2, MP2, MP3, 8-bit unsigned PCM and 16-bit little-endian PCM. Some codecs and recording modes are unsupported.",
    "",
    limits,
  );
  node(
    "p",
    "Use even dimensions, square pixels, 1–60 fps and at most one audio track at 8–48 kHz. Conversion re-encodes video and audio with this browser’s H.264 and AAC encoders. Lower sample rates are raised to 48 kHz. The MP4 limit is 48 MiB. Tags and subtitles are not copied.",
    "",
    limits,
  );
  const actions = line(),
    progress = node("progress"),
    result = node("div");
  progress.max = 1;
  progress.hidden = true;
  progress.setAttribute("aria-label", "Clip conversion");
  let controller, video, url;
  function clear() {
    if (url) {
      video.pause();
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
      url = null;
    }
    result.replaceChildren();
    result.hidden = true;
    status();
  }
  function present({ buffer, info }) {
    const blob = new Blob([buffer], { type: "video/mp4" });
    result.hidden = false;
    node(
      "p",
      [
        info.width + " × " + info.height,
        info.frames + " frames",
        info.channels
          ? "AAC · " + info.channels + " ch · " + info.rate + " Hz"
          : "Silent",
        (blob.size / 1024 ** 2).toFixed(2) + " MiB",
      ].join(" · "),
      "",
      result,
    );
    video = node("video", undefined, "", result);
    Object.assign(video.style, {
      width: "100%",
      maxHeight: "280px",
      borderRadius: "12px",
    });
    video.controls = video.playsInline = true;
    video.onerror = () => {
      if (live() && video?.error)
        status(
          "This browser could not preview the MP4. Check it in a compatible player.",
          true,
        );
    };
    video.src = url = URL.createObjectURL(blob);
    button("Download MP4", () => download("converted.mp4", blob), result);
  }
  function busy(value) {
    picker.disabled = pack.disabled = value;
    cancel.hidden = progress.hidden = !value;
    progress.removeAttribute("value");
  }
  button(
    "Convert to MP4",
    async () => {
      clear();
      const [file] = selected(picker);
      checkFile(file);
      if (!pack.files.length)
        throw Error("Choose the legacy video pack ZIP first.");
      controller = new AbortController();
      const { signal } = controller;
      const timer = setTimeout(
        () =>
          controller.abort(Error("Conversion timed out. Try a shorter clip.")),
        180000,
      );
      busy(true);
      try {
        status("Checking the decoder pack…");
        const binary = await verifiedDecoder(pack.files[0]);
        signal.throwIfAborted();
        status("Reading the clip…");
        const input = await file.arrayBuffer();
        signal.throwIfAborted();
        const data = await transcode(binary, input, signal, (msg) => {
          if (!live()) return;
          if (msg.progress !== null) progress.value = msg.progress;
          status(
            msg.progress === 0.99
              ? "Writing MP4…"
              : "Converted " + msg.frames + " frames…",
          );
        });
        if (live() && !signal.aborted) {
          status();
          present(data);
        }
      } finally {
        clearTimeout(timer);
        controller = null;
        if (live()) busy(false);
      }
    },
    actions,
  );
  const cancel = button(
    "Cancel",
    () => controller?.abort(Error("Conversion canceled.")),
    actions,
    "secondary",
  );
  picker.onchange = pack.onchange = () => {
    controller?.abort(Error("The selection changed."));
    clear();
  };
  onClose(() => {
    controller?.abort(Error("Closed."));
    clear();
  });
  clear();
  busy(false);
}
export function registerLegacyVideo(kit) {
  kit.tool(
    "AVI and WMV to MP4",
    "Video",
    "film",
    "Convert legacy recordings with the optional offline decoder pack.",
    () => mount(kit),
    "legacy avi wmv asf mjpeg divx xvid windows media video convert transcode mp4",
  );
}
