import { layout, interval, times, drawFrame } from "./layout.js";
import {
  capture,
  detach,
  formats,
  loadVideo,
  seek,
  stopTracks,
  transcode,
} from "./media.js";

const tools = [
  [
    "edit",
    "Video editor",
    "Combine cuts, framing, speed, rotation and text.",
    "trim resize crop subtitle flip mute",
  ],
  [
    "trim",
    "Trim video",
    "Keep one section between two timestamps.",
    "cut video cutter",
  ],
  [
    "mute",
    "Mute video",
    "Export a copy without an audio track.",
    "remove audio silence",
  ],
  [
    "speed",
    "Video speed",
    "Slow a clip down or speed it up.",
    "speed video fast slow motion",
  ],
  [
    "turn",
    "Rotate video",
    "Turn a clip by 90°, 180° or 270°.",
    "rotate clockwise orientation",
  ],
  [
    "flip",
    "Flip video",
    "Mirror video horizontally or vertically.",
    "reverse mirror",
  ],
  ["crop", "Crop video", "Remove a percentage from each edge.", "crop edges"],
  [
    "ratio",
    "Video aspect ratio",
    "Fit or fill a vertical, square or widescreen frame.",
    "vertical video square 9 16 1 1 change ratio",
  ],
  [
    "resize",
    "Resize video",
    "Limit the longest edge and keep proportions.",
    "scale resolution",
  ],
  [
    "caption",
    "Video captions",
    "Burn a timed text overlay into your clip.",
    "subtitle video overlay text",
  ],
  [
    "color",
    "Video color",
    "Adjust brightness, contrast and saturation.",
    "video enhancer",
  ],
  [
    "compress",
    "Compress video",
    "Set a bitrate or estimate a target file size.",
    "compress to size whatsapp discord 25mb",
  ],
  [
    "convert",
    "Convert video",
    "Re-encode a playable video to a supported format.",
    "mp4 to webm mov mkv avi converter",
  ],
  [
    "frame",
    "Video frame",
    "Save a single frame at a chosen time as PNG.",
    "extract video frames screenshot",
  ],
  [
    "sheet",
    "Video thumbnails",
    "Sample a contact sheet with timestamps.",
    "thumbnails strip grid frames",
  ],
  [
    "inspect",
    "Video inspector",
    "Check playback, dimensions, duration and file size.",
    "video metadata bitrate",
  ],
];
const size = (bytes) => (bytes / 1024 ** 2).toFixed(2) + " MiB";

export function makeVideo(node, parent) {
  const v = node("video", undefined, "", parent);
  Object.assign(v, { controls: true, playsInline: true });
  Object.assign(v.style, {
    width: "100%",
    maxHeight: "260px",
    background: "#111",
    borderRadius: "10px",
  });
  return v;
}

export function output(kit, mode) {
  const { node, button, download, onClose } = kit;
  const box = node("div");
  let video, url;
  const reset = () => {
    if (url) {
      detach(video);
      URL.revokeObjectURL(url);
      url = null;
    }
    box.hidden = true;
    box.replaceChildren();
  };
  reset();
  onClose(reset);
  return {
    reset,
    show(blob) {
      reset();
      box.hidden = false;
      const ext = blob.type.includes("mp4") ? "mp4" : "webm";
      node(
        "p",
        "Result · " + ext.toUpperCase() + " · " + size(blob.size),
        "",
        box,
      );
      video = makeVideo(node, box);
      video.src = url = URL.createObjectURL(blob);
      button(
        "Download " + ext.toUpperCase(),
        () => download(mode + "." + ext, blob),
        box,
      );
    },
  };
}

