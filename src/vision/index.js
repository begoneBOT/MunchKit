import {
  checkDimensions,
  prepareLuma,
  enhancedImage,
  compareDetail,
} from "./upscale.js";
import { verifyVision } from "./engine.js";
import * as pin from "./pin.js";
import { packLink } from "../packs.js";
import { boxes, prepare, opacity, MASK } from "./inference.js";
import { checkSize } from "../pictures/index.js";

function encode(canvas) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob?.size
          ? resolve(blob)
          : reject(Error("This browser could not save the image.")),
      "image/png",
    ),
  );
}
function cutout(ctx, scores, { center, softness, invert, mode, color }) {
  const { width, height } = ctx.canvas;
  const alpha = opacity(
    scores,
    center,
    softness * 2 * Math.min(center, 1 - center),
  );
  const mask = document.createElement("canvas");
  mask.width = mask.height = MASK;
  const mat = mask.getContext("2d"),
    image = mat.createImageData(MASK, MASK);
  for (let i = 0; i < alpha.length; i++) {
    const a = invert ? 255 - alpha[i] : alpha[i];
    const k = i * 4;
    image.data[k] = image.data[k + 1] = image.data[k + 2] = a;
    image.data[k + 3] = mode === "Mask" ? 255 : a;
  }
  mat.putImageData(image, 0, 0);
  ctx.globalCompositeOperation =
    mode === "Mask" ? "source-over" : "destination-in";
  ctx.drawImage(mask, 0, 0, width, height);
  mask.width = 0;
  if (mode === "Solid fill") {
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalCompositeOperation = "source-over";
}

const describe = (d) => d.label + " " + Math.round(d.confidence * 100) + "%";
function annotate(ctx, image, items, labels) {
  const { width, height } = ctx.canvas;
  const xScale = width / image.width,
    yScale = height / image.height;
  const size = Math.max(
    10,
    Math.min(90, Math.round(Math.min(width, height) / 32)),
  );
  const line = Math.max(2, Math.round(size / 6));
  ctx.lineWidth = line;
  ctx.font = "bold " + size + "px sans-serif";
  ctx.textBaseline = "middle";
  const tags = [];
  const colors = ["#ffbb6a", "#68f7db", "#f6aeca", "#abceff"];
  for (const [i, item] of items.entries()) {
    const x = item.x * xScale,
      y = item.y * yScale,
      w = item.width * xScale,
      h = item.height * yScale;
    ctx.strokeStyle = colors[i % colors.length];
    ctx.strokeRect(x, y, w, h);
    if (labels) {
      const text = describe(item);
      const tagWidth = Math.min(
        width,
        Math.ceil(ctx.measureText(text).width + size),
      );
      const tagHeight = size * 1.5;
      const left = Math.max(0, Math.min(width - tagWidth, x - line / 2));
      const top = Math.max(
        0,
        Math.min(height - tagHeight, y >= tagHeight ? y - tagHeight : y),
      );
      tags.push({
        text,
        left,
        top,
        tagWidth,
        tagHeight,
        color: ctx.strokeStyle,
      });
    }
  }
  for (const tag of tags) {
    ctx.fillStyle = tag.color;
    ctx.fillRect(tag.left, tag.top, tag.tagWidth, tag.tagHeight);
    ctx.fillStyle = "#191922";
    ctx.fillText(
      tag.text,
      tag.left + size / 2,
      tag.top + tag.tagHeight * 0.53,
      Math.max(1, tag.tagWidth - size),
    );
  }
}

export function registerVision(kit) {
  const {
    tool,
    node,
    files,
    field,
    button,
    line,
    selected,
    active,
    decodePhoto,
    download,
    status,
    onClose,
  } = kit;
  let verified;
  for (const kind of ["cutout", "detect", "upscale"]) {
    const detect = kind === "detect",
      upscale = kind === "upscale";
    const title = upscale
      ? "Upscale image"
      : detect
        ? "Object detector"
        : "Background remover";
    tool(
      title,
      "Images",
      upscale ? "scaling" : detect ? "scan" : "image",
      upscale
        ? "Enlarge a small photo 3× and compare detail."
        : detect
          ? "Find everyday objects and export their locations."
          : "Cut out a subject or save a grayscale mask.",
      () => {
        const here = active(),
          picker = files(
            "image/png,image/jpeg,image/webp,.jpg,.jpeg,.png,.webp",
          );
        const note = (text, parent) => node("small", text, "file-hint", parent);
        const setup = node("div");
        setup.style.display = "grid";
        setup.style.gap = "8px";
        const local = location.protocol === "file:";
        packLink(setup, pin, "vision");
        const pack = field(
          "Select the downloaded vision pack",
          "file",
          undefined,
          setup,
        );
        pack.accept = ".pack";
        note(
          (local
            ? "The link opens online. Once saved, select the pack here even when offline. "
            : "Download once and select the saved pack here. ") +
            "All three vision tools use the verified pack until reload. Your pictures stay on this device.",
          setup,
        );
        const available = line();
        node("span", "Vision pack verified.", "", available);
        const clearPack = button(
          "Forget pack",
          () => {
            verified = null;
            pack.value = "";
            showPack();
          },
          available,
          "secondary",
        );
        function showPack() {
          setup.hidden = !!verified;
          available.hidden = !verified;
        }
        showPack();

        let fileId = 0,
          packId = 0,
          version = 0,
          pending,
          img,
          data,
          analysis;
        const actions = line();
        button(
          upscale
            ? "Enlarge 3×"
            : detect
              ? "Find objects"
              : "Remove background",
          analyze,
          actions,
        );
        const cancel = button(
          "Stop",
          () => {
            analysis?.stop();
            analysis = null;
            cancel.hidden = true;
            status("Stopped.");
          },
          actions,
          "secondary",
        );
        cancel.hidden = true;

        const controls = node("div");
        controls.hidden = true;
        controls.style.display = "grid";
        controls.style.gap = "12px";
        const row = () => node("div", "", "line", controls);
        function slider(label, min, max, value, parent) {
          const el = field(label, "range", undefined, parent);
          el.min = min;
          el.max = max;
          el.value = value;
          el.oninput = () => {
            el.parentElement.firstChild.textContent =
              label + " · " + el.value + "%";
          };
          el.oninput();
          return el;
        }
        const style = row();
        const mode = field(
          "Show",
          upscale
            ? ["Full result", "Enhanced center", "Standard center"]
            : detect
              ? ["Labels and boxes", "Boxes only"]
              : ["Transparent", "Solid fill", "Mask"],
          undefined,
          style,
        );
        let color, keep, softness;
        if (kind === "cutout") {
          keep = field("Keep", ["Subject", "Background"], undefined, style);
          color = field("Fill", "color", "#f7f5ef", style);
          color.parentElement.hidden = true;
          mode.oninput = () =>
            (color.parentElement.hidden = mode.value !== "Solid fill");
        }
        const tune = row();
        tune.hidden = upscale;
        const cutoff = upscale
          ? null
          : detect
            ? slider("Minimum score", 10, 95, 35, tune)
            : slider("Cutoff", 10, 90, 50, tune);
        if (kind === "cutout")
          softness = slider("Edge softness", 0, 100, 60, tune);
        const caption = node("p");
        const canvas = node("canvas", "", "pictures-canvas");
        canvas.hidden = true;
        canvas.setAttribute("aria-label", title + " preview");
        const outputs = line();
        outputs.hidden = true;
        button(
          upscale ? "Download 3× PNG" : "Download PNG",
          async () => {
            const token = version;
            const full = document.createElement("canvas");
            try {
              if (!upscale) draw(full);
              const blob = await encode(upscale ? data : full);
              if (here() && token === version)
                download(
                  upscale
                    ? "upscaled-3x.png"
                    : detect
                      ? "objects.png"
                      : "cutout.png",
                  blob,
                );
            } finally {
              full.width = 0;
            }
          },
          outputs,
        );
        if (detect) {
          button(
            "Download JSON",
            () => {
              if (!img || !data) throw Error("Analyze an image first.");
              const value = {
                width: img.width,
                height: img.height,
                minimumScore: +cutoff.value / 100,
                objects: matches(),
              };
              download(
                "objects.json",
                new Blob([JSON.stringify(value, null, 2)], {
                  type: "application/json",
                }),
              );
            },
            outputs,
            "secondary",
          );
        }
        note(
          upscale
            ? "ESPCN estimates brightness detail. The browser resizes color and transparency. Compare the center views for artifacts. The PNG always contains the full enhanced image."
            : detect
              ? "YOLOX-Nano estimates up to 100 boxes across 80 object categories. Expect missed or incorrect labels. JSON uses original pixels measured from the top left."
              : "U²-Netp estimates the main subject at 320 × 320. Inspect fine edges and hair. White on the mask marks what you keep.",
        );
        note(
          (upscale
            ? "Choose a still image up to 1 megapixel and 1,600 px per side."
            : "Choose a still image up to 20 megapixels.") +
            " Exported PNGs omit original metadata, including credits.",
        );
        function matches() {
          return data.filter((item) => item.confidence >= +cutoff.value / 100);
        }
        function draw(target) {
          if (!img) throw Error("Choose a photo first.");
          if (upscale && data) {
            compareDetail(canvas, mode.selectedIndex, img, data);
            caption.textContent =
              img.width +
              " × " +
              img.height +
              " → " +
              data.width +
              " × " +
              data.height +
              " px";
            controls.hidden = outputs.hidden = canvas.hidden = false;
            return;
          }
          const preview = target === canvas;
          const scale = preview
            ? Math.min(1, 960 / Math.max(img.width, img.height))
            : 1;
          target.width = Math.max(1, Math.round(scale * img.width));
          target.height = Math.max(1, Math.round(scale * img.height));
          const ctx = target.getContext("2d");
          if (!ctx) throw Error("Choose a smaller photo.");
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, 0, 0, target.width, target.height);
          let text = img.width + " × " + img.height + " px";
          if (data) {
            if (detect) {
              const items = matches();
              annotate(ctx, img, items, mode.selectedIndex === 0);
              text += items.length
                ? " · " +
                  items.length +
                  " found · " +
                  items.slice(0, 8).map(describe).join(", ")
                : " · Nothing above this threshold.";
            } else {
              cutout(ctx, data, {
                mode: mode.value,
                color: color.value,
                center: +cutoff.value / 100,
                softness: +softness.value / 100,
                invert: !!keep.selectedIndex,
              });
            }
          }
          if (preview) {
            canvas.hidden = false;
            caption.textContent = text;
            controls.hidden = outputs.hidden = !data;
          }
        }
        controls.oninput = () => {
          version++;
          clearTimeout(pending);
          pending = setTimeout(() => {
            if (!here() || !img || !data) return;
            try {
              draw(canvas);
            } catch (e) {
              status(e.message, true);
            }
          }, 35);
        };
        function clear() {
          fileId++;
          version++;
          clearTimeout(pending);
          analysis?.stop();
          if (upscale && data) data.width = 0;
          analysis = data = null;
          img?.close?.();
          img = null;
          canvas.width = 0;
          canvas.hidden =
            controls.hidden =
            outputs.hidden =
            cancel.hidden =
              true;
          caption.textContent = "";
        }
        onClose(() => {
          packId++;
          clear();
        });
        picker.onchange = async () => {
          clear();
          status();
          if (!picker.files.length) return;
          const token = fileId;
          try {
            const [file] = selected(picker);
            const bitmap = await decodePhoto(file);
            if (!here() || fileId !== token) {
              bitmap.close?.();
              return;
            }
            img = bitmap;
            if (upscale) checkDimensions(img.width, img.height);
            else checkSize(img.width, img.height);
            draw(canvas);
          } catch (e) {
            if (here() && fileId === token) {
              clear();
              status(
                e.name === "Error"
                  ? e.message
                  : "Choose a readable JPEG, PNG or WebP.",
                true,
              );
            }
          }
        };
        pack.onchange = async () => {
          const file = pack.files[0],
            token = ++packId;
          if (!file) return;
          status("Checking the vision pack…");
          try {
            const factory = await verifyVision(file);
            if (here() && token === packId) {
              verified = factory;
              showPack();
              status("Ready for local analysis.");
            }
          } catch (e) {
            if (here() && packId === token) {
              pack.value = "";
              status(e.message, true);
            }
          }
        };
        async function analyze() {
          if (!img) throw Error("Choose a photo first.");
          if (!verified) throw Error("Select the verified vision pack first.");
          if (data) {
            draw(canvas);
            status("Use the controls to adjust this result.");
            return;
          }
          status("Running the model on this device…");
          const current = (analysis = verified(
            kind,
            upscale ? prepareLuma(img) : prepare(img, detect),
            (done, total) => {
              if (analysis === current && here())
                status("Enhancing tile " + done + " of " + total + "…");
            },
          ));
          cancel.hidden = false;
          clearPack.disabled = true;
          try {
            const values = await current.output;
            if (here() && analysis === current) {
              data = upscale
                ? enhancedImage(img, values)
                : detect
                  ? boxes(values, img.width, img.height)
                  : values;
              draw(canvas);
              status();
            }
          } catch (e) {
            if (here() && analysis === current) throw e;
          } finally {
            if (analysis === current) {
              cancel.hidden = true;
              analysis = null;
            }
            clearPack.disabled = false;
          }
        }
      },
      upscale
        ? "AI image upscaler upscale enlarge enhance super resolution 3x photo ESPCN"
        : detect
          ? "object detector identify image detection labels bounding boxes yolo local machine learning"
          : "AI background remover remove background transparent image mask cutout segment subject foreground local machine learning",
    );
  }
}
