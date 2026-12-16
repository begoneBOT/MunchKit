import { palette } from "./pixels.js";

export function tagSummary(tags) {
  if (!tags) return "";
  const {
    Make,
    Model,
    DateTimeOriginal,
    ISO,
    FNumber,
    ExposureTime,
    Artist,
    Copyright,
  } = tags;
  return [
    [Make, Model].filter(Boolean).join(" "),
    DateTimeOriginal,
    ISO && "ISO " + ISO,
    FNumber && "ƒ/" + FNumber,
    ExposureTime > 0 &&
      (ExposureTime < 1 ? "1/" + Math.round(1 / ExposureTime) : ExposureTime) +
        " s",
    Artist,
    Copyright,
  ]
    .filter(Boolean)
    .map((t) => String(t).slice(0, 120))
    .join(" · ");
}
async function cameraInfo(file) {
  if (!/image\/(jpeg|webp|avif|png)/i.test(file.type)) return "";
  try {
    const { parse } = await import("exifr");
    const bytes = new Uint8Array(
      await file.slice(0, 1024 * 1024).arrayBuffer(),
    );
    const tags = await parse(bytes, {
      pick: [
        "Make",
        "Model",
        "DateTimeOriginal",
        "ISO",
        "FNumber",
        "ExposureTime",
        "Artist",
        "Copyright",
      ],
      gps: false,
      reviveValues: false,
    });
    return tagSummary(tags);
  } catch {
    return "";
  }
}
export function gallery(kit, canvas, refresh) {
  const { line, node, button, output, field, number, active } = kit;
  const here = active();
  node(
    "small",
    "Choose up to 40 photos totaling 36 megapixels. Use the filmstrip or the arrow keys on a thumbnail to switch photos.",
    "file-hint",
  );
  const strip = node("div", "", "picture-strip");
  const row = line();
  const previous = button(
    "Previous",
    () => change(index - 1),
    row,
    "secondary",
  );
  const next = button("Next", () => change(index + 1), row, "secondary");
  const zoom = field("View", ["Fit", "100%", "200%", "400%"], "Fit", row);
  const amount = field("Palette size", "number", 6, row);
  amount.min = 1;
  amount.max = 24;
  const facts = node("p");
  let pane,
    box,
    swatches,
    images = [],
    index = 0,
    current;
  function change(i, focus = false) {
    if (!images.length) return;
    index = (i + images.length) % images.length;
    const el = strip.children[index];
    if (focus) el.focus({ preventScroll: true });
    strip.scrollLeft =
      el.offsetLeft - strip.clientWidth / 2 + el.offsetWidth / 2;
    refresh();
  }
  function picture(i, pic) {
    const thumbnail = document.createElement("canvas");
    const factor = Math.min(1, 156 / Math.max(pic.width, pic.height));
    thumbnail.width = Math.max(1, Math.round(pic.width * factor));
    thumbnail.height = Math.max(1, Math.round(pic.height * factor));
    thumbnail
      .getContext("2d")
      .drawImage(pic.bitmap, 0, 0, thumbnail.width, thumbnail.height);
    const btn = button("", () => change(i), strip, "picture-thumb");
    btn.title = pic.file.name;
    btn.setAttribute("aria-label", "Photo " + (i + 1) + " · " + pic.file.name);
    const image = node("img", "", "", btn);
    image.alt = "";
    image.src = thumbnail.toDataURL();
    thumbnail.width = 0;
    btn.onkeydown = (e) => {
      if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
        change(index + (e.key === "ArrowLeft" ? -1 : 1), true);
      }
    };
  }
  function nav() {
    previous.hidden = next.hidden = strip.hidden = images.length < 2;
  }
  nav();
  return {
    inspect: true,
    previewScale: () => (zoom.selectedIndex ? 1 : undefined),
    start(pics) {
      images = [...pics];
      index = 0;
      nav();
      if (images.length > 1) images.forEach((pic, i) => picture(i, pic));
    },
    after() {
      pane = node("div", "", "picture-pane");
      pane.tabIndex = 0;
      pane.setAttribute("aria-label", "Image viewer");
      pane.hidden = true;
      pane.append(canvas);
      node(
        "small",
        "The palette groups similar colors from a reduced copy. Camera and credit details appear when readable.",
        "file-hint",
      );
      swatches = line();
      box = output("palette.txt");
      box.rows = 4;
    },
    release() {
      images = [];
      index = 0;
      current = null;
      strip.replaceChildren();
      facts.textContent = "";
      nav();
    },
    clear() {
      pane.hidden = true;
      swatches.replaceChildren();
      box.value = "";
    },
    size(pics) {
      const pic = pics[index];
      return [pic.width, pic.height];
    },
    detail(pics) {
      const { file, width, height } = pics[index];
      return (
        index +
        1 +
        " of " +
        pics.length +
        " · " +
        file.name +
        " · " +
        width +
        " × " +
        height +
        " px · " +
        file.size.toLocaleString() +
        " bytes · " +
        (file.type || "Unknown type")
      );
    },
    draw(ctx, pics, w, h) {
      const pic = pics[index];
      const count = number(amount, 1, 24, true);
      const factor = zoom.selectedIndex ? parseInt(zoom.value, 10) / 100 : 0;
      pane.hidden = false;
      pane.classList.toggle("picture-full", !!factor);
      canvas.style.width = factor ? w * factor + "px" : "";
      canvas.style.height = factor ? h * factor + "px" : "";
      ctx.drawImage(pic.bitmap, 0, 0);
      if (pic !== current) {
        current = pic;
        facts.textContent = "";
        pane.scrollLeft = pane.scrollTop = 0;
        for (const [i, btn] of [...strip.children].entries()) {
          btn.setAttribute("aria-pressed", String(i === index));
          btn.tabIndex = i === index ? 0 : -1;
        }
        pic.info ??= cameraInfo(pic.file);
        pic.info.then((s) => {
          if (here() && pic === current) facts.textContent = s;
        });
      }
      if (!pic.colors) {
        const small = document.createElement("canvas");
        const scale = Math.min(1, 360 / Math.max(w, h));
        small.width = Math.max(1, Math.round(w * scale));
        small.height = Math.max(1, Math.round(h * scale));
        const c = small.getContext("2d");
        c.drawImage(pic.bitmap, 0, 0, small.width, small.height);
        pic.colors = palette(
          c.getImageData(0, 0, small.width, small.height).data,
          24,
        );
        small.width = 0;
      }
      const hex = pic.colors.slice(0, count);
      swatches.replaceChildren();
      for (const value of hex) {
        const chip = node("span", value, "picture-chip", swatches);
        chip.style.borderTopColor = value;
      }
      box.value = hex.join("\n") || "Fully transparent";
    },
  };
}