export function encoding(kit, mode) {
  const { field, line, number, node } = kit;
  const types = formats(),
    row = line();
  const container = field(
    "Output",
    types.length ? types.map((t) => t.slice(6).toUpperCase()) : ["Unavailable"],
    undefined,
    row,
  );
  const mbps = field(
    "Video (Mb/s)",
    "number",
    mode === "compress" ? 1.5 : 4,
    row,
  );
  Object.assign(mbps, { step: 0.1, min: 0.1, max: 10 });
  const target =
    mode === "compress" ? field("Target MB", "number", "", row) : null;
  if (target) {
    Object.assign(target, {
      placeholder: "Optional",
      step: "any",
      min: 0.1,
      max: 120,
    });
    node(
      "p",
      "A target overrides the bitrate field. Actual size depends on the browser and scene complexity. Check the result before sharing.",
    );
  }
  if (!types.length)
    node(
      "p",
      "This browser cannot record WebM or MP4 here. Try a desktop browser with MediaRecorder support.",
    );
  return () => {
    if (!types.length)
      throw Error("Video recording is unavailable in this browser.");
    return {
      type: types[container.selectedIndex],
      mbps: number(mbps, 0.1, 10),
      target:
        target && (target.value || target.validity.badInput)
          ? number(target, 0.1, 120)
          : null,
    };
  };
}

function controls(kit, mode) {
  const { line, field, number, node } = kit;
  const fields = {};
  const has = (key) => mode === key || mode === "edit";
  function add(row, key, title, val, min, max, integer = false) {
    const input = field(title, "number", val, row);
    Object.assign(input, { step: integer ? 1 : "any", min, max });
    fields[key] = () =>
      val === "" && input.value === "" && !input.validity.badInput
        ? undefined
        : number(input, min, max, integer);
    return input;
  }
  function choice(row, key, title, options, value) {
    const input = field(title, options, value, row);
    fields[key] = () => input.value;
  }
  const span = line();
  add(span, "start", "Start (s)", 0, 0, 86400);
  add(span, "end", "End (s)", "", 0, 86400).placeholder = "End of video";
  if (has("speed"))
    add(span, "speed", "Speed (×)", mode === "speed" ? 1.5 : 1, 0.5, 2);
  if (has("turn") || has("flip")) {
    const row = line();
    if (has("turn"))
      choice(
        row,
        "turn",
        "Clockwise (°)",
        ["0", "90", "180", "270"],
        mode === "turn" ? "90" : "0",
      );
    if (has("flip"))
      choice(
        row,
        "flip",
        "Mirror",
        ["None", "Horizontal", "Vertical"],
        mode === "flip" ? "Horizontal" : "None",
      );
  }
  if (has("crop")) {
    const row = line();
    for (const key of ["left", "top", "right", "bottom"])
      add(row, key, key[0].toUpperCase() + key.slice(1) + " (%)", 0, 0, 99);
  }
  if (has("ratio")) {
    const row = line();
    choice(
      row,
      "ratio",
      "Frame",
      ["Source", "9:16", "1:1", "16:9", "4:5", "4:3", "3:2"],
      mode === "ratio" ? "9:16" : "Source",
    );
    choice(row, "fit", "Framing", ["Fill", "Fit"]);
    const color = field("Fit background", "color", "#171925", row);
    fields.background = () => color.value;
  }
  if (mode === "color") {
    const row = line();
    add(row, "brightness", "Brightness (%)", 105, 0, 200);
    add(row, "contrast", "Contrast (%)", 110, 0, 200);
    add(row, "color", "Saturation (%)", 110, 0, 300);
  }
  if (has("caption")) {
    const caption = field("Text overlay · up to three lines", "area", "");
    caption.maxLength = 180;
    caption.rows = 2;
    fields.caption = () => caption.value.trim();
    const row = line();
    add(row, "from", "Show at (source s)", 0, 0, 86400);
    add(row, "to", "Hide at (source s)", "", 0, 86400).placeholder =
      "End of video";
    choice(row, "position", "Position", ["Bottom", "Center", "Top"]);
    const style = line();
    add(style, "font", "Size (% of short edge)", 6, 2, 15);
    const ink = field("Text color", "color", "#ffffff", style);
    fields.ink = () => ink.value;
  }
  const row = line();
  add(
    row,
    "edge",
    "Longest edge (px)",
    mode === "resize" || mode === "compress" ? 1280 : 1920,
    64,
    1920,
    true,
  );
  if (mode !== "mute") choice(row, "sound", "Sound", ["Keep audio", "Mute"]);
  else node("p", "The exported video will have no audio track.");
  const getEncoding = encoding(kit, mode);
  return (duration, render) => {
    const p = Object.fromEntries(
      Object.entries(fields).map(([k, read]) => [k, read()]),
    );
    p.mute = mode === "mute" || p.sound === "Mute";
    const range = interval(duration, p);
    if (mode === "caption" && !p.caption)
      throw Error("Enter text for the caption.");
    if (
      p.caption &&
      (p.caption.split("\n").length > 3 ||
        p.from >= (p.to ?? range.end) ||
        p.from >= range.end ||
        p.to <= range.start)
    )
      throw Error(
        "Use up to three lines and place the caption inside the section.",
      );
    return { p: render ? { ...p, ...getEncoding() } : p, range };
  };
}

