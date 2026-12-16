import { encodeLimited } from "../encode-limit.js";
import { checkSize } from "../pictures/index.js";
import { physicalPixels, pageGrid, withDensity } from "./formats.js";

export const sizes = {
  "140 × 60 px": [140, 60, "px"],
  "200 × 230 px": [200, 230, "px"],
  "240 × 320 px": [240, 320, "px"],
  "400 × 400 px": [400, 400, "px"],
  "600 × 600 px": [600, 600, "px"],
  "25 × 35 mm": [25, 35, "mm"],
  "35 × 45 mm": [35, 45, "mm"],
  "40 × 50 mm": [40, 50, "mm"],
  "2 × 2 in": [2, 2, "in"],
};
export function limitBytes(input) {
  if (!input) return 0;
  const value = String(input).trim();
  if (!/^(?:\d+(?:\.\d{0,3})?|\.\d{1,3})$/.test(value))
    throw Error("Use a decimal KB amount with up to three places.");
  const bytes = Math.round(Number(value) * 1000);
  if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > 120000000)
    throw Error("Choose a limit from 0.001 to 120,000 KB.");
  return bytes;
}
export function convertLength(value, from, to, dpi) {
  const ratio = { mm: 25.4, cm: 2.54, in: 1, px: dpi };
  const v = (value * ratio[to]) / ratio[from];
  if (!Number.isFinite(v) || v <= 0)
    throw Error("Check the dimensions and DPI.");
  return to === "px"
    ? Math.max(1, Math.round(v))
    : Math.round(v * 10000) / 10000;
}

// Canvas encoders may write their own density in APP0, EXIF or Photoshop
// blocks. Replace those on the freshly encoded JPEG, preserving ICC and scans.
export function withJpegDensity(bytes, dpi) {
  const n = bytes.length;
  if (!Number.isInteger(dpi) || dpi < 36 || dpi > 1200)
    throw Error("Use 36–1,200 DPI.");
  if (
    n < 8 ||
    bytes[0] !== 255 ||
    bytes[1] !== 216 ||
    bytes[n - 2] !== 255 ||
    bytes[n - 1] !== 217
  )
    throw Error("Could not read the encoded JPEG.");
  const jfif = Uint8Array.of(
    255,
    216,
    255,
    224,
    0,
    16,
    74,
    70,
    73,
    70,
    0,
    1,
    2,
    1,
    dpi >> 8,
    dpi & 255,
    dpi >> 8,
    dpi & 255,
    0,
    0,
  );
  const parts = [jfif];
  for (let i = 2; i + 4 <= n;) {
    const marker = bytes[i + 1],
      len = bytes[i + 2] * 256 + bytes[i + 3],
      end = i + 2 + len;
    if (bytes[i] !== 255 || len < 2 || end > n - 2) break;
    if (marker === 218)
      return new Blob([...parts, bytes.subarray(i)], { type: "image/jpeg" });
    if (![224, 225, 237].includes(marker)) parts.push(bytes.subarray(i, end));
    i = end;
  }
  throw Error("Missing JPEG image data.");
}
export async function encodePhoto(
  canvas,
  { dpi, jpeg, quality, limit },
  valid,
) {
  const mime = jpeg ? "image/jpeg" : "image/png";
  let smallest = Infinity;
  async function sample(q) {
    const raw = await new Promise((resolve) => canvas.toBlob(resolve, mime, q));
    if (!valid()) return null;
    if (!raw?.size || raw.type !== mime)
      throw Error(
        "The browser could not encode this picture. Reduce its size.",
      );
    const bytes = new Uint8Array(await raw.arrayBuffer());
    if (!valid()) return null;
    const file = (jpeg ? withJpegDensity : withDensity)(bytes, dpi);
    smallest = Math.min(smallest, file.size);
    return file;
  }
  let result;
  try {
    result = await encodeLimited(
      sample,
      mime,
      jpeg ? quality : 100,
      limit,
      valid,
    );
  } catch (e) {
    if (limit && Number.isFinite(smallest) && smallest > limit)
      throw Error(
        "Could not meet " +
          limit.toLocaleString() +
          " bytes at this size. Smallest tested file was " +
          smallest.toLocaleString() +
          " bytes. " +
          (jpeg
            ? "Raise the limit or reduce the dimensions."
            : "Choose JPEG or raise the limit."),
      );
    throw e;
  }
  if (!valid()) return null;
  if (!result?.blob?.size || (limit && result.blob.size > limit))
    throw Error("This file cannot meet your size limit.");
  return result;
}

