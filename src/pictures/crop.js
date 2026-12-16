import { imageLayout } from "../core.js";

const clamp = (x, max) => Math.max(0, Math.min(x, max));
export function placeCrop(image, width, height, cx, cy) {
  const { width: w, height: h } = image;
  if (
    ![w, h, width, height, cx, cy].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    width > w + 1e-6 ||
    height > h + 1e-6
  )
    throw Error("Keep the crop inside the photo.");
  return {
    x: clamp(cx - width / 2, w - width),
    y: clamp(cy - height / 2, h - height),
    width,
    height,
  };
}
export function dragCrop(image, a, b) {
  const x = Math.round(clamp(Math.min(a.x, b.x), image.width - 1));
  const y = Math.round(clamp(Math.min(a.y, b.y), image.height - 1));
  return {
    x,
    y,
    width: Math.max(1, Math.round(clamp(Math.max(a.x, b.x), image.width)) - x),
    height: Math.max(
      1,
      Math.round(clamp(Math.max(a.y, b.y), image.height)) - y,
    ),
  };
}
// Keep the hand-drawn dimensions as the reference for every slider event.
// Reapplying each change to the previous rounded result distorts the crop.
export function zoomDimensions(image, base, level) {
  const scale = Math.min(
    base.level / level,
    image.width / base.width,
    image.height / base.height,
  );
  return [
    Math.max(1, Math.round(base.width * scale)),
    Math.max(1, Math.round(base.height * scale)),
  ];
}
export function registerSocialCrop(kit) {
  kit.tool(
    "Social crop",
    "Images",
    "ratio",
    "Frame a photo by hand or choose a social aspect ratio.",
    () => mount(kit),
    "image square story feed ratio custom crop freehand pan zoom",
  );
}