function desc(video, file) {
  const { videoWidth: w, videoHeight: h, duration } = video;
  return [
    file.name,
    w + " × " + h,
    duration.toFixed(3) + " s",
    size(file.size),
    file.type || "Unknown file type",
    ((file.size * 8e-6) / duration).toFixed(2) + " Mb/s average",
  ].join(" · ");
}

async function contact(video, canvas, count, cols, signal, update) {
  const width = 320,
    height = Math.max(
      48,
      Math.min(400, Math.round((width * video.videoHeight) / video.videoWidth)),
    );
  canvas.width = cols * width;
  canvas.height = Math.ceil(count / cols) * (height + 36);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#171925";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f8f5ff";
  ctx.font = "18px sans-serif";
  const scale = Math.min(width / video.videoWidth, height / video.videoHeight);
  const w = video.videoWidth * scale,
    h = video.videoHeight * scale;
  for (const [i, time] of times(video.duration, count).entries()) {
    await seek(video, time, signal);
    signal.throwIfAborted();
    const x = (i % cols) * width,
      y = Math.floor(i / cols) * (height + 36);
    ctx.drawImage(video, x + (width - w) / 2, y + (height - h) / 2, w, h);
    ctx.fillText(time.toFixed(2) + " s", x + 10, y + height + 24);
    update((i + 1) / count);
  }
}

