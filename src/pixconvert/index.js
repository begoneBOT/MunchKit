import {
  paintTransform,
  planTransform,
  turns,
  mirrors,
  ratios,
  outputSize,
} from "./transform.js";
export { outputSize };
import { PDFDocument } from "pdf-lib";
import { openContainer } from "./containers.js";
import { zipSync } from "fflate";
import { encodeLimited } from "../encode-limit.js";
import { ascii, kind } from "../tag/images.js";

export function fileType(bytes) {
  const text = ascii(bytes, 0, 12);
  if (text.startsWith("BM")) return "bmp";
  if (/^GIF8[79]a/.test(text)) return "gif";
  if (text.startsWith("\0\0\x01\0")) return "ico";
  const format = kind(bytes);
  if (["JPEG", "PNG", "WebP", "TIFF"].includes(format))
    return format.toLowerCase();
  if (format === "HEIF / AVIF")
    return /^avi[fs]$/.test(text.slice(8)) ? "avif" : "heic";
  return null;
}
export function archiveName(name, index, ext) {
  const base =
    name
      .replace(/\.[^.]*$/, "")
      .replace(/[^\p{L}\p{N}_-]+/gu, "-")
      .slice(0, 96) || "image";
  return String(index + 1).padStart(3, "0") + "-" + base + "." + ext;
}
const svgError =
  "Choose a simple static SVG with plain shapes, paths and solid colors.";
