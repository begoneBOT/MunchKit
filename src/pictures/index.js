import { browserFrame, browserLayout } from "./browser.js";
import { gallery } from "./gallery.js";
import { zipSync } from "fflate";
import { ascii, effects, filterPixels } from "./pixels.js";

const accept =
  "image/jpeg,image/png,image/webp,image/avif,.jpg,.jpeg,.png,.webp,.avif";
export function checkSize(width, height) {
  if (
    ![width, height].every((x) => Number.isInteger(x) && x >= 1 && x <= 8192) ||
    width * height > 20000000
  )
    throw Error("Use up to 20 megapixels and 8,192 pixels per side.");
}
function surface(canvas, w, h) {
  checkSize(w, h);
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Reduce the image size and try again.");
  ctx.imageSmoothingQuality = "high";
  return ctx;
}
function encode(canvas) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob?.size
          ? resolve(blob)
          : reject(Error("Could not save. Try a smaller image.")),
      "image/png",
    ),
  );
}
function paint(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}
export function tileBounds(w, h, cols, rows, i) {
  const x = i % cols,
    y = Math.floor(i / cols);
  const left = Math.floor((x * w) / cols),
    top = Math.floor((y * h) / rows);
  return [
    left,
    top,
    Math.floor(((x + 1) * w) / cols) - left,
    Math.floor(((y + 1) * h) / rows) - top,
  ];
}
export function layout(pics, mode, cols, w, h, g) {
  const horizontal = mode === "Horizontal stitch",
    vertical = mode === "Vertical stitch";
  if (horizontal || vertical) {
    let length = 0,
      breadth = 0;
    const cells = pics.map(({ width, height }) => {
      const rect = horizontal
        ? [length, 0, width, height]
        : [0, length, width, height];
      length += (horizontal ? width : height) + g;
      breadth = Math.max(breadth, horizontal ? height : width);
      return rect;
    });
    length -= g;
    return {
      width: horizontal ? length : breadth,
      height: horizontal ? breadth : length,
      cells,
    };
  }
  cols = Math.min(cols, pics.length);
  const rows = Math.ceil(pics.length / cols),
    step = h + (mode === "Contact sheet" ? 32 : 0);
  return {
    width: cols * (w + g) - g,
    height: rows * (step + g) - g,
    cells: pics.map((_, i) => [
      (i % cols) * (w + g),
      Math.floor(i / cols) * (step + g),
      w,
      h,
    ]),
  };
}