function editor(kit, mode) {
  const {
    files,
    node,
    button,
    selected,
    status,
    active,
    onClose,
    field,
    line,
    work,
    number,
    download,
  } = kit;
  const alive = active();
  const picker = files("video/*,.mp4,.mov,.webm,.m4v,.mkv,.avi");
  const details = node("p"),
    source = makeVideo(node);
  source.hidden = true;
  let url,
    controller,
    loaded = false;
  const image = mode === "frame" || mode === "sheet",
    inspect = mode === "inspect";
  const read = inspect || image ? null : controls(kit, mode);
  let at, count, columns;
  if (mode === "frame") at = field("Frame time (s)", "number", 0);
  if (mode === "sheet") {
    const row = line();
    count = field("Frames", "number", 12, row);
    columns = field("Columns", "number", 4, row);
  }
  if (!image && !inspect)
    node(
      "p",
      "Up to 120 MiB, 180 seconds of output and 1920 px on the long edge. Export runs in real time at up to 30 fps. Keep this tab visible. Timing, bitrate and audio support vary by browser. Speed changes can shift pitch.",
    );
  const inputs = [...work.querySelectorAll("input,select,textarea")];
  const actions = line();
  const canvas = node("canvas");
  canvas.setAttribute("aria-label", "Processed video preview");
  const progress = node("progress");
  progress.max = 1;
  progress.setAttribute("aria-label", "Video processing");
  const info = node("p");
  const result = output(kit, mode);
  const cancel = button(
    "Cancel",
    () => {
      controller?.abort();
    },
    actions,
    "secondary",
  );
  cancel.hidden = progress.hidden = true;
  const reset = () => {
    result.reset();
    info.textContent = "";
    canvas.hidden = true;
  };
  reset();
  const releases = [];
  function lock(busy) {
    for (const input of [...inputs, ...releases]) input.disabled = busy;
    source.controls = !busy;
    cancel.hidden = !busy;
  }
  function close() {
    controller?.abort();
    if (url) {
      detach(source);
      URL.revokeObjectURL(url);
      url = null;
    }
  }
  onClose(close);
  for (const input of inputs) input.oninput = reset;
  picker.onchange = async () => {
    close();
    reset();
    status();
    details.textContent = "";
    source.hidden = true;
    loaded = false;
    if (!picker.files.length) return;
    controller = new AbortController();
    const { signal } = controller;
    try {
      const [file] = selected(picker);
      lock(true);
      status("Opening video…");
      url = URL.createObjectURL(file);
      await loadVideo(source, url, signal);
      signal.throwIfAborted();
      loaded = true;
      source.hidden = false;
      status();
      details.textContent = desc(source, file);
    } catch (error) {
      if (alive()) {
        status(
          signal.aborted ? "Opening canceled." : error.message,
          !signal.aborted,
        );
        close();
      }
    } finally {
      if (alive()) lock(false);
    }
  };
  if (inspect) return;
  const update = (n) => {
    progress.value = Math.min(1, Math.max(0, n));
  };
  async function run(render) {
    if (!loaded) throw Error("Choose a playable video first.");
    controller = new AbortController();
    const { signal } = controller;
    reset();
    lock(true);
    source.pause();
    try {
      canvas.hidden = false;
      progress.hidden = !(render || mode === "sheet");
      update(0);
      if (image) {
        if (mode === "sheet") {
          const n = number(count, 1, 36, true);
          await contact(
            source,
            canvas,
            n,
            number(columns, 1, Math.min(n, 6), true),
            signal,
            update,
          );
        } else {
          const t = number(at, 0, source.duration);
          if (t >= source.duration)
            throw Error("Choose a time before the end of the clip.");
          await seek(source, t, signal);
          signal.throwIfAborted();
          if (source.videoWidth * source.videoHeight > 16e6)
            throw Error("Use up to 16 megapixels per frame.");
          canvas.width = source.videoWidth;
          canvas.height = source.videoHeight;
          canvas.getContext("2d").drawImage(source, 0, 0);
        }
        const png = await new Promise((resolve) => canvas.toBlob(resolve));
        signal.throwIfAborted();
        if (!png) throw Error("Cannot encode this frame as PNG.");
        download(mode + ".png", png);
        info.textContent =
          canvas.width + " × " + canvas.height + " · " + size(png.size);
        return;
      }
      const { p, range } = read(source.duration, render);
      const area = layout(source.videoWidth, source.videoHeight, p);
      canvas.width = area.cw;
      canvas.height = area.ch;
      info.textContent =
        area.cw + " × " + area.ch + " · " + range.seconds.toFixed(2) + " s";
      if (render) {
        status("Exporting in real time…");
        const blob = await transcode(
          url,
          canvas,
          area,
          p,
          range,
          signal,
          update,
          picker.files[0],
        );
        signal.throwIfAborted();
        result.show(blob);
        canvas.hidden = true;
        status();
      } else {
        const time = Math.max(range.start, p.caption ? p.from : range.start);
        await seek(source, time, signal);
        signal.throwIfAborted();
        drawFrame(canvas.getContext("2d"), source, area, p, time);
      }
    } catch (error) {
      reset();
      if (!signal.aborted) throw error;
      if (alive()) status("Canceled.");
    } finally {
      controller.abort();
      progress.hidden = true;
      lock(false);
    }
  }
  if (mode === "frame")
    releases.push(
      button(
        "Use current time",
        () => {
          if (!loaded) throw Error("Choose a video first.");
          at.value = source.currentTime.toFixed(4);
          reset();
        },
        actions,
        "secondary",
      ),
    );
  if (!image)
    releases.push(
      button("Preview frame", () => run(false), actions, "secondary"),
    );
  releases.push(
    button(image ? "Save PNG" : "Export video", () => run(!image), actions),
  );
  actions.append(cancel);
}

