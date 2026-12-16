import { photoFilter } from "../photo-adjustments.js";

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
export function layout(width, height, p) {
  if (!(width > 0 && height > 0) || width * height > 34e6)
    throw Error("Choose a video up to 34 megapixels per frame.");
  const {
    left = 0,
    top = 0,
    right = 0,
    bottom = 0,
    turn = 0,
    ratio = "Source",
    fit = "Fill",
    edge = 1920,
  } = p;
  const x = (width * left) / 100,
    y = (height * top) / 100;
  const w = (width * (100 - left - right)) / 100,
    h = (height * (100 - top - bottom)) / 100;
  if (w < 2 || h < 2)
    throw Error("Reduce the crop so at least two pixels remain on each axis.");
  const sideways = turn % 180 !== 0;
  const rw = sideways ? h : w,
    rh = sideways ? w : h;
  const [a, b] = ratio.split(":").map(Number);
  const aspect = ratio === "Source" ? rw / rh : a / b;
  if (!Number.isFinite(aspect) || aspect <= 0 || edge < 2 || edge > 1920)
    throw Error("Check the output size and aspect ratio.");
  const long = Math.min(edge, Math.max(rw, rh));
  const cw = even(long * Math.min(1, aspect)),
    ch = even(long * Math.min(1, 1 / aspect));
  const scale = (fit === "Fit" ? Math.min : Math.max)(cw / rw, ch / rh);
  return { x, y, w, h, cw, ch, dw: w * scale, dh: h * scale };
}

export function interval(duration, p) {
  const { start = 0, end = duration, speed = 1 } = p;
  if (!Number.isFinite(duration) || duration <= 0)
    throw Error("This browser could not determine clip duration.");
  if (start < 0 || end > duration + 0.001 || start >= Math.min(end, duration))
    throw Error("Choose start and end times inside the clip, in that order.");
  const seconds = (Math.min(end, duration) - start) / speed;
  if (!Number.isFinite(seconds) || seconds < 0.2 || seconds > 180)
    throw Error(
      "Choose a section that plays for 0.2 to 180 seconds after speed changes.",
    );
  return { start, end: Math.min(end, duration), speed, seconds };
}

export function bitrate(p, seconds) {
  if (!p.target) return Math.round(p.mbps * 1e6);
  // Budget for container overhead and the optional audio stream.
  const bits =
    Math.floor((p.target * 8000000 * 0.94) / seconds) - (p.mute ? 0 : 128000);
  if (bits < 100000)
    throw Error("Increase the target size or shorten this section.");
  return Math.min(bits, 10000000);
}

export function times(duration, n) {
  return Array.from({ length: n }, (_, i) => (duration * (i + 0.5)) / n);
}

export function drawFrame(ctx, video, area, p, seconds) {
  const { cw, ch, w, h, x, y, dw, dh } = area;
  ctx.fillStyle = p.background || "#13141b";
  ctx.fillRect(0, 0, cw, ch);
  ctx.save();
  ctx.translate(cw / 2, ch / 2);
  ctx.scale(p.flip === "Horizontal" ? -1 : 1, p.flip === "Vertical" ? -1 : 1);
  ctx.rotate(((p.turn || 0) * Math.PI) / 180);
  const color = p.brightness !== undefined;
  if (color && "filter" in ctx) {
    ctx.filter =
      "brightness(" +
      p.brightness +
      "%) contrast(" +
      p.contrast +
      "%) saturate(" +
      p.color +
      "%)";
  }
  ctx.drawImage(video, x, y, w, h, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
  // Some WebKit builds have no canvas filters. Match the photo editor’s
  // pixel adjustments, keeping the video tool’s wider saturation range.
  if (color && !("filter" in ctx)) {
    const frame = ctx.getImageData(0, 0, cw, ch);
    photoFilter([p.brightness, p.contrast, p.color], 300)(frame.data);
    ctx.putImageData(frame, 0, 0);
  }
  if (p.caption && seconds >= (p.from ?? 0) && seconds < (p.to ?? Infinity)) {
    const lines = p.caption.split(/\r?\n/);
    const size = Math.max(1, Math.round((Math.min(cw, ch) * p.font) / 100));
    ctx.font = "bold " + size + "px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const line = size * 1.3,
      block = lines.length * line;
    const top =
      p.position === "Top"
        ? ch * 0.07
        : p.position === "Center"
          ? (ch - block) / 2
          : ch * 0.93 - block;
    ctx.fillStyle = "rgba(0,0,0,.7)";
    ctx.fillRect(0, top, cw, block);
    ctx.fillStyle = p.ink;
    lines.forEach((s, i) =>
      ctx.fillText(s, cw * 0.5, top + (i + 0.5) * line, cw * 0.92),
    );
  }
}