export function registerPictures(kit) {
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
  function count(row, name, value, min, max) {
    const el = field(name, "number", value, row);
    el.min = min;
    el.max = max;
    return el;
  }
  const read = (el) => number(el, +el.min, +el.max, true);
  const hide = (el, hidden) => (el.parentElement.hidden = hidden);
  const note = (text) => node("small", text, "file-hint");
  function editor(name, icon, description, aliases, setup, multiple = false) {
    tool(
      name,
      "Images",
      icon,
      description,
      () => {
        const here = active(),
          picker = files(accept, multiple);
        let generation = 0,
          revision = 0,
          images = [],
          timer;
        const canvas = document.createElement("canvas");
        canvas.setAttribute("role", "img");
        canvas.setAttribute("aria-label", name + " preview");
        canvas.className = "pictures-canvas";
        canvas.hidden = true;
        const spec = setup(canvas, refresh);
        const detail = node("p");
        work.append(canvas);
        spec.after?.();
        if (!spec.inspect) {
          note(
            "PNG exports use one still frame and omit source metadata, including GPS and author credits. Keep your originals.",
          );
          button(spec.label || "Download PNG", async () => {
            if (!images.length) throw Error("Choose a readable picture first.");
            const id = revision,
              valid = () => here() && id === revision;
            if (spec.export) return spec.export(images, valid);
            const full = document.createElement("canvas");
            try {
              draw(full, false);
              const blob = await encode(full);
              if (!valid()) return;
              download(
                (spec.filename || name.toLowerCase().replaceAll(" ", "-")) +
                  ".png",
                blob,
              );
              status(
                full.width +
                  " × " +
                  full.height +
                  " px · " +
                  blob.size.toLocaleString() +
                  " bytes",
              );
            } finally {
              full.width = 0;
            }
          });
        }
        function draw(target, preview) {
          const first = images[0];
          const [w, h] = spec.size?.(images) ?? [first.width, first.height];
          checkSize(w, h);
          const ratio = preview
            ? (spec.previewScale?.() ?? Math.min(1, 960 / Math.max(w, h)))
            : 1;
          const ctx = surface(
            target,
            Math.max(1, Math.round(w * ratio)),
            Math.max(1, Math.round(h * ratio)),
          );
          ctx.scale(target.width / w, target.height / h);
          spec.draw(ctx, images, w, h, ratio);
          if (preview) {
            detail.textContent =
              spec.detail?.(images) ??
              w + " × " + h + " px" + (ratio < 1 ? " · Scaled preview" : "");
            target.hidden = false;
          }
        }
        function preview() {
          timer = undefined;
          if (!here() || !images.length) return;
          try {
            status();
            draw(canvas, true);
          } catch (e) {
            canvas.hidden = true;
            detail.textContent = "";
            spec.clear?.();
            status(e.message, true);
          }
        }
        function refresh() {
          revision++;
          if (images.length && !timer) timer = setTimeout(preview, 16);
        }
        for (const el of work.querySelectorAll("input,select,textarea"))
          if (el !== picker && !el.readOnly)
            el.addEventListener("input", refresh);
        function release() {
          generation++;
          revision++;
          clearTimeout(timer);
          timer = undefined;
          spec.release?.();
          for (const p of images) p.bitmap.close?.();
          images = [];
          canvas.hidden = true;
          canvas.width = 0;
          detail.textContent = "";
          spec.clear?.();
        }
        onClose(release);
        picker.onchange = async () => {
          release();
          status();
          if (!picker.files.length) return;
          const id = generation,
            pending = [];
          try {
            const list = selected(picker);
            if (list.length > (multiple ? 40 : 1))
              throw Error(
                multiple ? "Choose up to 40 pictures." : "Choose one picture.",
              );
            status("Reading pictures…");
            let pixels = 0;
            for (const file of list) {
              const bitmap = await decodePhoto(file);
              const { width, height } = bitmap;
              pending.push({ file, bitmap, width, height });
              if (!here() || id !== generation) return;
              checkSize(width, height);
              pixels += width * height;
              if (pixels > 36000000)
                throw Error("Choose pictures totaling up to 36 megapixels.");
            }
            spec.start?.(pending);
            images = pending.splice(0);
            preview();
          } catch (e) {
            if (here() && id === generation)
              status(
                e.name === "Error"
                  ? e.message
                  : "Choose readable PNG, JPEG, WebP or AVIF pictures.",
                true,
              );
          } finally {
            for (const p of pending) p.bitmap.close?.();
          }
        };
      },
      aliases,
    );
  }

  editor(
    "Photo effects",
    "swatch-book",
    "Preview colors, texture, blur and sharpness.",
    Object.keys(effects).join(" ") +
      " filters image noise edge pixel black white hue transparent background removal signature",
    () => {
      const row = line(),
        kind = field("Effect", Object.keys(effects), undefined, row),
        param = field("Amount", "range", undefined, row);
      const pair = line(),
        shadow = field("Shadow", "color", "#151343", pair),
        light = field("Highlight", "color", "#ffd893", pair);
      function caption() {
        if (effects[kind.value])
          param.parentElement.firstChild.textContent =
            effects[kind.value][0] + " · " + param.value;
      }
      function change() {
        const n = kind.value,
          range = effects[n];
        hide(param, !range);
        if (range) {
          param.min = range[1];
          param.max = range[2];
          param.value = range[3];
          caption();
        }
        pair.hidden = !["Duotone", "Colorize", "Remove solid color"].includes(
          n,
        );
        hide(shadow, n === "Colorize");
        hide(light, n === "Remove solid color");
        shadow.parentElement.firstChild.textContent =
          n === "Remove solid color" ? "Color to remove" : "Shadow";
        shadow.value = n === "Remove solid color" ? "#ffffff" : "#151343";
      }
      kind.oninput = change;
      param.oninput = caption;
      change();
      note(
        "Color removal makes every matching pixel transparent, including matching details inside the subject. Grain and fine patterns vary with preview scale.",
      );
      return {
        draw(ctx, [pic], w, h, scale) {
          ctx.drawImage(pic.bitmap, 0, 0, w, h);
          const data = ctx.getImageData(
            0,
            0,
            ctx.canvas.width,
            ctx.canvas.height,
          );
          const n = kind.value;
          const amount = ["Halftone", "Pixelate", "Blur"].includes(n)
            ? Math.max(1, Math.round(+param.value * scale))
            : +param.value;
          filterPixels(data, n, amount, shadow.value, light.value);
          ctx.putImageData(data, 0, 0);
        },
      };
    },
  );

  editor(
    "Photo layouts",
    "layers",
    "Make collages, contact sheets, strips or sprites.",
    "image stitch images sprite sheet grid combine join merge",
    () => {
      const row = line(),
        mode = field(
          "Layout",
          [
            "Collage",
            "Contact sheet",
            "Horizontal stitch",
            "Vertical stitch",
            "Sprite sheet",
          ],
          undefined,
          row,
        );
      const bg = field("Background", "color", "#faf7f1", row),
        gap = count(row, "Gap (px)", 12, 0, 512);
      const grid = line(),
        cols = count(grid, "Columns", 3, 1, 40),
        width = count(grid, "Cell width", 480, 1, 8192),
        height = count(grid, "Cell height", 360, 1, 8192);
      mode.oninput = () => {
        grid.hidden = mode.value.includes("stitch");
        hide(bg, mode.value === "Sprite sheet");
        gap.value = mode.value === "Sprite sheet" || grid.hidden ? 0 : 12;
      };
      note(
        "Uses picker order. Collages crop to fill. Contact sheets include filenames. Stitches keep original sizes. Sprite cells fit each picture on transparency.",
      );
      let plan;
      return {
        size(images) {
          plan = layout(
            images,
            mode.value,
            grid.hidden ? 1 : read(cols),
            grid.hidden ? 1 : read(width),
            grid.hidden ? 1 : read(height),
            read(gap),
          );
          return [plan.width, plan.height];
        },
        draw(ctx, images, w, h) {
          if (mode.value !== "Sprite sheet") paint(ctx, bg.value, 0, 0, w, h);
          images.forEach(({ file, bitmap, width, height }, i) => {
            const [x, y, cw, ch] = plan.cells[i];
            const scale = (mode.value === "Collage" ? Math.max : Math.min)(
              cw / width,
              ch / height,
            );
            const dw = width * scale,
              dh = height * scale;
            ctx.save();
            ctx.beginPath();
            ctx.rect(x, y, cw, ch);
            ctx.clip();
            ctx.drawImage(bitmap, x + (cw - dw) / 2, y + (ch - dh) / 2, dw, dh);
            ctx.restore();
            if (mode.value === "Contact sheet") {
              paint(ctx, "#20202a", x, y + ch, cw, 32);
              ctx.fillStyle = "#ffffff";
              ctx.font = "16px sans-serif";
              ctx.textAlign = "center";
              ctx.fillText(
                file.name.slice(0, 120),
                x + cw / 2,
                y + ch + 22,
                cw * 0.95,
              );
            }
          });
        },
      };
    },
    true,
  );

  editor(
    "Picture frame",
    "ratio",
    "Add a browser window, circle crop or rounded border.",
    "round image background screenshot studio browser header url mockup circle crop flip mirror transform",
    () => {
      const row = line(),
        shape = field(
          "Shape",
          ["Rounded", "Circle", "Rectangle", "Browser"],
          undefined,
          row,
        );
      const radius = count(row, "Corner radius (px)", 64, 0, 4096),
        padding = count(row, "Border (px)", 0, 0, 2048);
      const opts = line(),
        color = field("Border color", "color", "#f67f47", opts);
      const bg = field(
          "Background",
          ["Transparent", "Solid", "Soft gradient"],
          undefined,
          opts,
        ),
        fill = field("Fill", "color", "#fff6ea", opts);
      const flip = field("Flip", ["None", "Horizontal", "Vertical", "Both"]);
      const frameOptions = line();
      const theme = field("Window", ["Light", "Dark"], undefined, frameOptions);
      const address = field(
        "Address or title",
        "text",
        "example.com",
        frameOptions,
      );
      address.maxLength = 240;
      address.autocomplete = "off";
      address.spellcheck = false;
      const caption = note(
        "The address is display text only. No page is opened. Remove private details before sharing.",
      );
      let showing = false,
        prior = "Transparent",
        browserBackground = "Soft gradient";
      const update = () => {
        const browser = shape.value === "Browser";
        if (browser !== showing) {
          if (browser) {
            prior = bg.value;
            bg.value = browserBackground;
          } else {
            browserBackground = bg.value;
            bg.value = prior;
          }
          showing = browser;
        }
        bg.options[2].disabled = bg.options[2].hidden = !browser;
        frameOptions.hidden = caption.hidden = !browser;
        hide(flip, browser);
        hide(padding, browser);
        hide(color, browser);
        hide(radius, shape.value !== "Rounded");
        hide(fill, bg.value !== "Solid");
      };
      shape.oninput = bg.oninput = update;
      update();
      return {
        size([{ width, height }]) {
          if (shape.value === "Browser") {
            const frame = browserLayout(width, height);
            return [frame.width, frame.height];
          }
          const b = read(padding) * 2;
          if (shape.value === "Circle")
            width = height = Math.min(width, height);
          return [width + b, height + b];
        },
        draw(ctx, [pic], w, h, ratio) {
          if (shape.value === "Browser")
            return browserFrame(
              ctx,
              pic,
              theme.value,
              address.value,
              bg.value,
              fill.value,
              ratio,
            );
          const border = read(padding);
          const r =
            shape.value === "Circle"
              ? w / 2 - border
              : shape.value === "Rounded"
                ? Math.min(read(radius), Math.min(w, h) / 2 - border)
                : 0;
          if (bg.value === "Solid") paint(ctx, fill.value, 0, 0, w, h);
          if (border) {
            ctx.beginPath();
            ctx.roundRect(
              border / 2,
              border / 2,
              w - border,
              h - border,
              r ? r + border / 2 : 0,
            );
            ctx.strokeStyle = color.value;
            ctx.lineWidth = border;
            ctx.lineJoin = "miter";
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.roundRect(border, border, w - 2 * border, h - 2 * border, r);
          ctx.clip();
          ctx.translate(w / 2, h / 2);
          ctx.scale(
            ["Horizontal", "Both"].includes(flip.value) ? -1 : 1,
            ["Vertical", "Both"].includes(flip.value) ? -1 : 1,
          );
          ctx.drawImage(pic.bitmap, -pic.width / 2, -pic.height / 2);
        },
      };
    },
  );

  editor(
    "Clean image copy",
    "image-down",
    "Save pixels without the original metadata.",
    "remove strip gps exif iptc credits xmp metadata image privacy",
    () => {
      note(
        "This removes embedded credits, copyright tags, GPS and camera details. Preserve any required attribution separately. Visible text and identifying details remain.",
      );
      return {
        filename: "clean-copy",
        draw(ctx, [p]) {
          ctx.drawImage(p.bitmap, 0, 0);
        },
      };
    },
  );

  editor(
    "Photo captions",
    "stamp",
    "Add an outlined meme or a caption strip.",
    "text image photo name date meme editor",
    () => {
      const top = field("Top text", "text", ""),
        bottom = field("Bottom text", "text", "");
      top.maxLength = bottom.maxLength = 180;
      const row = line(),
        style = field(
          "Style",
          ["Caption strips", "Outlined text"],
          undefined,
          row,
        ),
        size = count(row, "Type size (%)", 7, 1, 25);
      const pair = line(),
        fg = field("Text color", "color", "#ffffff", pair),
        bg = field("Strip or outline", "color", "#181721", pair);
      note(
        "Each line fits across the picture. Shorter lines keep letters wider.",
      );
      let font, pad;
      return {
        size([{ width, height }]) {
          font = (Math.min(width, height) * read(size)) / 100;
          pad = style.value === "Caption strips" ? Math.ceil(font * 1.6) : 0;
          return [
            width,
            height + pad * (Number(!!top.value) + Number(!!bottom.value)),
          ];
        },
        draw(ctx, [pic], w, h) {
          ctx.drawImage(pic.bitmap, 0, top.value ? pad : 0);
          ctx.font = "900 " + font + "px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineJoin = "round";
          for (const el of [top, bottom]) {
            if (!el.value) continue;
            const offset = pad ? pad / 2 : font;
            const y = el === top ? offset : h - offset;
            if (pad) paint(ctx, bg.value, 0, y - pad / 2, w, pad);
            else {
              ctx.strokeStyle = bg.value;
              ctx.lineWidth = font * 0.12;
              ctx.strokeText(el.value, w / 2, y, w * 0.93);
            }
            ctx.fillStyle = fg.value;
            ctx.fillText(el.value, w / 2, y, w * 0.93);
          }
        },
      };
    },
  );

  editor(
    "Redact photo",
    "scan",
    "Cover details with permanent, opaque rectangles.",
    "image redact mask aadhaar hide text privacy",
    (canvas, refresh) => {
      note(
        "Drag over the preview to add a solid mask or enter pixel coordinates from the top left. Inspect the whole picture before sharing.",
      );
      const row = line(),
        fields = ["Left", "Top", "Width", "Height"].map((n, i) =>
          count(row, n, i < 2 ? 0 : 50, i < 2 ? 0 : 1, 8192),
        );
      let masks = [],
        start,
        draft,
        w = 0,
        h = 0;
      const actions = line();
      function add(rect) {
        if (!w) throw Error("Choose a picture first.");
        if (masks.length >= 200) throw Error("Use up to 200 masks.");
        const [x, y, a, b] = rect;
        if (x + a > w || y + b > h)
          throw Error("Keep the entire mask inside the picture.");
        masks.push(rect);
        undo.disabled = false;
        refresh();
      }
      const insert = button(
        "Add mask",
        () => add(fields.map(read)),
        actions,
        "secondary",
      );
      const undo = node("button", "Undo last mask", "secondary", actions);
      insert.disabled = undo.disabled = true;
      undo.onclick = () => {
        masks.pop();
        undo.disabled = !masks.length;
        refresh();
      };
      canvas.style.cursor = "crosshair";
      canvas.style.touchAction = "none";
      function point(e) {
        const box = canvas.getBoundingClientRect();
        return [
          Math.max(0, Math.min(w, (w * (e.clientX - box.left)) / box.width)),
          Math.max(0, Math.min(h, (h * (e.clientY - box.top)) / box.height)),
        ];
      }
      function rect(e) {
        const [x, y] = point(e),
          [a, b] = start;
        const left = Math.floor(Math.min(x, a)),
          top = Math.floor(Math.min(y, b));
        return [
          left,
          top,
          Math.ceil(Math.max(x, a)) - left,
          Math.ceil(Math.max(y, b)) - top,
        ];
      }
      canvas.onpointerdown = (e) => {
        if (!e.isPrimary || e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        start = point(e);
      };
      canvas.onpointermove = (e) => {
        if (start && e.isPrimary) {
          draft = rect(e);
          refresh();
        }
      };
      canvas.onpointercancel = () => {
        start = draft = null;
        refresh();
      };
      canvas.onpointerup = (e) => {
        if (!start || !e.isPrimary) return;
        const m = rect(e);
        start = draft = null;
        refresh();
        try {
          if (m[2] && m[3]) add(m);
        } catch (err) {
          status(err.message, true);
        }
      };
      return {
        start([pic]) {
          w = pic.width;
          h = pic.height;
          insert.disabled = false;
        },
        clear() {
          insert.disabled = undo.disabled = true;
          masks = [];
          w = h = 0;
          start = draft = null;
        },
        detail: () => w + " × " + h + " px · Masks applied " + masks.length,
        draw(ctx, [pic]) {
          if (ctx.canvas !== canvas && !masks.length)
            throw Error("Add a mask before exporting.");
          ctx.drawImage(pic.bitmap, 0, 0);
          for (const m of masks) paint(ctx, "black", ...m);
          if (draft && ctx.canvas === canvas) paint(ctx, "black", ...draft);
        },
      };
    },
  );

  editor(
    "Compare images",
    "layers",
    "Slide a divider across two pictures.",
    "photo image difference before after",
    () => {
      const row = line(),
        mode = field("View", ["Wipe", "Difference"], undefined, row),
        split = field("Divider (%)", "range", 50, row);
      mode.oninput = () => hide(split, mode.value === "Difference");
      note(
        "Choose exactly two pictures. The second stretches to the first. Black in Difference indicates a match on a white background.",
      );
      return {
        inspect: true,
        draw(ctx, images, w, h) {
          if (images.length !== 2) throw Error("Select two pictures together.");
          const [a, b] = images;
          paint(ctx, "white", 0, 0, w, h);
          ctx.drawImage(a.bitmap, 0, 0);
          if (mode.value === "Wipe") {
            const x = w * (+split.value / 100);
            paint(ctx, "#ff8040", x - 1, 0, 2, h);
            ctx.beginPath();
            ctx.rect(x, 0, w - x, h);
            ctx.clip();
            paint(ctx, "white", 0, 0, w, h);
            ctx.drawImage(b.bitmap, 0, 0, w, h);
          } else {
            const other = document.createElement("canvas");
            const c = surface(other, ctx.canvas.width, ctx.canvas.height);
            paint(c, "white", 0, 0, other.width, other.height);
            c.drawImage(b.bitmap, 0, 0, other.width, other.height);
            ctx.globalCompositeOperation = "difference";
            ctx.drawImage(other, 0, 0, w, h);
            other.width = 0;
          }
        },
        detail: ([a, b]) =>
          [a, b]
            .map((p) => p.file.name + " · " + p.width + " × " + p.height)
            .join(" / "),
      };
    },
    true,
  );

  editor(
    "Split image",
    "scaling",
    "Cut a grid into PNG tiles in one ZIP.",
    "photo split slice image tiles",
    () => {
      const row = line(),
        columns = count(row, "Columns", 3, 1, 10),
        rows = count(row, "Rows", 2, 1, 10);
      function grid(w, h) {
        const c = read(columns),
          r = read(rows);
        if (c > w || r > h) throw Error("Each tile needs at least one pixel.");
        return [c, r];
      }
      return {
        label: "Download tiles ZIP",
        draw(ctx, [pic], w, h) {
          const [c, r] = grid(w, h);
          ctx.drawImage(pic.bitmap, 0, 0);
          ctx.lineWidth = 1 / ctx.getTransform().a;
          ctx.strokeStyle = "#ff6220";
          for (let i = 0; i < c * r; i++)
            ctx.strokeRect(...tileBounds(w, h, c, r, i));
        },
        async export([{ bitmap, width, height }], valid) {
          const [c, r] = grid(width, height),
            tiles = Object.create(null),
            tile = document.createElement("canvas");
          try {
            for (let i = 0; i < c * r; i++) {
              const [x, y, w, h] = tileBounds(width, height, c, r, i);
              surface(tile, w, h).drawImage(bitmap, x, y, w, h, 0, 0, w, h);
              tiles["tile-" + String(i + 1).padStart(3, "0") + ".png"] =
                new Uint8Array(await (await encode(tile)).arrayBuffer());
              if (!valid()) return;
              status("Saving tile " + (i + 1) + " of " + c * r);
            }
            download(
              "tiles.zip",
              new Blob([zipSync(tiles, { level: 0 })], {
                type: "application/zip",
              }),
            );
            status(c * r + " tiles in reading order.");
          } finally {
            tile.width = 0;
          }
        },
      };
    },
  );

  editor(
    "Image details",
    "swatch-book",
    "Browse local photos, zoom in and extract color palettes.",
    "image palette viewer gallery photos dimensions resolution info hex colors metadata exif",
    (canvas, refresh) => gallery(kit, canvas, refresh),
    true,
  );

  editor(
    "Image to ASCII",
    "code",
    "Turn a photo into text art.",
    "ascii picture text art",
    () => {
      const row = line(),
        amount = count(row, "Characters across", 80, 8, 240),
        invert = field("For", ["Light paper", "Dark paper"], undefined, row);
      let box;
      return {
        inspect: true,
        after() {
          box = output("picture.txt");
          box.rows = 14;
          box.wrap = "off";
          box.style.lineHeight = 1.05;
        },
        clear() {
          box.value = "";
        },
        draw(ctx, [pic], w, h) {
          ctx.drawImage(pic.bitmap, 0, 0);
          const n = read(amount);
          const sample = document.createElement("canvas");
          const rows = Math.round((n * h) / w / 2) || 1;
          if (rows > 500)
            throw Error(
              "Use fewer characters or a shorter picture for up to 500 lines.",
            );
          const c = surface(sample, n, rows);
          c.drawImage(pic.bitmap, 0, 0, n, rows);
          box.value = ascii(
            c.getImageData(0, 0, n, rows),
            invert.selectedIndex === 1,
          );
        },
        detail: ([{ file, width, height }]) =>
          file.name +
          " · " +
          width +
          " × " +
          height +
          " px · " +
          file.size.toLocaleString() +
          " bytes · " +
          (file.type || "Unknown type"),
      };
    },
  );
}

export { registerSocialCrop } from "./crop.js";
