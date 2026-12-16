import { gunzipSync } from "fflate";
import { from64 } from "../bench/crypto.js";

function launch() {
  const pack = document.getElementById("pack-remux");
  if (pack?.type !== "application/octet-stream")
    throw Error("This offline copy is missing its remux worker.");
  const bytes = gunzipSync(from64(pack.textContent));
  const url = URL.createObjectURL(
    new Blob([bytes], { type: "text/javascript" }),
  );
  try {
    return new Worker(url);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function describe(info) {
  const tracks = info.tracks.map((t) => {
    const codec =
      t.codec === "avc"
        ? "H.264"
        : t.codec === "hevc"
          ? "H.265"
          : t.codec.toUpperCase();
    return t.video
      ? [
          codec,
          t.width + " × " + t.height,
          t.rotation ? t.rotation + "°" : "",
          t.flip ? "Flipped" : "",
          t.alpha ? "Alpha" : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : [
          codec,
          t.channels + " ch",
          t.rate + " Hz",
          t.language === "und" ? "" : t.language,
        ]
          .filter(Boolean)
          .join(" · ");
  });
  return [
    info.format +
      (info.duration ? " · " + info.duration.toFixed(2) + " s" : ""),
    ...tracks,
  ].join("\n");
}

function mount(kit) {
  const {
    field,
    files,
    node,
    line,
    button,
    download,
    active,
    onClose,
    status,
    selected,
  } = kit;
  const alive = active();
  const picker = files(
    "video/mp4,video/webm,video/quicktime,video/x-matroska,.mp4,.m4v,.mov,.webm,.mkv",
  );
  node(
    "p",
    "Copy the compressed picture and sound without re-encoding. Use unencrypted MKV, MOV, MP4 or WebM up to 64 MiB and one hour. One video and up to eight audio tracks. AVI is unsupported.",
  );
  const details = node("p");
  details.style.whiteSpace = "pre-line";
  const destination = field("New container", ["MP4", "MOV", "MKV", "WebM"]);
  const tags = field("Copy common text tags and track names", "checkbox");
  node(
    "p",
    "Audio languages and display orientation are retained where supported. Subtitles, chapters, attachments and private tags are omitted. This tool cannot guarantee removal of personal data.",
  );
  const warning = node("p");
  const actions = line();
  const progress = node("progress");
  progress.max = 1;
  progress.hidden = true;
  progress.setAttribute("aria-label", "Container processing");
  const result = node("div");
  let info, job, url, video;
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
  }
  function present(data) {
    const { buffer, mime, extension, count, tracks } = data;
    const blob = new Blob([buffer], { type: mime });
    result.hidden = false;
    node(
      "p",
      [
        destination.value,
        tracks + " tracks",
        count.toLocaleString() + " packets",
        (blob.size / 1024 ** 2).toFixed(2) + " MiB",
      ].join(" · "),
      "",
      result,
    );
    const message = node("p", "", "", result);
    video = node("video", undefined, "", result);
    video.controls = video.playsInline = true;
    Object.assign(video.style, {
      width: "100%",
      maxHeight: "280px",
      borderRadius: "12px",
    });
    video.onerror = () => {
      message.textContent =
        "The tracks passed the container check, but this browser cannot play the result. A compatible desktop player may be needed.";
    };
    video.src = url = URL.createObjectURL(blob);
    button(
      "Download " + destination.value,
      () => download("remuxed" + extension, blob),
      result,
    );
  }
  function refresh() {
    clear();
    const reason = info?.choices[destination.value];
    create.hidden = !!job || !info || !!reason;
    cancel.hidden = !job;
    progress.hidden = !job;
    picker.disabled = tags.disabled = !!job;
    destination.disabled = !!job || !info;
    if (!info) {
      warning.textContent = "";
      return;
    }
    const codec = info.tracks.find((t) => t.video).codec;
    const note =
      (codec === "vp8" || codec === "vp9") &&
      ["MP4", "MOV"].includes(destination.value)
        ? "Some players reject VP video in MP4 or MOV. WebM is usually a better fit for VP video with Opus audio."
        : "Changing the container does not add codec support. Preview availability depends on the player.";
    warning.textContent = reason || note;
  }
  function run(request) {
    if (!request.file.size || request.file.size > 64 * 1024 ** 2)
      throw Error("Use a nonempty clip up to 64 MiB.");
    // Transfer bytes instead of cloning a File into a blob worker. WebKit can
    // reject reads through an otherwise valid cross-context File handle.
    const reader = new FileReader();
    const worker = launch();
    const current = { worker };
    job = current;
    refresh();
    progress.removeAttribute("value");
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => finish(Error("Processing timed out. Try a shorter clip.")),
        60000,
      );
      function finish(error, value) {
        if (current !== job) return;
        job = null;
        clearTimeout(timer);
        if (reader.readyState === FileReader.LOADING) reader.abort();
        worker.terminate();
        refresh();
        if (error) reject(error);
        else resolve(value);
      }
      current.cancel = () => finish(Error("Remux canceled."));
      worker.onmessage = ({ data }) => {
        if (job !== current) return;
        if (data.error) finish(Error(data.error));
        else if (data.progress !== undefined) progress.value = data.progress;
        else finish(null, data);
      };
      worker.onerror = () =>
        finish(
          Error(
            "The offline worker stopped. Check the recording or try another browser.",
          ),
        );
      worker.onmessageerror = () =>
        finish(Error("The worker could not return the processed file."));
      reader.onload = () => {
        if (job !== current) return;
        const bytes = reader.result;
        try {
          worker.postMessage({ ...request, file: bytes }, [bytes]);
        } catch (error) {
          finish(error);
        }
      };
      reader.onerror = () => finish(Error("Could not read the selected file."));
      try {
        reader.readAsArrayBuffer(request.file);
      } catch (error) {
        finish(error);
      }
    });
  }
  const create = button(
    "Remux video",
    async () => {
      const [file] = selected(picker);
      if (!info || info.choices[destination.value])
        throw Error("Choose a compatible container.");
      status("Copying packets and checking tracks…");
      const data = await run({
        file,
        destination: destination.value,
        tags: tags.checked,
      });
      if (!alive()) return;
      present(data.result);
      status();
    },
    actions,
  );
  const cancel = button("Cancel", () => job?.cancel(), actions, "secondary");
  picker.onchange = async () => {
    info = null;
    details.textContent = "";
    refresh();
    status();
    if (!picker.files.length) return;
    try {
      const [file] = selected(picker);
      status("Checking tracks…");
      const data = await run({ file });
      if (!alive()) return;
      info = data.info;
      details.textContent = describe(info);
      if (info.target) destination.value = info.target;
      refresh();
      status();
    } catch (error) {
      if (alive()) status(error.message, true);
    }
  };
  destination.onchange = tags.onchange = () => {
    refresh();
    status();
  };
  onClose(() => {
    job?.cancel();
    clear();
  });
  refresh();
}

export function registerRemux(kit) {
  kit.tool(
    "Remux video",
    "Video",
    "film",
    "Move picture and sound to another container without re-encoding.",
    () => mount(kit),
    "lossless MKV MOV MP4 WebM M4V convert remux packet copy",
  );
}