export function photoArea(image, w, h, { cover, zoom, horizontal, vertical }) {
  const scale = cover
    ? (Math.max(w / image.width, h / image.height) * zoom) / 100
    : Math.min(w / image.width, h / image.height);
  const width = image.width * scale,
    height = image.height * scale;
  const dx = w - width,
    dy = h - height;
  return {
    x: dx * (cover ? horizontal / 100 : 0.5),
    y: dy * (cover ? vertical / 100 : 0.5),
    width,
    height,
    dx,
    dy,
  };
}
export function captionSpace(w, h, count) {
  if (!count) return 0;
  if (w < 70 || h < 42) throw Error("Use at least 70 × 42 px for a caption.");
  return Math.max(
    12 * count + 2,
    Math.round((Math.min(h * 0.18, w * 0.21) * count) / 2),
  );
}

function draw(canvas, image, p, preview) {
  const { W, H, w, h, grid, lines, strip, area } = p;
  const ratio = preview ? Math.min(1, 1050 / Math.max(W, H)) : 1;
  canvas.width = Math.max(1, Math.round(W * ratio));
  canvas.height = Math.max(1, Math.round(H * ratio));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Choose a smaller output size.");
  ctx.scale(canvas.width / W, canvas.height / H);
  ctx.imageSmoothingQuality = "high";
  if (p.densityOnly) {
    ctx.drawImage(image, 0, 0);
    return;
  }
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  const textStyles = lines.map((text) => {
    const lineH = (strip - 2) / lines.length;
    const cap = Math.floor(lineH * 0.8);
    ctx.font = "600 " + cap + "px Arial, sans-serif";
    const width = ctx.measureText(text).width;
    const size = Math.floor(cap * Math.min(1, (w - 8) / Math.max(1, width)));
    if (size < 7)
      throw Error(
        "The caption is too long for this frame. Shorten it or increase the dimensions.",
      );
    return { text, size, lineH };
  });
  function tile(x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h - strip);
    ctx.clip();
    ctx.drawImage(image, area.x, area.y, area.width, area.height);
    ctx.restore();
    if (!strip) return;
    ctx.fillStyle = "#1b1b1b";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    textStyles.forEach(({ text, size, lineH }, i) => {
      ctx.font = "600 " + size + "px Arial, sans-serif";
      ctx.fillText(
        text,
        x + w / 2,
        y + h - strip + 1 + (i + 0.5) * lineH,
        w - 6,
      );
    });
  }
  if (!grid) tile(0, 0);
  else
    for (let r = 0; r < grid.rows; r++)
      for (let c = 0; c < grid.cols; c++)
        tile(grid.x + c * (w + grid.gap), grid.y + r * (h + grid.gap));
}