function mount({
  active,
  files,
  field,
  button,
  line,
  node,
  number,
  status,
  download,
  onClose,
  selected,
  decodePhoto,
}) {
  const here = active();
  const picker = files(
    "image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif",
  );
  const row = line();
  const aspect = field(
    "Aspect ratio",
    ["1:1", "4:5", "16:9", "9:16", "3:2", "4:3", "Original", "Free"],
    undefined,
    row,
  );
  const view = field("View", ["Crop preview", "Full photo"], undefined, row);
  const zoom = field("Zoom (%)", "range", 100, row);
  zoom.min = 100;
  zoom.max = 800;
  zoom.step = 1;
  const hint = node("small", "", "file-hint");
  const canvas = node("canvas", "", "pictures-canvas crop-view");
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "group");
  canvas.setAttribute(
    "aria-label",
    "Crop area. Arrow keys move, Shift moves ten pixels. Plus and minus zoom. Home recenters.",
  );
  canvas.hidden = true;
  const detail = node("p");
  const position = line();
  const x = field("Left (px)", "number", 0, position),
    y = field("Top (px)", "number", 0, position);
  const width = field("Crop width", "number", undefined, position),
    height = field("Crop height", "number", undefined, position);
  x.min = y.min = 0;
  width.min = height.min = 1;
  const actions = line();
  const center = button("Center", () => move(0, 0, true), actions, "secondary");
  const resetButton = button(
    "Reset crop",
    () => {
      reset();
      redraw();
    },
    actions,
    "secondary",
  );
  const opts = line();
  const format = field("Export as", ["JPEG", "PNG", "WebP"], "PNG", opts),
    quality = field("Quality (1–100)", "number", 82, opts);
  quality.min = 1;
  quality.max = 100;
  const output = field("Width in pixels", "number", undefined, opts);
  output.min = 1;
  output.max = 12000;
  output.placeholder = "Native";
  node(
    "small",
    "Exports omit original tags and credits. JPEG adds white behind transparent areas.",
    "file-hint",
  );

  let pic,
    crop,
    freeBase,
    drag,
    revision = 0,
    generation = 0,
    frame = 0;
  const free = () => aspect.value === "Free",
    overview = () => view.selectedIndex === 1;
  function controls() {
    center.disabled = resetButton.disabled = zoom.disabled = !pic;
    zoom.parentElement.firstChild.textContent = "Zoom · " + zoom.value + "%";
    width.parentElement.hidden = height.parentElement.hidden = !free();
    quality.disabled = format.value === "PNG";
    position.hidden = !pic;
    canvas.classList.toggle("crop-draw", free() && overview());
    hint.textContent =
      (overview()
        ? free()
          ? "Drag a new box. Switch to Crop preview to pan."
          : "Drag the box or click to place it."
        : "Drag the photo to pan.") +
      " Focus the preview to use arrows, Shift for 10 px, and + or − to zoom.";
  }
  function sync() {
    if (!crop) return;
    x.max = Math.floor(pic.width - crop.width + 1e-6);
    y.max = Math.floor(pic.height - crop.height + 1e-6);
    x.value = Math.min(+x.max, Math.round(crop.x));
    y.value = Math.min(+y.max, Math.round(crop.y));
    width.value = Math.round(crop.width);
    height.value = Math.round(crop.height);
  }
  function reset() {
    zoom.max = 800;
    zoom.value = 100;
    drag = null;
    if (!pic) return;
    const { w, h } = imageLayout(
      pic,
      free() || aspect.value === "Original" ? null : aspect.value,
    );
    crop = placeCrop(pic, w, h, pic.width / 2, pic.height / 2);
    freeBase = { width: w, height: h, level: 100 };
    width.max = pic.width;
    height.max = pic.height;
    sync();
  }
  function validate() {
    if (!pic || !crop) throw Error("Choose a picture first.");
    if (free()) for (const el of [width, height]) number(el, 1, +el.max, true);
    for (const el of [x, y]) number(el, 0, +el.max, true);
    return imageLayout(
      crop,
      null,
      output.value || output.validity.badInput
        ? number(output, 1, 12000, true)
        : undefined,
    );
  }
  function render(target, preview) {
    const full = preview && overview();
    const bounds = full
      ? { x: 0, y: 0, width: pic.width, height: pic.height }
      : crop;
    const { width: w, height: h } = bounds;
    const scale = 1280 / Math.max(w, h);
    const size = preview ? null : validate();
    target.width = preview ? Math.max(1, Math.round(w * scale)) : size.width;
    target.height = preview ? Math.max(1, Math.round(h * scale)) : size.height;
    const ctx = target.getContext("2d");
    if (!ctx) throw Error("Use a smaller photo.");
    if (format.value === "JPEG") {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, target.width, target.height);
    }
    ctx.imageSmoothingQuality = preview ? "medium" : "high";
    ctx.drawImage(
      pic,
      bounds.x,
      bounds.y,
      w,
      h,
      0,
      0,
      target.width,
      target.height,
    );
    if (!preview) return;
    if (full || drag) {
      const rx = target.width / w,
        ry = target.height / h;
      const a = (crop.x - bounds.x) * rx,
        b = (crop.y - bounds.y) * ry,
        c = crop.width * rx,
        d = crop.height * ry;
      if (full) {
        ctx.fillStyle = "rgba(14,17,25,.62)";
        ctx.beginPath();
        ctx.rect(0, 0, target.width, target.height);
        ctx.rect(a, b, c, d);
        ctx.fill("evenodd");
      }
      ctx.lineWidth = Math.max(1, Math.max(target.width, target.height) / 560);
      ctx.strokeStyle = "#ffffff";
      ctx.strokeRect(a, b, c, d);
      ctx.strokeStyle = "rgba(255,255,255,.65)";
      ctx.beginPath();
      for (const i of [1 / 3, 2 / 3]) {
        ctx.moveTo(a + c * i, b);
        ctx.lineTo(a + c * i, b + d);
        ctx.moveTo(a, b + d * i);
        ctx.lineTo(a + c, b + d * i);
      }
      ctx.stroke();
    }
    canvas.hidden = false;
    detail.textContent = "";
    const { W, H } = validate();
    output.placeholder = String(imageLayout(crop, null).W);
    detail.textContent =
      "Source " +
      pic.width +
      " × " +
      pic.height +
      " · Crop " +
      Math.round(crop.width) +
      " × " +
      Math.round(crop.height) +
      " · Export " +
      W +
      " × " +
      H +
      " px";
  }
  function redraw() {
    revision++;
    controls();
    status();
    if (!pic || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!here() || !pic) return;
      try {
        render(canvas, true);
      } catch (e) {
        status(e.message, true);
      }
    });
  }
  function at(bounds, dx, dy, center = false) {
    const { x, y, width: w, height: h } = bounds;
    crop = placeCrop(
      pic,
      w,
      h,
      center ? pic.width / 2 : x + w / 2 + dx,
      center ? pic.height / 2 : y + h / 2 + dy,
    );
    sync();
    redraw();
  }
  function move(dx, dy, center = false) {
    if (crop) at(crop, dx, dy, center);
  }
  function magnify() {
    if (!pic) return;
    const { w, h } = imageLayout(
      pic,
      free() || aspect.value === "Original" ? null : aspect.value,
    );
    const [a, b] = free()
      ? zoomDimensions(pic, freeBase, +zoom.value)
      : [(w * 100) / +zoom.value, (h * 100) / +zoom.value];
    crop = placeCrop(
      pic,
      a,
      b,
      crop.x + crop.width / 2,
      crop.y + crop.height / 2,
    );
    sync();
    redraw();
  }
  function updateZoom() {
    const level = Math.round(
      100 * Math.min(pic.width / crop.width, pic.height / crop.height),
    );
    freeBase = { width: crop.width, height: crop.height, level };
    zoom.max = Math.max(800, level);
    zoom.value = level;
  }
  function manual(event) {
    if (!pic) return;
    revision++;
    try {
      const w = free() ? number(width, 1, pic.width, true) : crop.width;
      const h = free() ? number(height, 1, pic.height, true) : crop.height;
      const left = number(x, 0, pic.width - 1, true),
        top = number(y, 0, pic.height - 1, true);
      crop = placeCrop(pic, w, h, left + w / 2, top + h / 2);
      if (free() && [width, height].includes(event.target)) updateZoom();
      sync();
      redraw();
    } catch (e) {
      status(e.message, true);
    }
  }
  for (const f of [x, y, width, height]) f.oninput = manual;
  for (const f of [format, output, quality, view]) f.oninput = redraw;
  aspect.oninput = () => {
    view.selectedIndex = free() ? 1 : 0;
    reset();
    redraw();
  };
  zoom.oninput = magnify;
  canvas.onkeydown = (e) => {
    const steps = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (!crop || e.altKey || e.ctrlKey || e.metaKey) return;
    if (Object.hasOwn(steps, e.key))
      move(...steps[e.key].map((v) => v * (e.shiftKey ? 10 : 1)));
    else if (e.key === "Home") move(0, 0, true);
    else if (["+", "=", "-"].includes(e.key)) {
      zoom.value = +zoom.value + (e.key === "-" ? -10 : 10);
      magnify();
    } else return;
    e.preventDefault();
  };
  function point(e, area) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * area.width) / rect.width,
      y: ((e.clientY - rect.top) * area.height) / rect.height,
    };
  }
  canvas.onpointerdown = (e) => {
    if (!crop || !e.isPrimary || e.button !== 0) return;
    canvas.focus({ preventScroll: true });
    canvas.setPointerCapture(e.pointerId);
    const area = overview() ? pic : crop;
    const p = point(e, area);
    if (
      overview() &&
      !free() &&
      (p.x < crop.x ||
        p.x > crop.x + crop.width ||
        p.y < crop.y ||
        p.y > crop.y + crop.height)
    ) {
      crop = placeCrop(pic, crop.width, crop.height, p.x, p.y);
      sync();
    }
    drag = { area, origin: p, start: crop };
    redraw();
  };
  canvas.onpointermove = (e) => {
    if (!drag || !e.isPrimary) return;
    const { origin, start, area } = drag;
    const p = point(e, area);
    if (overview() && free()) {
      crop = dragCrop(pic, origin, p);
      updateZoom();
      sync();
      redraw();
    } else {
      const sign = overview() ? 1 : -1;
      at(
        start,
        Math.round((p.x - origin.x) * sign),
        Math.round((p.y - origin.y) * sign),
      );
    }
  };
  canvas.onlostpointercapture = () => {
    drag = null;
    redraw();
  };
  function release() {
    generation++;
    revision++;
    cancelAnimationFrame(frame);
    frame = 0;
    pic?.close?.();
    pic = crop = freeBase = drag = null;
    canvas.hidden = true;
    canvas.width = 0;
    output.value = "";
    detail.textContent = "";
    controls();
  }
  onClose(release);
  picker.onchange = async () => {
    release();
    status();
    if (!picker.files.length) return;
    const token = generation;
    try {
      const [file] = selected(picker);
      const image = await decodePhoto(file);
      if (!here() || token !== generation) {
        image.close?.();
        return;
      }
      pic = image;
      if (
        pic.width * pic.height > 64000000 ||
        Math.max(pic.width, pic.height) > 32000
      )
        throw Error(
          "Choose a photo up to 64 megapixels and 32,000 px per side.",
        );
      reset();
      redraw();
    } catch (e) {
      if (here() && generation === token) {
        release();
        status(
          e.name === "Error" ? e.message : "Choose a readable picture.",
          true,
        );
      }
    }
  };
  button("Download image", async () => {
    validate();
    const type = "image/" + format.value.toLowerCase();
    const q = quality.disabled ? 1 : number(quality, 1, 100, true) / 100;
    const target = document.createElement("canvas");
    const id = revision;
    try {
      render(target, false);
      const blob = await new Promise((resolve) =>
        target.toBlob(resolve, type, q),
      );
      if (!here() || id !== revision) return;
      if (!blob?.size || blob.type !== type)
        throw Error(
          "This browser could not export that format. Try PNG or a smaller width.",
        );
      if (
        (await download("MunchKit-crop." + type.split("/")[1], blob)) ===
          false ||
        !here() ||
        id !== revision
      )
        return;
      status(
        target.width +
          " × " +
          target.height +
          " px · " +
          blob.size.toLocaleString() +
          " bytes",
      );
    } finally {
      target.width = 0;
    }
  });
  controls();
}