function recorder(kit, screen) {
  const { field, node, button, line, work, number, status, active, onClose } =
    kit;
  const alive = active();
  const row = line();
  const duration = field("Stop after (s)", "number", 60, row);
  Object.assign(duration, { min: 1, max: 180 });
  const sound = field(
    screen ? "Request shared audio" : "Include microphone",
    "checkbox",
    undefined,
    row,
  );
  const read = encoding(kit, screen ? "screen" : "webcam");
  node(
    "p",
    screen
      ? "Start recording opens the browser’s share picker. Shared audio depends on your selection and browser. Check the preview before saving."
      : "Start recording requests camera access. The microphone is optional.",
  );
  node(
    "p",
    "Recording ends at 180 seconds. Recordings over 120 MiB are discarded. Closing the tool discards unsaved video.",
  );
  const inputs = [...work.querySelectorAll("input,select")];
  const live = makeVideo(node);
  live.muted = true;
  live.controls = false;
  live.hidden = true;
  const result = output(kit, screen ? "screen" : "webcam");
  let controller, stream, end;
  const close = () => {
    controller?.abort();
    stopTracks(stream);
  };
  onClose(close);
  const actions = line();
  const start = button(
    "Start recording",
    async () => {
      const api = navigator.mediaDevices;
      if (screen ? !api?.getDisplayMedia : !api?.getUserMedia)
        throw Error(
          "This recording feature is unavailable here. Try a supported desktop browser.",
        );
      const { type, mbps } = read();
      const seconds = number(duration, 1, 180, true);
      controller = new AbortController();
      const { signal } = controller;
      inputs.forEach((i) => (i.disabled = true));
      let deadline, timer;
      try {
        const options = {
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            frameRate: { ideal: 30 },
          },
          audio: sound.checked,
        };
        stream = await (screen
          ? api.getDisplayMedia(options)
          : api.getUserMedia(options));
        signal.throwIfAborted();
        result.reset();
        live.srcObject = stream;
        live.hidden = false;
        live.play().catch(() => {});
        const shared = stream.getAudioTracks().length;
        const blob = await capture(
          stream,
          type,
          mbps * 1e6,
          signal,
          (finish) => {
            end = finish;
            stop.hidden = discard.hidden = false;
            stream.getVideoTracks()[0].onended = () => finish();
            const t = Date.now();
            const tick = () => {
              if (alive())
                status(
                  "Recording · " +
                    Math.floor((Date.now() - t) / 1000) +
                    " / " +
                    seconds +
                    " s · " +
                    (shared ? "Audio track included" : "No audio track"),
                );
            };
            tick();
            timer = setInterval(tick, 500);
            deadline = setTimeout(() => finish(), 1000 * seconds);
          },
        );
        signal.throwIfAborted();
        result.show(blob);
        status();
      } catch (e) {
        if (!signal.aborted) throw e;
        if (alive()) status("Recording discarded.");
      } finally {
        clearTimeout(deadline);
        clearInterval(timer);
        stopTracks(stream);
        live.srcObject = null;
        live.hidden = true;
        inputs.forEach((i) => (i.disabled = false));
        stop.hidden = discard.hidden = true;
        start.hidden = false;
      }
    },
    actions,
  );
  const stop = button("Stop and preview", () => end(), actions);
  const discard = button("Discard", close, actions, "secondary");
  stop.hidden = discard.hidden = true;
}

