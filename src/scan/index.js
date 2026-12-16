import {
  fullFrame,
  scanSize,
  mapping,
  rectify,
  makePDF,
  fitPDF,
} from "./engine.js";

function surface(width, height, canvas = document.createElement("canvas")) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx)
    throw Error("This browser could not open the image. Try a smaller file.");
  return ctx;
}
function encode(canvas, mime = "image/png", q) {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => {
        if (b?.size && b.type === mime) resolve(b);
        else reject(Error("Image encoding failed. Try a smaller resolution."));
      },
      mime,
      q,
    ),
  );
}
function white(ctx) {
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
}
function sourcePage(img, w, h) {
  if (!w || !h || w * h > 40000000 || Math.max(w, h) > 16000)
    throw Error("Use a photo up to 40 megapixels and 16,000 pixels per side.");
  const scale = Math.min(1, 2400 / Math.max(w, h));
  const ctx = surface(
    Math.max(1, Math.round(w * scale)),
    Math.max(1, Math.round(h * scale)),
  );
  white(ctx);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return { source: ctx.canvas, points: fullFrame(), masks: [] };
}
function paintMask(ctx, [x, y, right, bottom]) {
  const { width, height } = ctx.canvas;
  const left = Math.floor(x * width),
    top = Math.floor(y * height);
  ctx.fillStyle = "#000";
  ctx.fillRect(
    left,
    top,
    Math.ceil(right * width) - left,
    Math.ceil(bottom * height) - top,
  );
}
function masked(page, limit) {
  const { source } = page;
  const scale = Math.min(1, limit / Math.max(source.width, source.height));
  const ctx = surface(
    Math.max(1, Math.round(source.width * scale)),
    Math.max(1, Math.round(source.height * scale)),
  );
  ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
  for (const m of page.masks) paintMask(ctx, m);
  return ctx;
}
function renderPage(page, settings, preview) {
  const { source, points } = page;
  mapping(points);
  const [W, H] = scanSize(points, source.width, source.height, settings.edge);
  const scale = preview ? Math.min(1, 820 / Math.max(W, H)) : 1;
  const w = Math.max(1, Math.round(W * scale)),
    h = Math.max(1, Math.round(H * scale));
  const ctx = surface(w, h, preview);
  const input = masked(page, preview ? 1280 : Infinity);
  try {
    const image = ctx.createImageData(w, h);
    rectify(
      input.getImageData(0, 0, input.canvas.width, input.canvas.height),
      image,
      points,
      settings.mode,
      settings.contrast,
      settings.threshold,
    );
    ctx.putImageData(image, 0, 0);
    return { canvas: ctx.canvas, W, H };
  } finally {
    input.canvas.width = 0;
  }
}
function footerCanvas(name, date, signature) {
  const ctx = surface(1600, 184);
  white(ctx);
  ctx.fillStyle = "#172034";
  ctx.textBaseline = "middle";
  ctx.font = "500 48px sans-serif";
  ctx.fillText(name, 0, 44, 1020);
  ctx.textAlign = "right";
  ctx.fillText(date, 1596, 44, 490);
  ctx.textAlign = "left";
  ctx.font = "italic 68px cursive";
  ctx.fillText(signature, 8, 122, 1580);
  return ctx.canvas;
}
export function registerScan(kit) {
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
    number,
    onClose,
    active,
    decodePhoto,
  } = kit;
  for (const id of [false, true]) {
    tool(
      id ? "ID card to PDF" : "Document scanner",
      "PDF",
      id ? "file-image" : "scan",
      id
        ? "Place front and back on one page with optional masks."
        : "Straighten photos and combine scans under a size limit.",
      () => {
        const here = active(),
          pages = [],
          max = id ? 2 : 20;
        let index = 0,
          revision = 0,
          timer,
          drag,
          reading = false,
          busy = false;
        const curr = () => pages[index];
        const picker = files(
          "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp",
          true,
        );
        const note = (text, parent) => node("small", text, "file-hint", parent);
        function action(text, fn, row) {
          return button(text, fn, row, "secondary");
        }
        function range(label, initial, min, max, parent) {
          const el = field(label, "range", undefined, parent);
          el.min = min;
          el.max = max;
          el.value = initial;
          const show = () => {
            el.parentElement.firstChild.textContent = label + " · " + el.value;
          };
          el.oninput = show;
          show();
          return el;
        }
        function section(title) {
          const d = node("details", "", "scan-panel");
          node("summary", title, "", d);
          return d;
        }
        const row = (parent) => node("div", "", "line", parent);
        note(
          (id
            ? "Add the front first, then the back. Both fit on a single page."
            : "Each photo adds one page. Add up to 20 pages in reading order.") +
            " Pictures are reduced to 2,400 px on the long edge. JPEG, PNG and WebP only.",
        );
        const cameraRow = line();
        const video = node("video", "", "scan-video");
        video.muted = true;
        video.playsInline = true;
        video.hidden = true;
        let stream,
          cameraId = 0;
        function stop() {
          cameraId++;
          stream?.getTracks().forEach((t) => t.stop());
          stream = null;
          video.srcObject = null;
          video.hidden = true;
          capture.hidden = cancel.hidden = true;
          start.hidden = false;
        }
        const start = action(
          "Start camera",
          async () => {
            if (!navigator.mediaDevices?.getUserMedia)
              throw Error(
                "Camera access is unavailable. Choose saved pictures instead.",
              );
            const token = ++cameraId;
            start.hidden = true;
            cancel.hidden = false;
            status("Waiting for camera access…");
            try {
              const live = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: {
                  facingMode: { ideal: "environment" },
                  width: { ideal: 1920 },
                  height: { ideal: 1440 },
                },
              });
              if (!here() || token !== cameraId) {
                live.getTracks().forEach((t) => t.stop());
                return;
              }
              stream = live;
              video.srcObject = live;
              video.hidden = false;
              live.getVideoTracks()[0]?.addEventListener("ended", () => {
                if (token === cameraId) stop();
              });
              await video.play();
              if (here() && token === cameraId) {
                capture.hidden = false;
                status("Camera on. Capture a photo or stop the camera.");
              }
            } catch {
              if (token === cameraId && here()) {
                stop();
                throw Error(
                  "Camera unavailable or access declined. Choose a saved image.",
                );
              }
            }
          },
          cameraRow,
        );
        const capture = action(
          "Capture photo",
          () => {
            ensureIdle();
            if (!stream || !video.videoWidth)
              throw Error("Wait for the camera preview.");
            if (pages.length >= max) throw Error("Remove a page first.");
            const page = sourcePage(video, video.videoWidth, video.videoHeight);
            stop();
            append([page]);
          },
          cameraRow,
        );
        const cancel = action("Stop camera", stop, cameraRow);
        capture.hidden = cancel.hidden = true;
        window.addEventListener("pagehide", stop);
        const nav = line(),
          choose = field(id ? "Side" : "Page", [], undefined, nav);
        const earlier = action(
          id ? "Swap" : "Move up",
          () => move(id ? 1 - index : index - 1),
          nav,
        );
        const later = action("Move down", () => move(index + 1), nav);
        later.hidden = id;
        action(
          "Remove",
          () => {
            ensureIdle();
            pages.splice(index, 1)[0].source.width = 0;
            index = Math.max(0, Math.min(index, pages.length - 1));
            reset();
          },
          nav,
        );
        const editor = node("div", "", "scan-editor");
        const settings = row(editor);
        const edit = field("Edit", ["Corners", "Mask"], undefined, settings);
        action(
          "Reset corners",
          () => {
            curr().points = fullFrame();
            sync();
            refresh();
          },
          settings,
        );
        const undoMask = action(
          "Undo mask",
          () => {
            curr().masks.pop();
            refresh();
          },
          settings,
        );
        const hint = note("", editor);
        const original = node("canvas", "", "scan-edit", editor);
        original.setAttribute(
          "aria-label",
          "Original image with adjustable corners and masks",
        );
        const manual = node("details", "", "scan-panel", editor);
        node("summary", "Enter positions in percentages", "", manual);
        const coords = row(manual);
        const corner = field(
          "Corner",
          ["Top left", "Top right", "Bottom right", "Bottom left"],
          undefined,
          coords,
        );
        const values = ["Left %", "Top %", "Right %", "Bottom %"].map(
          (name, i) => {
            const v = field(name, "number", i < 2 ? 0 : 50, coords);
            v.min = 0;
            v.max = 100;
            v.step = 0.1;
            return v;
          },
        );
        const apply = action(
          "Apply",
          () => {
            const nums = values
              .slice(0, edit.selectedIndex ? 4 : 2)
              .map((el) => number(el, 0, 100) / 100);
            if (edit.selectedIndex) addMask(nums);
            else {
              const points = curr().points.slice();
              points[corner.selectedIndex] = nums;
              mapping(points);
              curr().points = points;
            }
            refresh();
          },
          manual,
        );
        const filters = line(),
          mode = field(
            "All pages",
            ["Color", "Grayscale", "Black and white"],
            undefined,
            filters,
          );
        const contrast = range("Contrast %", 100, 50, 250, filters),
          threshold = range("Threshold", 150, 1, 254, filters);
        const updateMode = () => {
          threshold.parentElement.hidden = mode.selectedIndex !== 2;
        };
        mode.addEventListener("input", updateMode);
        updateMode();
        const info = node("p");
        const result = node("canvas", "", "scan-result");
        result.setAttribute("aria-label", "Straightened page preview");
        const extras = section("Optional PDF footer");
        note(
          "This visible text appears on every PDF page. A typed signature does not verify identity.",
          extras,
        );
        const texts = row(extras);
        const name = field("Name", "text", "", texts),
          date = field("Date", "date", "", texts),
          signature = field("Typed signature", "text", "", extras);
        name.maxLength = signature.maxLength = 80;
        const footer = node("canvas", "", "scan-footer", extras);
        footer.hidden = true;
        const options = line(),
          paper = field("PDF paper", ["A4", "Letter"], undefined, options);
        const edge = field(
          "Max edge (px)",
          ["2400", "1800", "1200", "900", "600"],
          "1800",
          options,
        );
        const cap = field("Max PDF KB", "number", undefined, options);
        cap.min = 1;
        cap.max = 120000;
        cap.placeholder = "Optional";
        note(
          "1 KB = 1,000 bytes. Smaller limits reduce JPEG quality. Review every page and cover sensitive details yourself. Source metadata and credits are omitted.",
        );
        const exports = line();
        button("Download PDF", savePDF, exports);
        action("Save current PNG", savePNG, exports);
        const cost = (page) => page.source.width * page.source.height;
        function ensureIdle() {
          if (busy || reading)
            throw Error("Wait for the current operation to finish.");
        }
        function append(items) {
          if (
            items.length + pages.length > max ||
            [...pages, ...items].reduce((total, p) => total + cost(p), 0) >
              32000000
          ) {
            items.forEach((x) => (x.source.width = 0));
            throw Error(
              "Use up to " +
                max +
                " pictures totaling 32 megapixels after resizing.",
            );
          }
          index = pages.length;
          pages.push(...items);
          reset();
        }
        function move(next) {
          ensureIdle();
          if (next < 0 || next >= pages.length) return;
          const [page] = pages.splice(index, 1);
          pages.splice(next, 0, page);
          index = next;
          reset();
        }
        picker.onchange = async () => {
          if (!picker.files.length) return;
          const pending = [];
          let owns = false;
          try {
            ensureIdle();
            owns = reading = true;
            const input = selected(picker);
            if (input.length + pages.length > max)
              throw Error("Use up to " + max + " pictures.");
            let total = pages.reduce((n, p) => n + cost(p), 0);
            for (const f of input) {
              status(
                "Reading photo " +
                  (pending.length + 1) +
                  " of " +
                  input.length +
                  "…",
              );
              const img = await decodePhoto(f);
              try {
                if (!here()) return;
                const p = sourcePage(img, img.width, img.height);
                pending.push(p);
                total += cost(p);
                if (total > 32000000)
                  throw Error(
                    "Add fewer images. Use up to 32 megapixels after resizing.",
                  );
              } finally {
                img.close?.();
              }
            }
            append(pending.splice(0));
          } catch (e) {
            if (here())
              status(
                e.name === "Error"
                  ? e.message
                  : "Choose readable JPEG, PNG or WebP pictures.",
                true,
              );
          } finally {
            if (owns) reading = false;
            picker.value = "";
            pending.forEach((p) => (p.source.width = 0));
          }
        };
        function reset() {
          drag = null;
          nav.hidden = editor.hidden = !pages.length;
          choose.replaceChildren();
          pages.forEach((p, i) =>
            choose.add(
              new Option(
                (id ? ["Front", "Back"][i] : "Page " + (i + 1)) +
                  " · " +
                  p.source.width +
                  " × " +
                  p.source.height,
                i,
              ),
            ),
          );
          choose.selectedIndex = index;
          earlier.hidden = id ? pages.length < 2 : index === 0;
          later.hidden = id || index === pages.length - 1;
          if (curr()) {
            sync();
            redraw();
          } else {
            info.textContent = "";
            original.width = result.width = 0;
            result.hidden = true;
          }
          refresh();
        }
        choose.onchange = () => {
          index = choose.selectedIndex;
          reset();
        };
        function sync() {
          const masking = !!edit.selectedIndex;
          corner.parentElement.hidden = masking;
          values.slice(2).forEach((v) => (v.parentElement.hidden = !masking));
          apply.textContent = masking ? "Apply mask" : "Apply corner";
          hint.textContent = masking
            ? "Drag across details to cover them with a permanent black box. Leave a margin around the text."
            : "Drag the four orange dots to the page corners. The corrected image appears below.";
          if (curr())
            (masking
              ? [0, 0, 0.5, 0.5]
              : curr().points[corner.selectedIndex]
            ).forEach((x, i) => (values[i].value = +(100 * x).toFixed(2)));
        }
        corner.onchange = sync;
        edit.onchange = () => {
          drag = null;
          sync();
          redraw();
        };
        function addMask([x, y, a, b]) {
          if (a <= x || b <= y)
            throw Error("Right and bottom must be beyond left and top.");
          if (curr().masks.length >= 100)
            throw Error("Use up to 100 masks per photo.");
          curr().masks.push([x, y, a, b]);
        }
        function redraw() {
          if (!curr()) return;
          const { source, points, masks } = curr();
          const scale = 1024 / Math.max(source.width, source.height);
          const w = Math.max(1, Math.round(source.width * scale)),
            h = Math.max(1, Math.round(source.height * scale));
          const ctx = surface(w, h, original);
          ctx.drawImage(source, 0, 0, w, h);
          for (const m of masks) paintMask(ctx, m);
          if (drag?.box) paintMask(ctx, drag.box);
          if (edit.selectedIndex) return;
          ctx.lineWidth = 5;
          ctx.strokeStyle = "#ff742a";
          ctx.fillStyle = "#19172566";
          ctx.beginPath();
          ctx.rect(0, 0, w, h);
          for (const [i, [x, y]] of points.entries())
            i ? ctx.lineTo(x * w, y * h) : ctx.moveTo(x * w, y * h);
          ctx.closePath();
          ctx.fill("evenodd");
          ctx.stroke();
          for (const [x, y] of points) {
            ctx.beginPath();
            ctx.arc(x * w, y * h, 18, 0, Math.PI * 2);
            ctx.fillStyle = "#ff742a";
            ctx.fill();
            ctx.strokeStyle = "white";
            ctx.lineWidth = 4;
            ctx.stroke();
          }
        }
        function pointer(e) {
          const box = original.getBoundingClientRect();
          const clamp = (x) => Math.min(1, Math.max(0, x));
          return [
            clamp((e.clientX - box.left) / box.width),
            clamp((e.clientY - box.top) / box.height),
          ];
        }
        original.onpointerdown = (e) => {
          if (busy || !e.isPrimary || e.button !== 0) return;
          const [x, y] = pointer(e);
          original.setPointerCapture(e.pointerId);
          if (edit.selectedIndex) drag = { x, y };
          else {
            const rect = original.getBoundingClientRect();
            const distances = curr().points.map(([a, b]) =>
              Math.hypot((x - a) * rect.width, (y - b) * rect.height),
            );
            if (Math.min(...distances) > 48) return;
            const i = distances.indexOf(Math.min(...distances));
            drag = { i, initial: curr().points[i] };
            corner.selectedIndex = i;
            sync();
          }
          revision++;
        };
        original.onpointermove = (e) => {
          if (!drag || !e.isPrimary) return;
          const [x, y] = pointer(e);
          if (drag.i !== undefined) {
            curr().points[drag.i] = [x, y];
            sync();
          } else
            drag.box = [
              Math.min(x, drag.x),
              Math.min(y, drag.y),
              Math.max(x, drag.x),
              Math.max(y, drag.y),
            ];
          redraw();
        };
        function release(e) {
          if (!drag || !e.isPrimary) return;
          try {
            if (drag.i !== undefined) {
              try {
                if (e.type !== "pointerup")
                  curr().points[drag.i] = drag.initial;
                mapping(curr().points);
              } catch (error) {
                curr().points[drag.i] = drag.initial;
                throw error;
              }
            } else if (drag.box && e.type === "pointerup") addMask(drag.box);
            drag = null;
            refresh();
          } catch (err) {
            drag = null;
            sync();
            redraw();
            status(err.message, true);
          }
        }
        original.onpointercancel = original.onpointerup = release;
        function readSettings() {
          return {
            edge: +edge.value,
            mode: mode.value,
            contrast: +contrast.value,
            threshold: +threshold.value,
          };
        }
        function refresh() {
          revision++;
          status();
          undoMask.hidden = !curr()?.masks.length;
          if (curr()) redraw();
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (!here() || !curr()) return;
            try {
              const { W, H } = renderPage(curr(), readSettings(), result);
              result.hidden = false;
              info.textContent =
                "Corrected preview · " +
                W +
                " × " +
                H +
                " px · " +
                curr().masks.length +
                " masks · " +
                pages.length +
                " photo" +
                (pages.length === 1 ? "" : "s");
            } catch (e) {
              result.hidden = true;
              status(e.message, true);
            }
          }, 50);
        }
        for (const el of [edge, mode, contrast, threshold])
          el.addEventListener("input", refresh);
        for (const el of [name, date, signature, cap, paper])
          el.oninput = () => {
            revision++;
            status();
            footer.hidden = !(name.value || date.value || signature.value);
            if (!footer.hidden) {
              const image = footerCanvas(
                name.value,
                date.value,
                signature.value,
              );
              surface(image.width, image.height, footer).drawImage(image, 0, 0);
              image.width = 0;
            }
          };
        // Changing a page, its masks or its settings invalidates the in-flight
        // render. Keep the chosen inputs stable, but never trap a live camera.
        let locked;
        function begin() {
          ensureIdle();
          if (!curr()) throw Error("Choose or capture a photo first.");
          if (drag) throw Error("Finish dragging before saving.");
          const token = revision;
          busy = true;
          locked = [
            ...work.querySelectorAll(
              "input:enabled,select:enabled,button:enabled",
            ),
          ].filter((el) => el !== cancel);
          locked.forEach((el) => (el.disabled = true));
          return () => here() && token === revision;
        }
        function finish() {
          locked.forEach((el) => (el.disabled = false));
          locked = null;
          busy = false;
        }
        async function savePNG() {
          const valid = begin();
          let canvas;
          try {
            canvas = renderPage(curr(), readSettings()).canvas;
            const blob = await encode(canvas);
            if (valid()) download("scan-" + (index + 1) + ".png", blob);
          } finally {
            if (canvas) canvas.width = 0;
            finish();
          }
        }
        async function savePDF() {
          const limit =
            cap.value || cap.validity.badInput
              ? number(cap, 1, 120000, true) * 1000
              : 0;
          const valid = begin();
          const scans = [];
          try {
            const stamp = footer.hidden
              ? null
              : await (await encode(footer)).arrayBuffer();
            const layout = { id, paper: paper.value, footer: stamp };
            let total = 0;
            for (const page of pages) {
              if (!valid()) return;
              status(
                "Preparing photo " +
                  (scans.length + 1) +
                  " of " +
                  pages.length +
                  "…",
              );
              const { canvas, W, H } = renderPage(page, readSettings());
              scans.push(canvas);
              total += W * H;
              if (total > 32000000)
                throw Error("Choose a smaller maximum edge for this batch.");
              await new Promise((resolve) => setTimeout(resolve, 0));
            }
            const render = async (q) => {
              const images = [];
              if (valid())
                status(
                  "Checking the full PDF at " +
                    Math.round(q * 100) +
                    "% JPEG quality…",
                );
              for (const canvas of scans) {
                if (!valid()) return null;
                const jpeg = await encode(canvas, "image/jpeg", q);
                images.push(await jpeg.arrayBuffer());
              }
              return makePDF(images, layout, valid);
            };
            const result = await fitPDF(render, limit, valid);
            if (!result || !valid()) return;
            download(id ? "card.pdf" : "scans.pdf", result.blob);
            status(
              (id ? 1 : scans.length) +
                " PDF page" +
                (!id && scans.length > 1 ? "s" : "") +
                " · " +
                result.blob.size.toLocaleString() +
                " bytes · JPEG " +
                result.quality +
                "%" +
                (limit ? " · within limit" : ""),
            );
          } catch (e) {
            if (valid()) {
              if (e.message.startsWith("Could not meet this limit"))
                throw Error(
                  "The complete PDF exceeds the limit. Reduce Max edge, remove pages or raise Max PDF KB.",
                );
              throw e;
            }
          } finally {
            scans.forEach((c) => (c.width = 0));
            finish();
          }
        }
        onClose(() => {
          revision++;
          clearTimeout(timer);
          stop();
          window.removeEventListener("pagehide", stop);
          pages.forEach((p) => (p.source.width = 0));
          pages.length = 0;
          original.width = result.width = footer.width = 0;
        });
        reset();
      },
      id
        ? "pan card aadhaar id photo front back mask redact signature name date jpg to pdf"
        : "camera scanner webcam photo to scanned pdf combine merge jpg to pdf under size 100kb 200kb images photos document crop perspective grayscale threshold",
    );
  }
}
