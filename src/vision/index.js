import {
  checkDimensions,
  prepareLuma,
  prepareRGB,
  enhancedImage,
  compareDetail,
  detailExport,
} from "./upscale.js";
import { preserveGroup } from "./refine.js";
import { verifyVision } from "./engine.js";
import * as pin from "./pin.js";
import { packLink } from "../packs.js";
import { prepare, opacity, scanWindows } from "./inference.js";
import { maxLink, profile } from "./max-pack.js";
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
// Transparent graphics often have several disconnected foreground objects.
// Sample the untouched preview once before choosing the initial subject view.
function transparentSource(canvas) {
  const { width, height } = canvas;
  const bytes = canvas.getContext("2d").getImageData(0, 0, width, height).data;
  let transparent = 0;
  for (let i = 3; i < bytes.length; i += 4) if (bytes[i] < 16) transparent++;
  return transparent > width * height * 0.02;
}
function cutout(ctx, scores, { center, softness, invert, mode, color }) {
  const { width, height } = ctx.canvas;
  const alpha = opacity(
    scores,
    center,
    softness * 2 * Math.min(center, 1 - center),
  );
  const mask = document.createElement("canvas");
  const side = Math.sqrt(scores.length);
  mask.width = mask.height = side;
  const mat = mask.getContext("2d"),
    image = mat.createImageData(side, side);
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
        ? "Enlarge a photo 2×, 3× or 4× and compare detail."
        : detect
          ? "Find everyday objects and export their locations."
          : "Cut out a subject or save a grayscale mask.",
      () => {
        const here = active(),
          picker = files(
            "image/png,image/jpeg,image/webp,.jpg,.jpeg,.png,.webp",
          );
        const note = (text, parent) => node("small", text, "file-hint", parent);
        const setup = node("div", "", "vision-setup");
        const choices = node("div", "", "vision-choices", setup);
        const max = maxLink(choices);
        max.classList.add("vision-best");
        node(
          "small",
          "Finer edges, larger models and 2× or 4× color enlargement.",
          "",
          max,
        );
        packLink(choices, pin, "vision");
        const small = choices.lastElementChild;
        small.firstChild.textContent =
          "Download compact vision pack · " +
          (pin.PACK_SIZE / 1024 ** 2).toFixed(1) +
          " MiB";
        node(
          "small",
          "Fast previews, 3× enlargement and lower memory use.",
          "",
          small,
        );
        const pack = field(
          "Select the downloaded vision pack",
          "file",
          undefined,
          setup,
        );
        pack.accept = ".pack";
        note(
          "Choose either pack once per tab. It works offline in all three tools. Only the download links need internet access.",
          setup,
        );
        const available = line();
        const packTitle = node("strong", "", "", available);
        const options = line();
        const quality = field(
          "Quality",
          upscale
            ? ["Texture", "Natural", "Quick · 3×"]
            : ["Maximum detail", "Balanced", "Quick"],
          undefined,
          options,
        );
        if (upscale) quality.selectedIndex = 1;
        const scan = detect
          ? field(
              "Scan",
              ["Whole image", "Include small objects"],
              undefined,
              options,
            )
          : null;
        const scaleChoice = upscale
          ? field("Output scale", ["4×", "2×"], undefined, options)
          : null;
        let preferredScale = 0;
        if (scaleChoice)
          scaleChoice.onchange = () => {
            preferredScale = scaleChoice.selectedIndex;
          };
        const acceleration = field(
          "Processing",
          ["Automatic", "CPU only"],
          undefined,
          options,
        );
        const info = node("small", "", "file-hint");
        const progress = node("progress");
        progress.hidden = true;
        progress.setAttribute("aria-label", "Local vision progress");
        const stage = node("small", "", "file-hint");
        stage.setAttribute("role", "status");
        stage.hidden = true;
        const level = () => (verified?.max ? quality.selectedIndex : 2);
        const plan = () => {
          const spec = profile(kind, level());
          if (spec.max && scaleChoice?.selectedIndex === 1) spec.factor = 2;
          return spec;
        };
        const clearPack = button(
          "Forget pack",
          () => {
            verified = null;
            pack.value = "";
            quality.selectedIndex = upscale ? 1 : 0;
            if (scan) scan.selectedIndex = 0;
            if (scaleChoice) scaleChoice.selectedIndex = preferredScale = 0;
            acceleration.selectedIndex = 0;
            discardResult();
            showPack();
          },
          available,
          "secondary",
        );
        function showPack() {
          setup.hidden = !!verified;
          available.hidden = !verified;
          packTitle.textContent = verified?.max
            ? "Vision Max verified"
            : "Compact vision pack verified";
          options.hidden = !verified?.max;
          info.hidden = !verified;
          describeModel();
        }

        let fileId = 0,
          packId = 0,
          pending,
          img,
          data,
          analysis;
        const actions = line();
        const run = button(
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
            resetActivity();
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
            ? [
                "Full result",
                "Enhanced center",
                "Standard center",
                "Compare detail",
              ]
            : detect
              ? ["Labels and boxes", "Boxes only"]
              : ["Transparent", "Solid fill", "Mask"],
          undefined,
          style,
        );
        let color, keep, softness, framing, group;
        if (kind === "cutout") {
          framing = field(
            "Subject area",
            ["Main subject", "Keep more"],
            undefined,
            style,
          );
          framing.parentElement.hidden = true;
          keep = field("Keep", ["Subject", "Background"], undefined, style);
          color = field("Fill", "color", "#f7f5ef", style);
          color.parentElement.hidden = true;
          mode.oninput = () =>
            (color.parentElement.hidden = mode.value !== "Solid fill");
        }
        const tune = row();
        const strength = upscale
          ? slider("AI detail", 0, 100, 100, tune)
          : null;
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
        let compare, divider, left, top;
        if (upscale) {
          compare = row();
          compare.hidden = true;
          divider = slider("Divider", 0, 100, 50, compare);
          left = slider("Horizontal position", 0, 100, 50, compare);
          top = slider("Vertical position", 0, 100, 50, compare);
          const move = (event) => {
            if (!data || mode.selectedIndex !== 3) return;
            const box = canvas.getBoundingClientRect();
            divider.value = Math.round(
              (100 * (event.clientX - box.left)) / box.width,
            );
            divider.oninput();
            draw(canvas);
          };
          canvas.onpointerdown = (event) => {
            if (!data || mode.selectedIndex !== 3 || event.button !== 0) return;
            canvas.setPointerCapture(event.pointerId);
            move(event);
          };
          canvas.onpointermove = (event) => {
            if (canvas.hasPointerCapture(event.pointerId)) move(event);
          };
        }
        const outputs = line();
        outputs.hidden = true;
        const saveImage = button(
          upscale ? "Download 3× PNG" : "Download PNG",
          async () => {
            const scale = plan().factor;
            const full = document.createElement("canvas");
            try {
              if (!upscale) draw(full);
              const blob = await encode(
                upscale ? detailExport(full, img, data, +strength.value) : full,
              );
              if (here())
                download(
                  upscale
                    ? "upscaled-" + scale + "x.png"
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
            ? "AI detail changes the saved PNG. Try 25% for a softer photo or 100% for crisp graphics. Compare detail shows the difference. Check faces and small type before saving."
            : detect
              ? "Find up to 100 objects in 80 categories. Check the labels. JSON uses original pixels measured from the top left."
              : "Inspect fine edges and hair. White on the mask marks what you keep.",
        );
        note(
          (upscale
            ? "Use up to 1 MP and 1,600 px per side at 3× or 4×. Vision Max at 2× accepts up to 4 MP and 3,200 px per side."
            : "Choose a still image up to 20 megapixels.") +
            " Exported PNGs omit original metadata, including credits.",
        );
        function matches() {
          return data.filter((item) => item.confidence >= +cutoff.value / 100);
        }
        function draw(target) {
          if (!img) throw Error("Choose a photo first.");
          if (upscale && data) {
            const split = mode.selectedIndex === 3;
            tune.hidden = mode.selectedIndex === 2;
            compare.hidden = !split;
            canvas.style.cursor = split ? "ew-resize" : "";
            compareDetail(canvas, mode.selectedIndex, img, data, {
              x: +left.value,
              y: +top.value,
              split: +divider.value,
              amount: +strength.value,
            });
            left.parentElement.hidden = data.width <= canvas.width;
            top.parentElement.hidden = data.height <= canvas.height;
            caption.textContent =
              img.width +
              " × " +
              img.height +
              " → " +
              data.width +
              " × " +
              data.height +
              " px · Saves full image at " +
              strength.value +
              "% AI detail" +
              (split
                ? " · Standard on the left, enhanced on the right. Drag to compare."
                : "");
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
              cutout(ctx, group && framing.selectedIndex === 1 ? group : data, {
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
          clearTimeout(pending);
          const update = () => {
            if (!here() || !img || !data) return;
            try {
              draw(canvas);
            } catch (e) {
              status(e.message, true);
            }
          };
          if (upscale) update();
          else pending = setTimeout(update, 35);
        };
        function describeModel() {
          if (upscale) {
            const large =
              !!img &&
              (Math.max(img.width, img.height) > 1600 ||
                img.width * img.height > 1_000_000);
            quality.options[2].disabled = scaleChoice.options[0].disabled =
              large;
            if (large) {
              if (quality.selectedIndex === 2) quality.selectedIndex = 1;
              scaleChoice.selectedIndex = 1;
            } else scaleChoice.selectedIndex = preferredScale;
            for (const [i, n] of [4, 2].entries()) {
              scaleChoice.options[i].textContent =
                n +
                "×" +
                (large && n === 4
                  ? " · exceeds limit"
                  : img
                    ? " · " + img.width * n + " × " + img.height * n
                    : "");
            }
          }
          const { name, max, size, factor } = plan();
          info.textContent =
            name +
            " · " +
            (upscale
              ? factor + "× enlargement"
              : size + " × " + size + " input") +
            (max
              ? upscale && quality.selectedIndex === 0
                ? " · Texture can be slow. Use Natural for faster results."
                : " · Runs locally. Large images can take several minutes."
              : "");
          acceleration.parentElement.hidden = !max;
          if (scan) {
            const count =
              max && img ? scanWindows(img.width, img.height).length : 0;
            scan.parentElement.hidden = !count;
            if (count)
              info.textContent += scan.selectedIndex
                ? " Whole photo and " +
                  count +
                  " overlapping close-ups. Check for repeated labels."
                : " Try Include small objects for distant subjects.";
          }
          if (upscale) {
            scaleChoice.parentElement.hidden = !max;
            if (img && !max && quality.options[2].disabled)
              info.textContent =
                "This picture needs the 2× option in Vision Max. Choose Forget pack to switch.";
            run.textContent = "Enlarge " + factor + "×";
            saveImage.textContent = "Download " + factor + "× PNG";
          }
          if (softness) {
            softness.value = max ? 100 : 60;
            softness.oninput();
          }
        }
        function activity(message, done, total) {
          stage.hidden = progress.hidden = false;
          stage.textContent = message;
          if (total) {
            progress.max = total;
            progress.value = done;
          } else progress.removeAttribute("value");
        }
        function resetActivity() {
          progress.hidden = stage.hidden = cancel.hidden = true;
          clearPack.disabled = quality.disabled = acceleration.disabled = false;
          if (scaleChoice) scaleChoice.disabled = false;
          if (scan) scan.disabled = false;
        }
        function discardResult() {
          clearTimeout(pending);
          if (upscale && data) data.width = 0;
          data = group = null;
          if (upscale) {
            compare.hidden = true;
            canvas.style.cursor = "";
            strength.value = 100;
            strength.oninput();
            for (const el of [divider, left, top]) {
              el.value = 50;
              el.oninput();
            }
          }
          if (framing) framing.parentElement.hidden = true;
          mode.selectedIndex = 0;
          if (color) color.parentElement.hidden = true;
          controls.hidden = outputs.hidden = true;
          actions.hidden = false;
          status();
          if (img) draw(canvas);
        }
        options.onchange = () => {
          discardResult();
          describeModel();
        };
        showPack();
        function clear() {
          fileId++;
          clearTimeout(pending);
          if (analysis) resetActivity();
          analysis?.stop();
          analysis = null;
          img?.close?.();
          img = null;
          discardResult();
          if (upscale || detect) describeModel();
          canvas.width = 0;
          canvas.hidden = true;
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
            if (upscale) {
              checkDimensions(img.width, img.height, 2);
              describeModel();
            } else {
              checkSize(img.width, img.height);
              if (detect) describeModel();
            }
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
          const owned = () => here() && packId === token;
          if (!file) {
            resetActivity();
            run.disabled = false;
            return;
          }
          run.disabled = true;
          status();
          activity("Checking the vision pack…");
          try {
            const factory = await verifyVision(
              file,
              (n, total) => {
                if (owned())
                  activity(
                    "Checking Vision Max · " +
                      Math.round((n * 100) / total) +
                      "%",
                    n,
                    total,
                  );
              },
              owned,
            );
            if (owned()) {
              verified = factory;
              showPack();
              status("Ready for local analysis.");
            }
          } catch (e) {
            if (owned()) {
              pack.value = "";
              status(e.message, true);
            }
          } finally {
            if (owned()) {
              run.disabled = false;
              resetActivity();
            }
          }
        };
        async function analyze() {
          if (!img) throw Error("Choose a photo first.");
          if (!verified) throw Error("Select a downloaded vision pack first.");
          const spec = plan();
          const image = upscale
            ? spec.max
              ? prepareRGB(img, spec.factor)
              : prepareLuma(img)
            : prepare(img, detect, spec.size);
          let processor = "";
          let current = (analysis = verified(
            kind,
            image,
            (done, total, backend) => {
              if (!here() || current !== analysis) return;
              if (backend === "retry") {
                activity(
                  "Graphics acceleration was unavailable. Retrying on the CPU…",
                );
                return;
              }
              processor = backend;
              activity(
                spec.name +
                  " · " +
                  processor +
                  (total
                    ? detect
                      ? " · View " + (done + 1) + " of " + total
                      : " · Tile " + done + " of " + total
                    : " · Analyzing…"),
                done,
                total,
              );
            },
            {
              level: spec.level,
              cpu: acceleration.selectedIndex === 1,
              scan: scan?.selectedIndex === 1 ? img : null,
            },
          ));
          activity("Loading " + spec.name + "…");
          cancel.hidden = false;
          clearPack.disabled = quality.disabled = acceleration.disabled = true;
          if (scaleChoice) scaleChoice.disabled = true;
          if (scan) scan.disabled = true;
          try {
            const values = await current.output;
            if (!here() || current !== analysis) return;
            let comparison = "";
            if (kind === "cutout" && spec.level === 0) {
              activity("Checking for missing details…");
              try {
                current = analysis = verified(
                  kind,
                  prepare(img, false, profile(kind, 2).size),
                );
                const second = await current.output;
                if (!here() || current !== analysis) return;
                group = preserveGroup(values, second);
                framing.selectedIndex = transparentSource(canvas) ? 1 : 0;
                framing.parentElement.hidden = false;
                comparison =
                  " Compare Main subject and Keep more under Subject area.";
              } catch {
                if (!here() || current !== analysis) return;
                comparison = " Only the main subject pass was available.";
              }
            }
            if (here() && analysis === current) {
              data = upscale ? enhancedImage(img, values, spec.factor) : values;
              draw(canvas);
              actions.hidden = true;
              status(spec.name + " · " + processor + " · Done." + comparison);
            }
          } catch (e) {
            if (here() && analysis === current) throw e;
          } finally {
            if (analysis === current) {
              resetActivity();
              analysis = null;
            }
          }
        }
      },
      upscale
        ? "AI image upscaler upscale enlarge enhance super resolution 2x 3x 4x photo ESPCN vision max Real ESRGAN"
        : detect
          ? "object detector identify image detection labels bounding boxes yolo local machine learning vision max"
          : "AI background remover remove background transparent image mask cutout segment subject foreground local machine learning vision max BiRefNet",
    );
  }
}