const ns = "http://www.w3.org/2000/svg";
const shapes = new Set(
  "g rect circle ellipse line polygon polyline path title desc".split(" "),
);
const props = new Set(
  "xmlns viewBox width height x y x1 y1 x2 y2 rx ry r cx cy d points transform fill fill-rule fill-opacity stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-miterlimit stroke-dasharray stroke-dashoffset opacity id preserveAspectRatio".split(
    " ",
  ),
);
// Parse XML off-document, then serialize only supported shapes and attributes.
// Reject references and styles outright rather than trying to resolve them.
export function staticSVG(
  source,
  Parser = DOMParser,
  Serializer = XMLSerializer,
) {
  const xml = source.trim().replace(/^<\?xml\s+[^?]*\?>/, "");
  if (xml.length > 1024 ** 2 || /<!|<\?|&|\\|[\x00-\x08]/.test(xml))
    throw Error(svgError);
  const root = new Parser().parseFromString(
    xml,
    "application/xml",
  ).documentElement;
  if (!root || root.tagName !== "svg" || root.namespaceURI !== ns)
    throw Error(svgError);
  const nodes = [root, ...root.querySelectorAll("*")];
  if (nodes.length > 2500) throw Error(svgError);
  for (const node of nodes) {
    if (
      node !== root &&
      (!shapes.has(node.tagName) || node.namespaceURI !== ns)
    )
      throw Error(svgError);
    for (const { name, value } of node.attributes) {
      if (name === "xmlns" && node === root && value === ns) continue;
      if (
        !props.has(name) ||
        name === "xmlns" ||
        !/^[-a-zA-Z0-9,.%+#()\s]*$/.test(value) ||
        /url\s*\(/i.test(value)
      )
        throw Error(svgError);
      if (
        ["stroke", "fill"].includes(name) &&
        !/^(#[a-fA-F0-9]{3,8}|[a-z]+|rgba?\([0-9.,%\s]+\))$/i.test(value)
      )
        throw Error(svgError);
    }
    for (const child of node.childNodes)
      if (
        child.nodeType === 3 &&
        child.data.trim() &&
        !["title", "desc"].includes(node.tagName)
      )
        throw Error(svgError);
  }
  const view = root
    .getAttribute("viewBox")
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  function measure(prop, index) {
    const raw = root.getAttribute(prop);
    const n = raw ? Number(raw.replace(/px$/, "")) : view?.[index];
    if (!Number.isFinite(n) || n <= 0 || n > 8192)
      throw Error("Add numeric SVG dimensions or a viewBox up to 8,192 px.");
    root.setAttribute(prop, Math.ceil(n));
    return Math.ceil(n);
  }
  const w = measure("width", 2),
    h = measure("height", 3);
  outputSize(w, h, 0);
  return new Serializer().serializeToString(root);
}
async function loadSource(file, decodePhoto, signal) {
  const format = fileType(
    new Uint8Array(await file.slice(0, 32).arrayBuffer()),
  );
  if (format === "tiff" || format === "heic")
    return openContainer(file, format, signal);
  let blob;
  if (format) {
    const type = format === "ico" ? "x-icon" : format;
    blob = file.slice(0, file.size, "image/" + type);
    try {
      return await decodePhoto(blob);
    } catch {}
  } else {
    if (!/\.svg$/i.test(file.name) && file.type !== "image/svg+xml")
      throw Error("Unsupported image format.");
    if (file.size > 1024 ** 2) throw Error("Use a static SVG up to 1 MiB.");
    const svg = staticSVG(await file.text());
    blob = new Blob([svg], { type: "image/svg+xml" });
  }
  const img = document.createElement("img"),
    url = URL.createObjectURL(blob);
  try {
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw Error("This browser could not decode the image.");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function registerPixConvert(kit) {
  const {
    tool,
    files,
    selected,
    line,
    field,
    node,
    button,
    status,
    download,
    active,
    number,
    decodePhoto,
    onClose,
  } = kit;
  tool(
    "Batch image converter",
    "Images",
    "image-down",
    "Rotate, crop and convert pictures to a ZIP or one PDF.",
    () => {
      const here = active(),
        picker = files(
          "image/jpeg,image/png,image/webp,image/avif,image/bmp,image/gif,image/x-icon,image/heic,image/heif,image/tiff,image/svg+xml,.jpg,.jpeg,.png,.webp,.avif,.bmp,.gif,.ico,.heic,.heif,.tiff,.tif,.svg",
          true,
        );
      node(
        "small",
        "Up to 60 pictures. Use the primary HEIC photo or first RGB or grayscale TIFF page, up to 32 MP and 96 MiB each. GIF uses a still frame. AVIF and ICO need browser support. SVG accepts simple shapes and paths.",
        "file-hint",
      );
      const row = line(),
        format = field(
          "Convert to",
          ["JPEG", "PNG", "WebP", "PDF"],
          undefined,
          row,
        ),
        max = field("Max edge (px)", "number", undefined, row),
        quality = field("Quality (%)", "number", 88, row);
      const cap = field("Max KB per picture", "number");
      quality.min = max.min = cap.min = 1;
      quality.max = 100;
      max.max = 8192;
      cap.max = 120000;
      max.placeholder = "Keep size";
      cap.placeholder = "Optional";
      node(
        "small",
        "1 KB = 1,000 bytes. JPEG and PDF flatten transparency on white. PDFs use one JPEG per page in selection order. The KB limit applies to each picture, excluding PDF overhead. Only successful pictures are included. Original tags and credits are removed.",
        "file-hint",
      );
      const options = line();
      const turn = field("Rotate", turns, undefined, options);
      const mirror = field("Mirror", mirrors, undefined, options);
      const crop = field("Center crop", ratios, undefined, options);
      const configure = () => ({
        turn: turn.selectedIndex,
        mirror: mirror.selectedIndex,
        crop: crop.selectedIndex,
        edge: optional(max, 8192),
      });
      const previewLine = line();
      const previewButton = button(
        "Preview first image",
        async () => {
          const [file] = selected(picker);
          if (save.disabled)
            throw Error("Wait for conversion or cancel first.");
          invalidate();
          const job = revision;
          const settings = configure();
          controller = new AbortController();
          status("Preparing preview…");
          let image;
          try {
            image = await loadSource(file, decodePhoto, controller.signal);
            if (!here() || job !== revision) return;
            const plan = planTransform(image, settings);
            paintTransform(
              preview,
              image,
              plan,
              ["PDF", "JPEG"].includes(format.value),
              960,
            );
            preview.hidden = false;
            description.textContent =
              plan.w + " × " + plan.h + " px · Layout before compression";
            status();
          } catch (err) {
            if (here() && job === revision) throw err;
          } finally {
            image?.close?.();
          }
        },
        previewLine,
        "secondary",
      );
      const description = node("small", "", "file-hint", previewLine);
      const preview = node("canvas");
      preview.hidden = true;
      preview.setAttribute("role", "img");
      preview.setAttribute(
        "aria-label",
        "First picture after rotation, mirroring and cropping",
      );
      const summary = node("p"),
        log = node("div");
      let revision = 0,
        controller;
      const invalidate = () => {
        revision++;
        controller?.abort();
        save.textContent =
          format.value === "PDF"
            ? "Convert and save PDF"
            : "Convert and save ZIP";
        cancel.hidden = true;
        previewButton.disabled = false;
        log.replaceChildren();
        preview.hidden = true;
        preview.width = 0;
        description.textContent = "";
        summary.textContent = picker.files.length
          ? picker.files.length + " selected"
          : "";
        quality.disabled = format.value === "PNG";
        status();
      };
      for (const el of [format, max, quality, cap, turn, mirror, crop])
        el.oninput = invalidate;
      picker.onchange = invalidate;
      onClose(() => {
        revision++;
        controller?.abort();
      });
      const optional = (el, limit) =>
        el.value || el.validity.badInput ? number(el, 1, limit, true) : 0;
      const save = button("Convert and save ZIP", async () => {
        const list = selected(picker);
        if (list.length > 60) throw Error("Choose up to 60 images.");
        invalidate();
        const id = revision,
          valid = () => here() && id === revision;
        const pdf = format.value === "PDF";
        const mime = pdf ? "image/jpeg" : "image/" + format.value.toLowerCase(),
          ext = mime === "image/jpeg" ? "jpg" : format.value.toLowerCase();
        const settings = configure(),
          limit = optional(cap, 120000) * 1000,
          q = quality.disabled ? 100 : number(quality, 1, 100, true);
        controller = new AbortController();
        cancel.hidden = false;
        previewButton.disabled = true;
        try {
          const doc = pdf ? await PDFDocument.create() : null;
          const archive = Object.create(null);
          let total = 0,
            saved = 0;
          for (const [i, file] of list.entries()) {
            if (!valid()) return;
            status("Converting " + (i + 1) + " of " + list.length + "…");
            const canvas = document.createElement("canvas");
            let img;
            try {
              img = await loadSource(file, decodePhoto, controller.signal);
              if (!valid()) return;
              const plan = planTransform(img, settings);
              const { w, h } = plan;
              paintTransform(canvas, img, plan, ext === "jpg");
              const result = await encodeLimited(
                (value) =>
                  new Promise((resolve) => canvas.toBlob(resolve, mime, value)),
                mime,
                q,
                limit,
                valid,
              );
              if (!valid()) return;
              const blob = result?.blob;
              if (!blob?.size || blob.type !== mime)
                throw Error("This browser cannot export " + format.value + ".");
              if (limit && blob.size > limit)
                throw Error("Picture exceeds your size limit.");
              if (total + blob.size > 100 * 1024 ** 2)
                throw Error(
                  "The output would exceed 100 MiB. Use smaller batches.",
                );
              const name = archiveName(file.name, i, ext);
              const bytes = new Uint8Array(await blob.arrayBuffer());
              if (!valid()) return;
              if (doc) {
                const picture = await doc.embedJpg(bytes);
                const width = w * 0.75,
                  height = h * 0.75;
                doc
                  .addPage([width, height])
                  .drawImage(picture, { x: 0, y: 0, width, height });
              } else archive[name] = bytes;
              total += bytes.length;
              saved++;
              node(
                "p",
                (pdf ? "Page " + saved + " · " + file.name : name) +
                  " · " +
                  w +
                  " × " +
                  h +
                  " · " +
                  bytes.length.toLocaleString() +
                  " bytes",
                "",
                log,
              );
            } catch (e) {
              if (!valid()) return;
              node("p", file.name + " · Failed. " + e.message, "", log);
            } finally {
              canvas.width = 0;
              img?.close?.();
            }
          }
          if (!valid()) return;
          const text =
            saved +
            " of " +
            list.length +
            " converted · " +
            (list.length - saved) +
            " failed";
          summary.textContent = text;
          if (saved && doc) {
            status("Saving PDF…");
            const bytes = await doc.save();
            if (!valid()) return;
            if (bytes.length > 100 * 1024 ** 2)
              throw Error("PDF exceeds 100 MiB. Try smaller pictures.");
            download(
              "pictures.pdf",
              new Blob([bytes], { type: "application/pdf" }),
            );
          } else if (saved)
            download(
              "pictures.zip",
              new Blob([zipSync(archive, { level: 0 })], {
                type: "application/zip",
              }),
            );
          status(text, saved !== list.length);
        } finally {
          if (valid()) {
            cancel.hidden = true;
            previewButton.disabled = false;
          }
        }
      });
      const cancel = button(
        "Cancel",
        () => {
          invalidate();
          status("Canceled.");
        },
        undefined,
        "secondary",
      );
      cancel.hidden = true;
    },
    "batch crop rotate flip mirror transform images image converter to jpg jpeg webp png svg bmp heic heif tiff tif pdf ico avif gif size compress kb zip multiple convert",
  );
}
