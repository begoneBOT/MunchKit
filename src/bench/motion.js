import {
  captureSlides,
  detach,
  loadVideo,
  seek,
  formats,
} from "../video/media.js";
import { gifWorker, library } from "./engines.js";
import { zipSync } from "fflate";
const tick = () => new Promise((res) => setTimeout(res, 0));
function dimensions(w, h, width, count) {
  const scaled = Math.min(w, width),
    height = Math.max(1, Math.round((h * scaled) / w));
  if (
    !Number.isSafeInteger(height) ||
    !w ||
    !h ||
    height > 3000 ||
    count * scaled * height > 40e6
  )
    throw Error("Choose a smaller width or fewer frames.");
  return [scaled, height];
}
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
async function writer() {
  const {
    default: { GIFEncoder, quantize, applyPalette },
  } = await library("gif");
  const encoder = GIFEncoder();
  return {
    add(c, delay, maxColors) {
      const rgba = c
        .getContext("2d")
        .getImageData(0, 0, c.width, c.height).data;
      const palette = quantize(rgba, maxColors, { format: "rgb444" });
      const pixels = applyPalette(rgba, palette, "rgb444");
      encoder.writeFrame(pixels, c.width, c.height, {
        palette,
        delay,
        repeat: 0,
      });
    },
    save() {
      encoder.finish();
      return new Blob([encoder.bytes()], { type: "image/gif" });
    },
  };
}
function draw(c, img) {
  const w = img.videoWidth || img.width,
    h = img.videoHeight || img.height;
  const s = Math.min(c.width / w, c.height / h);
  const g = c.getContext("2d", { willReadFrequently: true });
  g.fillStyle = "white";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, (c.width - w * s) / 2, (c.height - h * s) / 2, w * s, h * s);
}
function frameReader(signal) {
  const worker = gifWorker();
  function get(payload) {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      let timer;
      const finish = (value, err) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", cancel);
        if (err) reject(err);
        else resolve(value);
      };
      const cancel = () => finish(null, signal.reason);
      signal.addEventListener("abort", cancel, { once: true });
      timer = setTimeout(
        () => finish(null, Error("The frame decoder timed out.")),
        6000,
      );
      worker.onmessage = ({ data }) =>
        finish(data, data.error ? Error(data.error) : null);
      worker.onerror = () =>
        finish(null, Error("This browser could not read the GIF."));
      worker.postMessage(payload, payload.bytes ? [payload.bytes] : []);
    });
  }
  return { get, stop: () => worker.terminate() };
}
async function convertFrames(
  file,
  mode,
  width,
  colors,
  speed,
  format,
  signal,
  progress,
) {
  if (file.size > 24 * 1024 ** 2) throw Error("Use a GIF up to 24 MiB.");
  const read = frameReader(signal);
  try {
    const { w, h, n } = await read.get({ bytes: await file.arrayBuffer() });
    const orig = canvas(w, h);
    const target = canvas(...dimensions(w, h, width, n));
    const gif = mode === "compress" ? await writer() : null;
    const files = {},
      defer = [];
    let total = 0;
    for (let i = 0; i < n; i++) {
      const { pixels, delay } = await read.get({});
      signal.throwIfAborted();
      progress(i, n);
      orig.getContext("2d").putImageData(new ImageData(pixels, w, h), 0, 0);
      const ms = Math.max(mode === "movie" ? 35 : 0, Math.round(delay / speed));
      if (mode === "zip") {
        const blob = await new Promise((res) => orig.toBlob(res));
        if (!blob || (total += blob.size) > 80 * 1024 ** 2)
          throw Error("Too many large frames. Use a smaller GIF.");
        files["frame-" + String(i + 1).padStart(3, "0") + ".png"] =
          new Uint8Array(await blob.arrayBuffer());
      } else if (gif) {
        draw(target, orig);
        gif.add(target, ms, colors);
      } else {
        if ((total += ms) > 60000 || target.width * target.height * n > 20e6)
          throw Error(
            "For video, limit the GIF to 60 seconds and 20 megapixels total.",
          );
        const copy = canvas(target.width, target.height);
        draw(copy, orig);
        defer.push({ copy, ms });
      }
    }
    if (mode === "zip")
      return new Blob([zipSync(files, { level: 0 })], {
        type: "application/zip",
      });
    if (gif) return gif.save();
    signal.throwIfAborted();
    if (!format || !target.captureStream)
      throw Error("No compatible video encoder here.");
    const even = canvas(
      target.width + (target.width % 2),
      target.height + (target.height % 2),
    );
    return await captureSlides(
      even,
      format,
      2000000,
      30,
      defer.map((f) => f.ms),
      (i) => draw(even, defer[i].copy),
      signal,
    );
  } finally {
    read.stop();
  }
}
export function registerMotion(kit) {
  const {
    tool,
    files,
    selected,
    line,
    field,
    node,
    button,
    number,
    download,
    decodePhoto,
    active,
    onClose,
    status,
  } = kit;
  for (const [mode, title, category, info, aliases] of [
    [
      "photos",
      "GIF maker",
      "Images",
      "Loop a sequence of still images.",
      "animated gif",
    ],
    [
      "video",
      "Video to GIF",
      "Video",
      "Turn a short, silent excerpt into a GIF.",
      "animate clip",
    ],
    [
      "zip",
      "GIF frames",
      "Images",
      "Extract composited PNG frames as a ZIP.",
      "extract animated images",
    ],
    [
      "compress",
      "GIF compressor",
      "Images",
      "Reduce dimensions or colors and adjust speed.",
      "resize animated gif",
    ],
    [
      "movie",
      "GIF to video",
      "Video",
      "Record a GIF as a silent video.",
      "gif to mp4 webm",
    ],
  ]) {
    tool(
      title,
      category,
      category === "Images" ? "image" : "film",
      info,
      () => {
        const video = mode === "video",
          photos = mode === "photos",
          clip = video || photos;
        const f = files(
          video
            ? "video/*,.mp4,.webm,.mov"
            : photos
              ? "image/jpeg,image/png,image/webp,.png,.jpg,.jpeg,.webp"
              : "image/gif,.gif",
          photos,
        );
        const first = mode === "zip" ? null : line();
        const width =
          first && field("Maximum width (px)", "number", 480, first);
        const colors =
          mode !== "movie" &&
          first &&
          field("Colors", ["32", "64", "128", "256"], "128", first);
        const fps =
          clip && field("Frames per second", "number", photos ? 2 : 8, first);
        const r = video && line(),
          from = video && field("Start (seconds)", "number", 0, r),
          length = video && field("Length (seconds)", "number", 3, r);
        const speed = !clip && first && field("Speed (×)", "number", 1, first);
        const fmt =
          mode === "movie" && field("Video format", formats().reverse());
        node(
          "p",
          mode === "zip"
            ? "Up to 300 frames and 40 megapixels total."
            : mode === "movie"
              ? "Exports one silent loop. Keep this tab visible until the file is ready. Timing may vary by browser."
              : "Up to 40 megapixels across the animation. Transparent areas become white. File size can increase.",
        );
        const current = active();
        let job;
        const stop = () => {
          job?.abort();
          job = null;
        };
        onClose(stop);
        const progress = (i, n) => {
          if (current() && job && !job.signal.aborted)
            status("Frame " + (i + 1) + " of " + n);
        };
        const actions = line();
        const run = button(
          mode === "zip"
            ? "Download PNGs"
            : mode === "movie"
              ? "Export video"
              : "Export GIF",
          async () => {
            const list = selected(f);
            job = new AbortController();
            const { signal } = job;
            cancel.hidden = false;
            try {
              const w = width ? number(width, 16, 1280, true) : 4096;
              const palette = colors ? Number(colors.value) : 0;
              let result;
              if (clip) {
                const rate = number(fps, 0.2, 24);
                const out = await writer();
                if (photos) {
                  if (list.length > 150)
                    throw Error("Choose up to 150 photos.");
                  let c;
                  for (const [i, file] of list.entries()) {
                    signal.throwIfAborted();
                    const img = await decodePhoto(file);
                    try {
                      if (img.width * img.height > 32e6)
                        throw Error(
                          "Reduce large images to 32 megapixels first.",
                        );
                      c ??= canvas(
                        ...dimensions(img.width, img.height, w, list.length),
                      );
                      draw(c, img);
                      out.add(c, 1000 / rate, palette);
                      progress(i, list.length);
                    } finally {
                      img.close?.();
                    }
                    await tick();
                  }
                } else {
                  const media = document.createElement("video"),
                    url = URL.createObjectURL(list[0]);
                  try {
                    media.muted = true;
                    await loadVideo(media, url, signal);
                    const start = number(from, 0, media.duration);
                    const len = Math.min(
                      number(length, 0.1, 30),
                      media.duration - start,
                    );
                    const count = Math.ceil(len * rate);
                    if (!count || count > 240)
                      throw Error("Select 1–240 frames within the clip.");
                    const c = canvas(
                      ...dimensions(
                        media.videoWidth,
                        media.videoHeight,
                        w,
                        count,
                      ),
                    );
                    for (let i = 0; i < count; i++) {
                      await seek(media, start + i / rate, signal);
                      draw(c, media);
                      out.add(c, 1000 / rate, palette);
                      progress(i, count);
                    }
                  } finally {
                    detach(media);
                    URL.revokeObjectURL(url);
                  }
                }
                result = out.save();
              } else
                result = await convertFrames(
                  list[0],
                  mode,
                  w,
                  palette,
                  speed ? number(speed, 0.25, 4) : 1,
                  fmt?.value,
                  signal,
                  progress,
                );
              if (!current() || signal.aborted) return;
              download("MunchKit." + result.type.split("/")[1], result);
              status("Exported " + result.size.toLocaleString() + " bytes.");
            } catch (error) {
              if (!signal.aborted) throw error;
            } finally {
              cancel.hidden = true;
              job = null;
            }
          },
          actions,
        );
        const cancel = button(
          "Cancel",
          () => {
            if (run.disabled) {
              stop();
              status("Canceled.");
            }
          },
          actions,
          "secondary",
        );
        cancel.hidden = true;
        for (const input of [
          f,
          width,
          colors,
          fps,
          from,
          length,
          speed,
          fmt,
        ].filter(Boolean)) {
          input.oninput = () => {
            stop();
            status();
          };
        }
      },
      aliases,
    );
  }
}