export function registerPrint(kit) {
  kit.tool(
    "Print photo",
    "Images",
    "scaling",
    "Prepare a photo for upload, set DPI or print a sheet.",
    () => mount(kit),
    "resize image cm mm units inches passport exam signature photo size A4 sheet custom density dpi changer 140x60 ssc upsc ibps neet jee thumb jpeg jpg name date KB upload",
  );
}
function mount({
  active,
  node,
  button,
  files,
  selected,
  field,
  number,
  onClose,
  decodePhoto,
  status,
  download,
}) {
  const here = active();
  const picker = files("image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp");
  const panel = node("div", "", "art-print");
  const inputs = node("div", "", "print-controls", panel);
  const row = (parent) => node("div", "", "line", parent || inputs);
  const note = (s, parent = inputs) => node("small", s, "file-hint", parent);
  function numeric(label, value, min, max, step, parent) {
    const el = field(label, "number", value, parent);
    el.min = min;
    el.max = max;
    el.step = step;
    return el;
  }
  const first = row();
  const output = field(
    "Output",
    ["Single", "A4", "Letter", "Set DPI only"],
    "Single",
    first,
  );
  const format = field("Format", ["JPEG", "PNG"], "JPEG", first);
  const dpi = numeric("DPI", 300, 36, 1200, 1, first);
  const settings = row();
  const preset = field(
    "Size preset",
    ["Custom", ...Object.keys(sizes)],
    "35 × 45 mm",
    settings,
  );
  const framing = field(
    "Framing",
    ["Center crop", "Fit on white"],
    undefined,
    settings,
  );
  const dims = row();
  const width = numeric("Width", 35, 0.0001, 8192, 0.0001, dims);
  const height = numeric("Height", 45, 0.0001, 8192, 0.0001, dims);
  const units = field("Units", ["mm", "cm", "in", "px"], "mm", dims);
  let lastUnit = units.value;
  const upload = row();
  const cap = numeric(
    "Maximum KB (optional)",
    undefined,
    0.001,
    120000,
    0.001,
    upload,
  );
  cap.placeholder = "No limit";
  const quality = numeric("Quality (%)", 95, 1, 100, 1, upload);
  const uploadHelp = note(
    "1 KB = 1,000 bytes. JPEG quality can drop to fit. Dimensions stay fixed. PNG size is checked without lossy compression.",
  );
  const caption = row();
  const name = field("Full name (optional)", "text", "", caption);
  name.maxLength = 100;
  name.spellcheck = false;
  const date = field("Date (optional)", "date", "", caption);
  const markers = node("div", "", "print-adjust", inputs);
  const ranges = row(markers);
  const axes = ["Zoom", "Horizontal", "Vertical"].map((label, i) => {
    const el = field(label, "range", undefined, ranges);
    el.min = i ? 0 : 100;
    el.max = i ? 100 : 300;
    el.step = 1;
    el.value = i ? 50 : 100;
    return el;
  });
  const [zoom, horizontal, vertical] = axes;
  const reset = row(markers);
  const recenter = button(
    "Recenter",
    () => {
      horizontal.value = vertical.value = 50;
      zoom.value = 100;
      refresh();
    },
    reset,
    "secondary",
  );
  note("Drag the photo or adjust the sliders.", reset);
  const sizingNote = note("");
  const preview = node("div", "", "print-preview", panel);
  const summary = node("output", "", "", preview);
  const frame = node("div", "", "print-mat", preview);
  const canvas = node("canvas", "", "art-canvas", frame);
  canvas.setAttribute("aria-label", "Print photo preview");
  canvas.hidden = true;
  const empty = node(
    "span",
    "Choose a photo to preview the crop.",
    "file-hint",
    frame,
  );
  const measure = node("output", "", "print-size", preview);
  measure.setAttribute("aria-live", "polite");
  const buttons = row(preview);
  const save = button("Download JPEG", () => prepare(true), buttons);
  const check = button(
    "Check size",
    () => prepare(false),
    buttons,
    "secondary",
  );
  note(
    "Exports omit original metadata, including embedded credits and GPS. Verify the dimensions and file limit against your form.",
    preview,
  );
  let image,
    plan,
    cache,
    running,
    drag,
    token = 0,
    version = 0,
    previewTimer,
    measureTimer;
  const single = () => output.value === "Single",
    only = () => output.value === "Set DPI only",
    cover = () => framing.value === "Center crop";
  const jpeg = () => single() && format.value === "JPEG";
  const hide = (el, hidden) => (el.parentElement.hidden = hidden);
  function controls() {
    recenter.disabled = check.disabled = !image;
    save.disabled = !image || save.hasAttribute("aria-busy");
    hide(format, !single());
    hide(quality, !jpeg());
    settings.hidden = dims.hidden = caption.hidden = only();
    upload.hidden = uploadHelp.hidden = !single();
    markers.hidden = only() || !cover();
    save.textContent = jpeg() ? "Download JPEG" : "Download PNG";
    axes.forEach(
      (el, i) =>
        (el.parentElement.firstChild.textContent =
          ["Zoom", "Horizontal", "Vertical"][i] + " · " + el.value + "%"),
    );
    sizingNote.textContent = only()
      ? "Save a PNG at its original pixel dimensions with a new density value. Some viewers ignore DPI."
      : single()
        ? "Sizes are starting points. A caption uses space inside the selected frame."
        : "Print the PNG at actual size. Copies have 3 mm gaps and at least 8 mm page margins.";
    canvas.classList.toggle("print-pan", !only() && cover());
    const px = units.value === "px";
    width.step = height.step = px ? 1 : 0.0001;
    width.min = height.min = px ? 1 : 0.0001;
  }
  function getPlan() {
    const d = number(dpi, 36, 1200, true);
    const densityOnly = only();
    const side = (el) =>
      physicalPixels(
        number(el, +el.min, 8192, units.value === "px"),
        units.value,
        d,
      );
    const w = densityOnly ? image.width : side(width),
      h = densityOnly ? image.height : side(height);
    const grid =
      single() || densityOnly ? null : pageGrid(w, h, output.value, d);
    const W = grid ? grid.width : w,
      H = grid ? grid.height : h;
    checkSize(W, H);
    const lines = densityOnly
      ? []
      : [name.value.trim(), date.value].filter(Boolean);
    const strip = captionSpace(w, h, lines.length);
    const area = photoArea(image, w, h - strip, {
      cover: cover(),
      zoom: +zoom.value,
      horizontal: +horizontal.value,
      vertical: +vertical.value,
    });
    const limit = single() ? limitBytes(cap.value) : 0;
    if (single() && cap.validity.badInput)
      throw Error("Enter a KB limit, or clear it for no limit.");
    return {
      densityOnly,
      w,
      h,
      W,
      H,
      grid,
      lines,
      strip,
      area,
      dpi: d,
      limit,
      jpeg: jpeg(),
      quality: jpeg() ? number(quality, 1, 100, true) : 100,
    };
  }
  function clearPreview() {
    plan = null;
    cache = null;
    canvas.hidden = true;
    canvas.width = 0;
    empty.hidden = false;
    summary.textContent = "";
    measure.textContent = "";
  }
  function report(error) {
    measure.classList.add("print-error");
    measure.textContent = error.message;
    status(error.message, true);
  }
  function render() {
    previewTimer = null;
    if (!here() || !image) return;
    try {
      const p = getPlan();
      draw(canvas, image, p, true);
      plan = p;
      canvas.hidden = false;
      empty.hidden = true;
      horizontal.disabled = Math.abs(p.area.dx) < 0.01;
      vertical.disabled = Math.abs(p.area.dy) < 0.01;
      summary.textContent =
        p.W +
        " × " +
        p.H +
        " px · " +
        p.dpi +
        " DPI" +
        (p.grid
          ? " · " +
            p.grid.rows * p.grid.cols +
            " copies at " +
            p.w +
            " × " +
            p.h +
            " px"
          : "");
      measure.textContent =
        p.W * p.H <= 2000000
          ? "Checking exact size…"
          : "Check size to measure the full file.";
      const id = version;
      if (p.W * p.H <= 2000000)
        measureTimer = setTimeout(() => {
          if (id === version && here()) void prepare(false);
        }, 280);
    } catch (e) {
      clearPreview();
      empty.textContent = "Check your settings.";
      report(e);
    }
  }
  function refresh(event) {
    version++;
    cache = null;
    drag = null;
    clearTimeout(measureTimer);
    measure.classList.remove("print-error");
    measure.textContent = "";
    controls();
    status();
    // Page presets can change the canvas aspect ratio. Lay out the new
    // preview now so a click can't land where Download was one frame ago.
    if (event?.target?.tagName === "SELECT") {
      clearTimeout(previewTimer);
      render();
      return;
    }
    previewTimer ??= setTimeout(render, 30);
  }
  async function prepare(exporting) {
    if (!image) {
      if (exporting) throw Error("Choose a photo first.");
      return;
    }
    if (previewTimer || !plan) {
      clearTimeout(previewTimer);
      render();
    }
    clearTimeout(measureTimer);
    if (!plan) return;
    const id = version,
      p = plan,
      img = image;
    const valid = () => here() && id === version;
    const attached = () => here() && img === image;
    const filename = "print-photo." + (p.jpeg ? "jpg" : "png");
    try {
      let result = cache;
      if (!cache) {
        measure.classList.remove("print-error");
        measure.textContent = "Checking exact size…";
        const prior = running;
        if (!prior || prior.id !== id) {
          // A size check can become a requested download while encoding.
          // Keep that snapshot across edits, but release it on close or
          // file replacement. Only the current version may update Preview.
          const job = { id, requested: exporting };
          const needed = () => valid() || (job.requested && attached());
          job.promise = (async () => {
            if (prior) await prior.promise.catch(() => {});
            if (!needed()) return null;
            const full = document.createElement("canvas");
            try {
              draw(full, img, p, false);
              return await encodePhoto(full, p, needed);
            } finally {
              full.width = 0;
            }
          })();
          running = job;
        }
        if (exporting) running.requested = true;
        result = await running.promise;
        if (!result || !attached()) return;
        if (exporting) download(filename, result.blob);
        if (!valid()) return;
        cache = result;
        // Let the displayed crop reflect the compression used for the file.
        if (p.jpeg && p.W * p.H <= 2000000) {
          let bitmap;
          try {
            bitmap = await decodePhoto(result.blob);
            if (valid()) {
              const ctx = canvas.getContext("2d");
              ctx.save();
              ctx.resetTransform();
              ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
              ctx.restore();
            }
          } catch {
            // Keep the uncompressed framing preview when decoding is unavailable.
          } finally {
            bitmap?.close?.();
          }
          if (!valid()) return;
        }
      } else if (exporting) download(filename, result.blob);
      const { blob, quality: used } = result;
      const kb = blob.size / 1000;
      measure.textContent =
        kb.toFixed(3) +
        " KB · " +
        blob.size.toLocaleString() +
        " bytes" +
        (p.limit ? " ≤ " + p.limit.toLocaleString() : "") +
        (p.jpeg
          ? " · Quality " + used + (used < 25 ? " (low)" : "")
          : " · PNG");
      if (exporting) status(summary.textContent + " · " + measure.textContent);
    } catch (e) {
      if (valid()) report(e);
      else if (exporting && attached()) status(e.message, true);
    } finally {
      if (running?.id === id) running = null;
    }
  }
  function match() {
    preset.value =
      Object.keys(sizes).find((label) => {
        const [a, b, u] = sizes[label];
        return u === units.value && a === +width.value && b === +height.value;
      }) || "Custom";
  }
  preset.oninput = () => {
    const set = sizes[preset.value];
    if (set) {
      width.value = set[0];
      height.value = set[1];
      lastUnit = units.value = set[2];
    }
  };
  width.oninput = height.oninput = match;
  units.oninput = () => {
    if (lastUnit !== units.value) {
      for (const el of [width, height])
        if (+el.value > 0 && +dpi.value >= 36 && +dpi.value <= 1200)
          el.value = convertLength(
            +el.value,
            lastUnit,
            units.value,
            +dpi.value,
          );
      lastUnit = units.value;
    }
    match();
  };
  for (const el of inputs.querySelectorAll("input,select"))
    el.addEventListener("input", refresh);
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || !plan || !cover() || only()) return;
    const rect = canvas.getBoundingClientRect();
    canvas.setPointerCapture(e.pointerId);
    drag = {
      x: e.clientX,
      y: e.clientY,
      startX: +horizontal.value,
      startY: +vertical.value,
      p: plan,
      rect,
    };
  };
  canvas.onpointermove = (e) => {
    if (!drag || !e.isPrimary) return;
    const { x, y, startX, startY, p, rect } = drag;
    if (Math.abs(p.area.dx) > 0.01)
      horizontal.value =
        startX + (100 * (e.clientX - x) * p.W) / rect.width / p.area.dx;
    if (Math.abs(p.area.dy) > 0.01)
      vertical.value =
        startY + (100 * (e.clientY - y) * p.H) / rect.height / p.area.dy;
    const keep = drag;
    refresh();
    drag = keep;
  };
  canvas.onlostpointercapture = () => {
    drag = null;
  };
  function release() {
    token++;
    version++;
    drag = null;
    clearTimeout(measureTimer);
    clearTimeout(previewTimer);
    previewTimer = null;
    image?.close?.();
    image = null;
    clearPreview();
    controls();
  }
  onClose(release);
  picker.onchange = async () => {
    release();
    status();
    empty.textContent = "Choose a photo to preview the crop.";
    if (!picker.files.length) return;
    const id = token;
    try {
      const [file] = selected(picker);
      const pic = await decodePhoto(file);
      if (!here() || id !== token) {
        pic.close?.();
        return;
      }
      image = pic;
      checkSize(pic.width, pic.height);
      horizontal.value = vertical.value = 50;
      zoom.value = 100;
      refresh();
    } catch (e) {
      if (here() && id === token) {
        release();
        status(
          e.name === "Error"
            ? e.message
            : "Choose a readable JPEG, PNG or WebP.",
          true,
        );
      }
    }
  };
  controls();
}