export function registerVideo(kit) {
  kit.tool(
    "Photos to reel",
    "Video",
    "film",
    "Turn photos into a silent vertical or landscape clip.",
    () => reel(kit),
    "slideshow image video",
  );
  for (const [mode, name, desc, aliases] of tools)
    kit.tool(name, "Video", "film", desc, () => editor(kit, mode), aliases);
  kit.tool(
    "Screen recorder",
    "Video",
    "monitor-play",
    "Record a chosen display, window or tab.",
    () => recorder(kit, true),
    "screen capture video",
  );
  kit.tool(
    "Webcam recorder",
    "Video",
    "camera",
    "Record your camera with an optional microphone.",
    () => recorder(kit, false),
    "camera video",
  );
}

function reel(kit) {
  const {
    field,
    files,
    selected,
    number,
    node,
    line,
    button,
    work,
    onClose,
    decodePhoto,
    status,
    active,
  } = kit;
  const picker = files(
    "image/jpeg,image/png,image/webp,.jpeg,.jpg,.png,.webp",
    true,
  );
  const row = line();
  const length = field("Seconds per photo", "number", 2, row);
  const shape = field("Frame", ["9:16", "16:9", "1:1"], undefined, row);
  const read = encoding(kit, "reel");
  node(
    "p",
    "Choose up to 16 photos. A silent slideshow plays in file order with each picture fitted inside the frame. Keep this tab visible during export.",
  );
  const inputs = [...work.querySelectorAll("input,select")];
  const canvas = node("canvas");
  canvas.hidden = true;
  const result = output(kit, "reel");
  const alive = active();
  let controller;
  const close = () => controller?.abort();
  onClose(close);
  const actions = line();
  button(
    "Create reel",
    async () => {
      const { type, mbps } = read();
      const duration = number(length, 0.5, 10) * 1000;
      const items = selected(picker);
      if (items.length > 16) throw Error("Select up to 16 photos.");
      if (!canvas.captureStream)
        throw Error("Canvas recording is unavailable here.");
      controller = new AbortController();
      const { signal } = controller;
      inputs.forEach((i) => (i.disabled = true));
      cancel.hidden = false;
      result.reset();
      let stream, paint;
      try {
        const [w, h] =
          shape.value === "9:16"
            ? [720, 1280]
            : shape.value === "16:9"
              ? [1280, 720]
              : [900, 900];
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        const slides = [];
        status("Preparing photos…");
        for (const file of items) {
          const image = await decodePhoto(file);
          try {
            signal.throwIfAborted();
            const page = document.createElement("canvas");
            page.width = w;
            page.height = h;
            const c = page.getContext("2d");
            c.fillStyle = "#171925";
            c.fillRect(0, 0, w, h);
            const scale = Math.min(w / image.width, h / image.height),
              a = image.width * scale,
              b = image.height * scale;
            c.drawImage(image, (w - a) / 2, (h - b) / 2, a, b);
            slides.push(page);
          } finally {
            image.close?.();
          }
        }
        canvas.hidden = false;
        status("Recording slideshow…");
        stream = canvas.captureStream(24);
        const blob = await capture(
          stream,
          type,
          mbps * 1e6,
          signal,
          (finish) => {
            const start = performance.now();
            const draw = () => {
              if (signal.aborted) return;
              const index = Math.floor((performance.now() - start) / duration);
              if (index >= slides.length) return finish();
              ctx.drawImage(slides[index], 0, 0);
              paint = requestAnimationFrame(draw);
            };
            document.addEventListener(
              "visibilitychange",
              () => {
                if (document.hidden)
                  finish(Error("Keep this tab visible during export."));
              },
              { signal },
            );
            draw();
          },
        );
        signal.throwIfAborted();
        result.show(blob);
        status();
      } catch (e) {
        if (!signal.aborted) throw e;
        if (alive()) status("Canceled.");
      } finally {
        controller.abort();
        stopTracks(stream);
        cancelAnimationFrame(paint);
        inputs.forEach((i) => (i.disabled = false));
        cancel.hidden = canvas.hidden = true;
      }
    },
    actions,
  );
  const cancel = button("Cancel", close, actions, "secondary");
  cancel.hidden = true;
}
