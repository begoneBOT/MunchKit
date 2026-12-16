import { checkSize } from "../pictures/index.js";
import {
  physicalPixels,
  pageGrid,
  ico,
  withDensity,
  toData,
  fromData,
  simulate,
  matrices,
  isolateInk,
} from "./formats.js";

const accept = "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
const make = () => document.createElement("canvas");
const encode = (c) =>
  new Promise((yes, no) =>
    c.toBlob(
      (b) =>
        b?.size
          ? yes(b)
          : no(Error("Could not export. Reduce the dimensions.")),
      "image/png",
    ),
  );
function fit(ctx, img, x, y, w, h, cover = false) {
  const scale = (cover ? Math.max : Math.min)(w / img.width, h / img.height);
  const dw = img.width * scale,
    dh = img.height * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}
function pixels(ctx, fn, ...args) {
  const frame = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  fn(frame.data, ...args);
  ctx.putImageData(frame, 0, 0);
}
function label(ctx, text, w, h, font, color) {
  ctx.fillStyle = color;
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const metrics = ctx.measureText(text);
  ctx.fillText(
    text,
    w / 2,
    h / 2 +
      (metrics.actualBoundingBoxAscent - metrics.actualBoundingBoxDescent) / 2,
    0.9 * w,
  );
}
function requireImage(img) {
  if (!img) throw Error("Choose an image first.");
  return img;
}
export function registerArt(kit) {
  const {
    tool,
    work,
    field,
    files,
    selected,
    node,
    button,
    line,
    download,
    status,
    output,
    number,
    onClose,
    active,
    decodePhoto,
  } = kit;
  function count(row, name, value, min, max, step = 1) {
    const el = field(name, "number", value, row);
    el.min = min;
    el.max = max;
    el.step = step;
    return el;
  }
  const read = (el) => number(el, +el.min, +el.max, el.step === "1");
  const hide = (el, hidden) => (el.parentElement.hidden = hidden);
  const note = (text) => node("small", text, "file-hint");
  function studio(title, icon, desc, aliases, source, setup) {
    tool(
      title,
      "Images",
      icon,
      desc,
      () => {
        const here = active(),
          picker = source ? files(accept) : null;
        let photo,
          revision = 0,
          load = 0,
          timer;
        const canvas = make();
        canvas.className = "art-canvas";
        canvas.setAttribute("aria-label", title + " preview");
        const spec = setup(canvas, update);
        const summary = node("p");
        work.append(canvas);
        spec.after?.();
        const actions = line();
        async function save(icoMode = false) {
          const id = revision;
          const full = make();
          try {
            const frames = [];
            const sizes = icoMode ? [16, 32, 48, 64, 128, 256] : [null];
            for (const size of sizes) {
              draw(full, size);
              const blob = await encode(full);
              if (!here() || revision !== id) return;
              frames.push({ size, blob });
            }
            const result = icoMode
              ? ico(frames)
              : spec.export
                ? await spec.export(frames[0].blob)
                : frames[0].blob;
            if (!here() || revision !== id) return;
            download(
              icoMode
                ? "favicon.ico"
                : title.toLowerCase().replaceAll(" ", "-") + ".png",
              result,
            );
            status(result.size.toLocaleString() + " bytes");
          } finally {
            full.width = 0;
          }
        }
        button("Download PNG", () => save(), actions);
        if (spec.ico)
          button("Download ICO", () => save(true), actions, "secondary");
        if (source)
          note(
            "Still PNG exports omit source metadata, including embedded credits and GPS.",
          );
        function draw(target, size) {
          const [w, h] = size ? [size, size] : spec.size(photo);
          checkSize(w, h);
          const ratio =
            target === canvas ? Math.min(1, 1024 / Math.max(w, h)) : 1;
          target.width = Math.max(1, Math.round(w * ratio));
          target.height = Math.max(1, Math.round(h * ratio));
          const ctx = target.getContext("2d");
          if (!ctx) throw Error("Use smaller dimensions.");
          ctx.imageSmoothingQuality = "high";
          ctx.scale(target.width / w, target.height / h);
          const detail = spec.paint(ctx, w, h, photo);
          if (target === canvas) {
            summary.textContent =
              w + " × " + h + " px" + (detail ? " · " + detail : "");
            canvas.hidden = false;
          }
        }
        function preview() {
          timer = undefined;
          if (!here()) return;
          status();
          if (source === "required" && !photo) {
            canvas.hidden = true;
            summary.textContent = "";
            return;
          }
          try {
            draw(canvas);
          } catch (err) {
            canvas.hidden = true;
            summary.textContent = "";
            status(err.message, true);
          }
        }
        function update() {
          revision++;
          timer ??= setTimeout(preview, 25);
        }
        for (const el of work.querySelectorAll("input,select,textarea"))
          if (el !== picker && !el.readOnly)
            el.addEventListener("input", update);
        function clear() {
          load++;
          revision++;
          clearTimeout(timer);
          timer = undefined;
          photo?.close?.();
          photo = null;
          canvas.width = 0;
          canvas.hidden = true;
          summary.textContent = "";
        }
        onClose(clear);
        if (picker)
          picker.onchange = async () => {
            clear();
            const id = load;
            if (!picker.files.length) return preview();
            try {
              const [f] = selected(picker);
              status("Reading image…");
              const bitmap = await decodePhoto(f);
              if (!here() || id !== load) {
                bitmap.close?.();
                return;
              }
              photo = bitmap;
              checkSize(photo.width, photo.height);
              spec.loaded?.();
              preview();
            } catch (e) {
              if (here() && id === load) {
                clear();
                status(
                  e.name === "Error"
                    ? e.message
                    : "Choose a readable PNG, WebP or JPEG.",
                  true,
                );
              }
            }
          };
        preview();
      },
      aliases,
    );
  }

  studio(
    "Backdrop studio",
    "palette",
    "Generate mesh gradients, patterns and placeholders.",
    "solid gradient background generator noise texture dots stripes grid css pattern placeholder image wallpaper",
    false,
    () => {
      const row = line(),
        type = field(
          "Style",
          [
            "Mesh",
            "Linear",
            "Solid",
            "Dots",
            "Grid",
            "Stripes",
            "Noise",
            "Placeholder",
          ],
          undefined,
          row,
        );
      const width = count(row, "Width (px)", 1600, 1, 8192),
        height = count(row, "Height (px)", 900, 1, 8192);
      const colors = line(),
        fields = ["#182642", "#f47656", "#844ad9", "#ffdb83"].map((v, i) =>
          field(["Base", "Accent", "Glow", "Light"][i], "color", v, colors),
        );
      const options = line(),
        pitch = count(options, "Spacing (px)", 36, 4, 512),
        angle = count(options, "Degrees", 125, 0, 360),
        word = field("Custom text", "text", "", options);
      word.maxLength = 100;
      word.placeholder = "Width × height";
      const seed = count(options, "Seed", 73, 0, 99999);
      let css;
      function settings() {
        const s = type.value;
        fields.forEach((el, i) =>
          hide(el, i >= (s === "Mesh" ? 4 : s === "Solid" ? 1 : 2)),
        );
        const pattern = ["Dots", "Grid", "Stripes"].includes(s);
        hide(pitch, !pattern);
        hide(angle, s !== "Linear");
        hide(word, s !== "Placeholder");
        hide(seed, s !== "Noise");
        options.hidden = ["Mesh", "Solid"].includes(s);
        if (css) css.hidden = ["Mesh", "Noise", "Placeholder"].includes(s);
      }
      type.oninput = settings;
      return {
        size: () => [read(width), read(height)],
        after() {
          css = node("div", "", "art-code");
          const label = node("small", "CSS background", "file-hint", css);
          const result = output("backdrop.css");
          css.append(result.parentElement, work.lastElementChild);
          settings();
        },
        paint(ctx, w, h) {
          const [a, b, c, d] = fields.map((el) => el.value);
          const code = css.querySelector("textarea");
          code.value = "";
          const mode = type.value;
          let style = a;
          ctx.fillStyle = a;
          ctx.fillRect(0, 0, w, h);
          if (mode === "Mesh") {
            ctx.save();
            ctx.scale(w, h);
            for (const [x, y, r, color] of [
              [0.12, 0.91, 0.89, c],
              [0.97, 0.1, 0.92, b],
              [0.76, 0.9, 0.63, d],
              [0.42, 0.27, 0.49, b],
            ]) {
              const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
              grad.addColorStop(0, color);
              grad.addColorStop(1, color + "00");
              ctx.fillStyle = grad;
              ctx.fillRect(0, 0, 1, 1);
            }
            ctx.restore();
          } else if (mode === "Linear") {
            const deg = read(angle),
              theta = (deg * Math.PI) / 180,
              dx = Math.sin(theta),
              dy = -Math.cos(theta);
            const len = (Math.abs(dx * w) + Math.abs(dy * h)) / 2;
            const g = ctx.createLinearGradient(
              w / 2 - len * dx,
              h / 2 - len * dy,
              w / 2 + len * dx,
              h / 2 + len * dy,
            );
            g.addColorStop(0, a);
            g.addColorStop(1, b);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, w, h);
            style = "linear-gradient(" + deg + "deg, " + a + ", " + b + ")";
          } else if (mode === "Placeholder") {
            label(
              ctx,
              word.value || w + " × " + h,
              w,
              h,
              "600 " + Math.min(w / 7, h * 0.24) + "px sans-serif",
              b,
            );
          } else if (mode === "Noise") {
            let state = read(seed);
            const [lo, hi] = [a, b].map((v) =>
              v
                .slice(1)
                .match(/../g)
                .map((x) => parseInt(x, 16)),
            );
            pixels(ctx, (data) => {
              for (let i = 0; i < data.length; i += 4) {
                state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
                const t = state / 4294967296;
                for (let j = 0; j < 3; j++)
                  data[i + j] = lo[j] + (hi[j] - lo[j]) * t;
              }
            });
          } else if (mode !== "Solid") {
            const n = read(pitch),
              tile = make(),
              repeat = " 0 0 / " + n + "px " + n + "px";
            tile.width = tile.height = n;
            const p = tile.getContext("2d");
            p.fillStyle = b;
            if (mode === "Dots") {
              p.beginPath();
              p.arc(n / 2, n / 2, n / 7, 0, Math.PI * 2);
              p.fill();
              style =
                "radial-gradient(circle, " +
                b +
                " " +
                (n / 7).toFixed(2) +
                "px, transparent 0)" +
                repeat +
                " " +
                a;
            } else if (mode === "Grid") {
              p.fillRect(0, 0, n, 1);
              p.fillRect(0, 0, 1, n);
              style =
                "linear-gradient(" +
                b +
                " 1px, transparent 0)" +
                repeat +
                ", linear-gradient(90deg, " +
                b +
                " 1px, transparent 0)" +
                repeat +
                " " +
                a;
            } else {
              p.fillRect(0, 0, n / 2, n);
              style =
                "linear-gradient(90deg, " + b + " 50%, " + a + " 0)" + repeat;
            }
            ctx.fillStyle = ctx.createPattern(tile, "repeat");
            ctx.fillRect(0, 0, w, h);
          }
          if (!css.hidden) code.value = "background: " + style + ";";
        },
      };
    },
  );

  studio(
    "Favicon maker",
    "star",
    "Turn an emoji, monogram or picture into a site icon.",
    "image png to ico emoji favicon generator letter icon",
    "optional",
    () => {
      const row = line(),
        mode = field("Source", ["Text or emoji", "Image"], undefined, row),
        text = field("Mark", "text", "✦", row);
      text.maxLength = 24;
      const colors = line(),
        bg = field("Tile", "color", "#fe712d", colors),
        fg = field("Ink", "color", "#161728", colors),
        shape = field(
          "Shape",
          ["Rounded", "Square", "Transparent"],
          undefined,
          colors,
        );
      const sizes = line(),
        size = field(
          "PNG size",
          ["16", "32", "48", "64", "128", "180", "192", "256", "512"],
          "256",
          sizes,
        ),
        pad = count(sizes, "Padding (%)", 9, 0, 40);
      note(
        "ICO includes six PNG sizes from 16 to 256 pixels. Emoji appearance depends on local fonts.",
      );
      function show() {
        hide(text, mode.selectedIndex === 1);
        hide(fg, mode.selectedIndex === 1);
        hide(bg, shape.value === "Transparent");
      }
      mode.oninput = shape.oninput = show;
      return {
        ico: true,
        loaded() {
          mode.selectedIndex = 1;
          show();
        },
        size: () => [+size.value, +size.value],
        paint(ctx, w, h, img) {
          if (shape.value !== "Transparent") {
            ctx.beginPath();
            ctx.roundRect(0, 0, w, h, shape.value === "Rounded" ? w * 0.23 : 0);
            ctx.clip();
            ctx.fillStyle = bg.value;
            ctx.fillRect(0, 0, w, h);
          }
          const off = (w * read(pad)) / 100,
            side = w - 2 * off;
          ctx.translate(off, off);
          if (mode.selectedIndex) fit(ctx, requireImage(img), 0, 0, side, side);
          else {
            if (!text.value.trim()) throw Error("Enter a letter or emoji.");
            label(
              ctx,
              text.value,
              side,
              side,
              "bold " + side * 0.85 + "px sans-serif",
              fg.value,
            );
          }
        },
      };
    },
  );

  studio(
    "Print photo",
    "scaling",
    "Size ID photos, set DPI or lay out a print sheet.",
    "resize image cm mm units inches passport exam signature photo size A4 sheet custom density dpi changer 140x60 ssc upsc ibps neet jee thumb",
    "required",
    () => {
      const row = line(),
        mode = field(
          "Output",
          ["Single", "A4", "Letter", "Set DPI only"],
          undefined,
          row,
        ),
        dpi = count(row, "DPI", 300, 36, 1200);
      const dims = line(),
        width = count(dims, "Width", 35, 0.01, 8192, 0.01),
        height = count(dims, "Height", 45, 0.01, 8192, 0.01),
        unit = field("Units", ["mm", "cm", "in", "px"], undefined, dims),
        sizing = field(
          "Framing",
          ["Center crop", "Fit on white"],
          undefined,
          dims,
        );
      mode.oninput = () => (dims.hidden = mode.value === "Set DPI only");
      note(
        "Enter the dimensions required by your application and verify the crop. Print at actual size. Some viewers ignore DPI. Sheets allow 8 mm margins.",
      );
      let grid, w, h;
      return {
        size(img) {
          const d = read(dpi);
          requireImage(img);
          grid = null;
          if (dims.hidden) return [img.width, img.height];
          w = physicalPixels(read(width), unit.value, d);
          h = physicalPixels(read(height), unit.value, d);
          if (!mode.selectedIndex) return [w, h];
          grid = pageGrid(w, h, mode.value, d);
          return [grid.width, grid.height];
        },
        paint(ctx, W, H, img) {
          if (dims.hidden) {
            ctx.drawImage(img, 0, 0);
            return dpi.value + " DPI";
          }
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, W, H);
          const draw = (x, y) =>
            fit(ctx, img, x, y, w, h, !sizing.selectedIndex);
          if (!grid) draw(0, 0);
          else {
            const { rows, cols, x, y, gap } = grid;
            for (let i = 0; i < cols; i++)
              for (let j = 0; j < rows; j++)
                draw(x + i * (w + gap), y + j * (h + gap));
          }
          return (
            dpi.value +
            " DPI" +
            (grid
              ? " · " +
                grid.rows * grid.cols +
                " copies at " +
                w +
                " × " +
                h +
                " px"
              : "")
          );
        },
        async export(blob) {
          const dpiValue = read(dpi);
          return withDensity(
            new Uint8Array(await blob.arrayBuffer()),
            dpiValue,
          );
        },
      };
    },
  );

  studio(
    "Color vision",
    "swatch-book",
    "Preview a picture with different color perception.",
    "color blind blindness image simulator deuteranopia protanopia tritanopia monochrome",
    "required",
    () => {
      const mode = field("View", [...Object.keys(matrices), "Original"]);
      note(
        "Approximate design preview using the Machado, Oliveira and Fernandes color vision model at full severity.",
      );
      return {
        size(img) {
          requireImage(img);
          return [img.width, img.height];
        },
        paint(ctx, w, h, img) {
          ctx.drawImage(img, 0, 0);
          if (mode.value !== "Original") pixels(ctx, simulate, mode.value);
        },
      };
    },
  );

  studio(
    "Signature studio",
    "file-pen-line",
    "Draw, type or lift dark ink from light paper.",
    "signature maker creator generator photo extraction remove white transparent background online",
    "optional",
    (canvas, update) => {
      const row = line(),
        mode = field("Source", ["Draw", "Type", "Photo"], undefined, row),
        ink = field("Ink", "color", "#1a2544", row);
      const opts = line(),
        text = field("Your name", "text", "", opts),
        font = field("Style", ["Script", "Italic", "Bold"], undefined, opts);
      text.maxLength = 80;
      const width = count(opts, "Pen width", 6, 1, 32),
        cut = count(opts, "Paper cutoff", 190, 10, 255);
      const buttons = line();
      const strokes = [];
      let current,
        length = 0;
      button(
        "Undo",
        () => {
          length -= strokes.pop()?.length || 0;
          current = null;
          update();
        },
        buttons,
        "secondary",
      );
      button(
        "Clear drawing",
        () => {
          strokes.length = length = 0;
          current = null;
          update();
        },
        buttons,
        "secondary",
      );
      note(
        "Draw inside the box or switch to Type. For a photo, crop around your own signature first. Light paper becomes transparent. Inspect the result before use.",
      );
      function show() {
        const m = mode.selectedIndex;
        hide(text, m !== 1);
        hide(font, m !== 1);
        hide(width, m !== 0);
        hide(cut, m !== 2);
        buttons.hidden = m !== 0;
        canvas.style.touchAction = m ? "auto" : "none";
        canvas.style.cursor = m ? "auto" : "crosshair";
        current = null;
      }
      mode.oninput = show;
      show();
      function point(e) {
        const box = canvas.getBoundingClientRect();
        if (length >= 30000) {
          status("Drawing limit reached. Undo or clear a stroke.", true);
          return;
        }
        current.push([
          ((e.clientX - box.left) * 960) / box.width,
          ((e.clientY - box.top) * 320) / box.height,
        ]);
        length++;
        update();
      }
      canvas.onpointerdown = (e) => {
        if (
          mode.selectedIndex ||
          !e.isPrimary ||
          e.button !== 0 ||
          length >= 30000
        )
          return;
        canvas.setPointerCapture(e.pointerId);
        current = [];
        strokes.push(current);
        point(e);
      };
      canvas.onpointermove = (e) => {
        if (current && e.isPrimary) point(e);
      };
      canvas.onpointerup =
        canvas.onpointercancel =
        canvas.onlostpointercapture =
          () => {
            current = null;
          };
      return {
        loaded() {
          mode.selectedIndex = 2;
          show();
        },
        size(img) {
          if (mode.selectedIndex !== 2) return [960, 320];
          requireImage(img);
          return [img.width, img.height];
        },
        paint(ctx, w, h, img) {
          const exporting = ctx.canvas !== canvas;
          if (mode.selectedIndex === 2) {
            ctx.drawImage(img, 0, 0);
            pixels(ctx, isolateInk, ink.value, read(cut));
          } else if (mode.selectedIndex) {
            if (!text.value.trim() && exporting)
              throw Error("Enter your name.");
            label(
              ctx,
              text.value,
              w,
              h,
              [
                "154px cursive",
                "italic 154px serif",
                "bold italic 154px sans-serif",
              ][font.selectedIndex],
              ink.value,
            );
          } else {
            if (!strokes.length && exporting)
              throw Error("Draw a signature first.");
            ctx.strokeStyle = ink.value;
            ctx.lineWidth = read(width);
            ctx.lineCap = ctx.lineJoin = "round";
            for (const stroke of strokes) {
              ctx.beginPath();
              ctx.moveTo(...stroke[0]);
              for (const p of stroke) ctx.lineTo(...p);
              if (stroke.length === 1)
                ctx.lineTo(stroke[0][0] + 0.01, stroke[0][1]);
              ctx.stroke();
            }
          }
        },
      };
    },
  );

  tool(
    "Image Base64",
    "Images",
    "binary",
    "Convert a picture to a data URL or decode one.",
    () => {
      const here = active(),
        picker = files(accept);
      note(
        "PNG, JPEG or WebP up to 4 MiB. Encoded data includes original metadata. For ordinary text, use Base64.",
      );
      const data = field("Base64 or image data URL", "area");
      data.maxLength = 6000000;
      const canvas = node("canvas");
      canvas.hidden = true;
      let id = 0,
        blob;
      function clear() {
        id++;
        blob = null;
        canvas.width = 0;
        canvas.hidden = true;
      }
      onClose(clear);
      data.oninput = clear;
      async function show(file) {
        clear();
        const task = id;
        let bitmap;
        try {
          bitmap = await decodePhoto(file);
          if (!here() || id !== task) return;
          const { width, height } = bitmap;
          checkSize(width, height);
          const scale = Math.min(1, 800 / Math.max(width, height));
          canvas.width = Math.max(1, Math.round(width * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          canvas
            .getContext("2d")
            .drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          canvas.hidden = false;
          blob = file;
          status(
            width +
              " × " +
              height +
              " px · " +
              file.size.toLocaleString() +
              " bytes",
          );
        } catch {
          if (here() && task === id)
            status("Use a valid PNG, JPEG or WebP up to 20 megapixels.", true);
        } finally {
          bitmap?.close?.();
        }
      }
      picker.onchange = async () => {
        clear();
        data.value = "";
        const task = id;
        try {
          const [file] = selected(picker);
          if (file.size > 4 * 1024 ** 2) throw Error("Select up to 4 MiB.");
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (here() && task === id) {
            data.value = toData(bytes);
            await show(file);
          }
        } catch (e) {
          if (here() && task === id) status(e.message, true);
        }
      };
      const row = line();
      button("Decode", () => show(fromData(data.value)), row);
      button(
        "Save image",
        () => {
          if (!blob) throw Error("Decode your data first.");
          download("picture." + blob.type.split("/")[1], blob);
        },
        row,
        "secondary",
      );
      button(
        "Save text",
        () => {
          if (!data.value) throw Error("Choose an image or paste data.");
          download(
            "picture.txt",
            new Blob([data.value], { type: "text/plain" }),
          );
        },
        row,
        "secondary",
      );
      button(
        "Select all",
        () => {
          data.focus();
          data.select();
        },
        row,
        "secondary",
      );
    },
    "image base64 encode decode png jpg data uri",
  );
}
