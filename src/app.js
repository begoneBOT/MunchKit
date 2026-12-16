import { saveTarget, needsWebPZip } from "./downloads.js";
import { mountPhone } from "./phone.js";
import { packLink } from "./packs.js";
import * as visionPack from "./vision/pin.js";
import { maxLink } from "./vision/max-pack.js";
import * as ocrPack from "./ocr/pin.js";
import * as voicePack from "./transcript/pin.js";
import * as narrationPack from "./narration/pin.js";
import * as legacyVideoPack from "./legacyvideo/pin.js";
import { registerLegacyVideo } from "./legacyvideo/index.js";
import { registerRemux } from "./remux/index.js";
import { registerPNGTool } from "./pngtool/index.js";
import { intent, normalize, prefill } from "./find.js";
import { registerVision } from "./vision/index.js";
import { registerTranscript } from "./transcript/index.js";
import { registerPDFAssets } from "./pdfassets/index.js";
import { registerPDFSecure } from "./pdfsecure/index.js";
import { registerOCR } from "./ocr/index.js";
import { registerVideoExtra } from "./videoextra/index.js";
import { registerSpeech } from "./speech/index.js";
import { registerPixConvert } from "./pixconvert/index.js";
import { registerConversion } from "./bench/conversion.js";
import { registerOffice } from "./office/index.js";
import { registerMotion } from "./bench/motion.js";
import { registerScan } from "./scan/index.js";
import { registerDocuments } from "./documents/index.js";
import { registerUtilities } from "./bench/math.js";
import { registerDesign } from "./bench/design.js";
import { registerTables } from "./bench/tables.js";
import { registerReader } from "./reader/index.js";
import { registerVideo } from "./video/index.js";
import { registerArt } from "./artwork/index.js";
import { registerFiles } from "./bench/files.js";
import { registerSound } from "./sound/index.js";
import { registerPictures, registerSocialCrop } from "./pictures/index.js";
import { registerPDF } from "./pdfplus/index.js";
import { registerCrypto } from "./bench/crypto.js";
import { registerWriting } from "./bench/text.js";
import { openPDF } from "./bench/engines.js";
import { syscalls } from "./syscall.js";
import { registerPDFEditor } from "./pdfedit/index.js";
import { canEncodeWebP, registerMedia } from "./media.js";
import { mountRouter } from "./route.js";
import { encodeLimited } from "./encode-limit.js";
import { adjustPhoto } from "./photo-adjustments.js";
import { mountTag } from "./tag/editor.js";
import { countText, report } from "./words.js";
import { mountCalculator } from "./calc/calculator.js";
import { passphrase } from "./phrase.js";
import {
  createIcons,
  ShieldCheck,
  Moon,
  Sun,
  Search,
  SlidersHorizontal,
  Star,
  Clock,
  LayoutGrid,
  X,
  Image,
  FilePlus,
  Braces,
  QrCode,
  Type,
  Palette,
  KeyRound,
  Scan,
  Copy,
  RotateCw,
  FileOutput,
  FileImage,
  FileSpreadsheet,
  CaseSensitive,
  ArrowDownAZ,
  Link,
  Code,
  Hash,
  FileArchive,
  FileSearch,
  Calendar,
  SwatchBook,
  Scaling,
  ImageDown,
  Binary,
  Download,
  Timer,
  Stamp,
  Ratio,
  Percent,
  Calculator,
  NotebookPen,
  Layers,
  FilePenLine,
  AudioLines,
  Film,
  Scissors,
  SquareDashed,
  Ruler,
  Table2,
  ListFilter,
  FileDiff,
  LockKeyhole,
  Fingerprint,
  Regex,
  CalendarDays,
  TimerReset,
  FileDown,
  MonitorPlay,
  Camera,
  Focus,
  FileText,
  Boxes,
  ClipboardList,
  Blend,
  SquareRoundCorner,
  Square,
  Music,
  NotebookText,
  LibraryBig,
  BetweenHorizontalStart,
  FolderOpen,
  GalleryHorizontal,
  ListChecks,
  FileChartColumn,
  Tags,
  Paperclip,
  ArrowLeftRight,
} from "lucide";
import { mountStudy } from "./study/study.js";
import QRCode from "qrcode";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  zipFiles,
  imageLayout,
  formatJSON,
  timestamp,
  pdfPageCount,
  pdfWork,
  csv,
  base64,
  password,
  color,
} from "./core.js";

// Keep a detached, pristine copy before mounting tools. Serialize the large
// embedded engines only when requested. Never serialize the user's live DOM.
const offlineShell = document.documentElement.cloneNode(true);
const icons = {
  ShieldCheck,
  Moon,
  Sun,
  Search,
  SlidersHorizontal,
  Star,
  Clock,
  LayoutGrid,
  X,
  Image,
  FilePlus,
  Braces,
  QrCode,
  Type,
  Palette,
  KeyRound,
  Scan,
  Copy,
  RotateCw,
  FileOutput,
  FileImage,
  FileSpreadsheet,
  CaseSensitive,
  ArrowDownAZ,
  Link,
  Code,
  Hash,
  FileArchive,
  FileSearch,
  Calendar,
  SwatchBook,
  Scaling,
  ImageDown,
  Binary,
  Download,
  Timer,
  Stamp,
  Ratio,
  Percent,
  Calculator,
  NotebookPen,
  Layers,
  FilePenLine,
  AudioLines,
  Film,
  Scissors,
  SquareDashed,
  Ruler,
  Table2,
  ListFilter,
  FileDiff,
  LockKeyhole,
  Fingerprint,
  Regex,
  CalendarDays,
  TimerReset,
  FileDown,
  MonitorPlay,
  Camera,
  Focus,
  FileText,
  Boxes,
  ClipboardList,
  Blend,
  SquareRoundCorner,
  Square,
  Music,
  NotebookText,
  LibraryBig,
  BetweenHorizontalStart,
  FolderOpen,
  GalleryHorizontal,
  ListChecks,
  FileChartColumn,
  Tags,
  Paperclip,
  ArrowLeftRight,
};
const $ = (s) => document.querySelector(s),
  draw = (root) =>
    createIcons({ icons, root, attrs: { "aria-hidden": "true" } }),
  icon = (n) => '<i data-lucide="' + n + '"></i>';
const dlg = $("dialog"),
  work = $("#work"),
  search = $("#search"),
  category = $("#category");
const read = (k, d) => {
  try {
    return JSON.parse(localStorage.getItem("munchkit-" + k)) ?? d;
  } catch {
    return d;
  }
};
function save(k, v) {
  try {
    localStorage.setItem("munchkit-" + k, JSON.stringify(v));
  } catch {}
}
function readNames(key) {
  const raw = read(key, []);
  return Array.isArray(raw)
    ? [...new Set(raw.filter((name) => typeof name === "string"))]
    : [];
}
const pins = new Set(readNames("pins"));
let recent = readNames("recent").slice(0, 12),
  tab = 0,
  session = 0;
const tools = [];
const shelf = $("#shelf");
const filters = $("#filters");
const empty = $("#empty");
const tabs = [...document.querySelectorAll("#views button")];
function tool(title, cat, sym, info, render, aliases = "") {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  if (!slug || tools.some((t) => t.slug === slug))
    throw Error("Duplicate tool: " + title);
  const index = [title, cat, info, aliases, slug]
    .join(" ")
    .toLowerCase()
    .replace(/[-_]/g, " ");
  tools.push({ title, cat, sym, info, render, slug, index });
}
function badge(t) {
  return '<span class="badge ' + t.cat + '">' + icon(t.sym) + "</span>";
}
// Render static content once. Filtering and starring only move or update existing cards.
function createCard(t, id) {
  const card = document.createElement("article");
  card.className = "card";
  card.innerHTML =
    '<button class="open" data-open="' +
    id +
    '">' +
    badge(t) +
    '<b></b><small></small></button><button class="pin" data-pin="' +
    id +
    '">' +
    icon("star") +
    "</button>";
  card.querySelector("b").textContent = t.title;
  card.querySelector("small").textContent = t.info;
  t.pin = card.querySelector(".pin");
  t.pin.setAttribute("aria-label", "Favorite " + t.title);
  t.pin.setAttribute("aria-pressed", String(pins.has(t.title)));
  t.card = card;
  shelf.append(card);
}
function list() {
  const query = normalize(search.value);
  const suggested = intent(query);
  const terms = query.split(/[\s_-]+/);
  const candidates =
    tab === 2
      ? recent
          .map((title) => tools.find((t) => t.title === title))
          .filter(Boolean)
      : tools;
  const items = candidates.filter(
    (t) =>
      (tab !== 1 || pins.has(t.title)) &&
      (!category.value || category.value === t.cat) &&
      (t.title === suggested?.title ||
        terms.every((term) => t.index.includes(term))),
  );
  if (query) {
    const rank = (t) => {
      if (t.title === suggested?.title) return -1;
      const name = t.title.toLowerCase();
      return name === query
        ? 0
        : name.startsWith(query)
          ? 1
          : terms.every((v) => name.includes(v))
            ? 2
            : 3;
    };
    items.sort((a, b) => rank(a) - rank(b));
  }
  for (const b of document.querySelectorAll("#collections button")) {
    b.setAttribute(
      "aria-pressed",
      String(category.value === b.dataset.category),
    );
  }
  tabs.forEach((b, i) => {
    b.classList.toggle("active", i === tab);
    b.setAttribute("aria-pressed", String(i === tab));
  });
  $("#filter").classList.toggle("filtered", !!category.value);
  filters.hidden = !category.value && !query;
  const count = items.length + (items.length === 1 ? " tool" : " tools");
  const summary = count + (category.value ? " in " + category.value : "");
  $("#count").textContent = summary;
  $("#announcement").textContent =
    summary + " in " + ["all tools", "favorites", "recent"][tab] + ".";
  const wanted = new Set(items);
  for (const t of tools)
    if (!wanted.has(t) && t.card.parentNode) t.card.remove();
  items.forEach((t, i) => {
    if (shelf.children[i] !== t.card)
      shelf.insertBefore(t.card, shelf.children[i] ?? null);
  });
  empty.hidden = !!items.length;
  if (!items.length) {
    empty.textContent =
      query || category.value
        ? "No matches here. Clear the filters or try All tools."
        : tab === 1
          ? "Star a tool to keep it here."
          : "Tools appear here as you use them.";
  }
}
function status(text = "", error = false) {
  $("#status").textContent = text;
  $("#status").classList.toggle("error", error);
}
function node(tag, text, cls, parent = work) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}
const line = () => node("div", "", "line");
function field(label, type, value, parent = work) {
  const wrap = node("label", label, "", parent);
  const el = node(
    Array.isArray(type) ? "select" : type === "area" ? "textarea" : "input",
    undefined,
    "",
    wrap,
  );
  if (Array.isArray(type)) {
    for (const x of type) {
      const option = new Option(x, x);
      if (x === "WebP") {
        if (!webpAvailable()) continue;
        if (needsWebPZip()) option.label = "WebP (ZIP)";
      }
      el.add(option);
    }
  } else if (type === "area") {
    el.rows = 6;
    el.spellcheck = false;
  } else el.type = type;
  el.name = label.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  el.autocomplete = "off";
  if (value !== undefined) el.value = value;
  return el;
}
function button(name, fn, parent = work, cls = "primary") {
  const b = node("button", name, cls, parent),
    id = session;
  b.onclick = async () => {
    if (b.disabled) return;
    b.disabled = true;
    b.setAttribute("aria-busy", "true");
    status();
    try {
      await fn();
    } catch (e) {
      if (id === session)
        status(e.message || "Check your input and try again.", true);
    } finally {
      b.disabled = false;
      b.removeAttribute("aria-busy");
    }
  };
  return b;
}
let webpSupport;
function webpAvailable() {
  return (webpSupport ??=
    !globalThis.CanvasRenderingContext2D || canEncodeWebP());
}
const saveDialog = saveTarget($("#save-result"));
const saveHome = saveTarget($("#save-offline"));
function download(name, blob) {
  return (dlg.open ? saveDialog : saveHome).save(name, blob);
}
function output(filename = "result.txt") {
  const box = field("Result", "area");
  const owner = session;
  box.readOnly = true;
  box.rows = 5;
  const actions = line();
  button(
    "Copy",
    async () => {
      if (!box.value) throw Error("Add valid input to get a result first.");
      try {
        await navigator.clipboard.writeText(box.value);
      } catch {
        if (owner !== session) return;
        box.select();
        let copied = false;
        try {
          copied = document.execCommand?.("copy");
        } catch {}
        if (!copied) throw Error("Select and copy the result manually.");
      }
      if (owner === session) status("Copied.");
    },
    actions,
    "secondary",
  );
  button(
    "Download",
    () => {
      if (!box.value) throw Error("Add valid input to get a result first.");
      download(
        typeof filename === "function" ? filename() : filename,
        new Blob([box.value], { type: "text/plain;charset=utf-8" }),
      );
    },
    actions,
    "secondary",
  );
  return box;
}
function live(fields, fn) {
  const id = session;
  let seq = 0;
  const run = async () => {
    const n = ++seq;
    status();
    try {
      await fn();
    } catch (e) {
      if (id === session && n === seq) status(e.message, true);
    }
  };
  for (let f of fields) f.oninput = run;
  run();
}
function transform(fn, modes, name, example = "", label = "Action") {
  return () => {
    const mode = modes ? field(label, modes) : null;
    const text = field("Input", "area", example),
      out = output(name);
    live([text, mode].filter(Boolean), () => {
      out.value = "";
      if (text.value) out.value = fn(text.value, mode?.value);
    });
  };
}
function files(accept, multi = false) {
  const f = field(multi ? "Choose files" : "Choose a file", "file");
  f.multiple = multi;
  f.accept = accept;
  // Let desktop users drop anywhere inside the tool. Keep the native picker
  // for keyboard, touch and browsers without assignable FileLists.
  const hint = node(
    "small",
    "Drop files here or use the picker.",
    "file-hint",
    f.parentElement,
  );
  if (!multi)
    hint.textContent = accept.startsWith("image/")
      ? "Drop or paste a photo here, or use the picker."
      : "Drop a file here or use the picker.";
  return f;
}
function selected(f) {
  const a = [...f.files];
  if (!a.length) throw Error("Choose a file first.");
  if (a.reduce((s, x) => s + x.size, 0) > 120 * 1024 ** 2)
    throw Error("Choose up to 120 MiB at a time.");
  return a;
}
function number(el, min, max, integer = false) {
  const n = el.valueAsNumber;
  if (
    !Number.isFinite(n) ||
    n < min ||
    n > max ||
    (integer && !Number.isInteger(n))
  )
    throw Error("Enter a value from " + min + " to " + max + ".");
  return n;
}
function pdf(action) {
  return () => {
    const multiple = action === "images" || action === "merge";
    const f = files(
      action === "images"
        ? "image/png,image/jpeg,.png,.jpg,.jpeg"
        : "application/pdf,.pdf",
      multiple,
    );
    const opt =
      action === "rotate"
        ? field("Clockwise degrees", ["90", "180", "270"])
        : action === "extract"
          ? field("Pages in output order", "text", "1")
          : null;
    if (action === "extract") opt.placeholder = "All pages";
    const summary = node("p");
    summary.setAttribute("role", "status");
    const order = node("ol", "", "file-order");
    const id = session;
    let list = [];
    function showOrder() {
      order.replaceChildren();
      order.hidden = !multiple || !list.length;
      summary.textContent = "";
      if (!multiple) return;
      if (list.length)
        summary.textContent = list.length + " selected · Output order";
      list.forEach((file, index) => {
        const row = node("li", "", "", order);
        node("span", file.name, "", row).title = file.name;
        for (const dir of [-1, 1]) {
          const next = index + dir;
          const move = button(
            dir === -1 ? "↑" : "↓",
            () => {
              [list[next], list[index]] = [list[index], list[next]];
              showOrder();
              const controls = order.children[next].querySelectorAll("button");
              const target = controls[dir === -1 ? 0 : 1];
              (target.disabled ? controls[dir === -1 ? 1 : 0] : target).focus();
            },
            row,
            "secondary",
          );
          move.disabled = !list[next];
          move.title = "Move " + file.name + (dir === -1 ? " up" : " down");
          move.setAttribute("aria-label", move.title);
        }
      });
    }
    showOrder();
    f.onchange = async () => {
      list = [];
      showOrder();
      status();
      if (!f.files.length) return;
      const file = f.files[0];
      try {
        list = selected(f);
        showOrder();
        if (!multiple) {
          summary.textContent = "Reading page count…";
          const n = await pdfPageCount(file);
          if (id === session && f.files[0] === file)
            summary.textContent =
              n +
              (n === 1 ? " page" : " pages") +
              (action === "extract"
                ? " · Try 1, 3-5 or leave blank for all pages."
                : "");
        }
      } catch (e) {
        if (id === session && f.files[0] === file) {
          summary.textContent = "";
          status(e.message, true);
        }
      }
    };
    button("Download PDF", async () => {
      const items = list.length ? list : selected(f);
      if (action === "merge" && items.length < 2)
        throw Error("Choose at least two PDFs together.");
      f.disabled = true;
      if (opt) opt.disabled = true;
      order.inert = true;
      try {
        const data = await pdfWork(action, items, opt?.value, (i, total) => {
          if (id !== session) throw Error("Closed.");
          status(
            i === total
              ? "Saving PDF…"
              : "Preparing file " + (i + 1) + " of " + total + "…",
          );
        });
        if (session === id) {
          download(
            "MunchKit-" + action + ".pdf",
            new Blob([data], { type: "application/pdf" }),
          );
          status("PDF ready.");
        }
      } finally {
        f.disabled = false;
        if (opt) opt.disabled = false;
        order.inert = false;
      }
    });
    node(
      "p",
      action === "images"
        ? "Each JPG or PNG gets its own letter-size page."
        : "Use standard, unencrypted PDFs. Digital signatures and interactive forms may not carry over.",
    );
  };
}

// Some local-file and embedded browsers have image decoding but no ImageBitmap.
async function decodePhoto(file) {
  if (typeof createImageBitmap === "function") return createImageBitmap(file);
  const image = document.createElement("img");
  const url = URL.createObjectURL(file);
  try {
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function imageTool(type) {
  return () => {
    const f = files("image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp");
    // Some browsers can open WebP but encode a PNG when asked to save WebP.
    // Offer only supported targets before the first export or search preset.
    const webp = webpAvailable();
    const preferred =
      webp && !needsWebPZip() && ["compress", "convert"].includes(type)
        ? "WebP"
        : type === "compress"
          ? "JPEG"
          : "PNG";
    const row = line(),
      format = field("Export as", ["JPEG", "PNG", "WebP"], preferred, row),
      quality = field("Quality (1–100)", "number", 82, row),
      width = field(
        type === "rotate" ? "Width before rotation (px)" : "Width in pixels",
        "number",
        undefined,
        row,
      );
    quality.min = width.min = 1;
    quality.max = 100;
    if (!webp)
      node(
        "small",
        "WebP export is unavailable in this browser. JPEG fills transparent areas with white. Choose PNG to keep transparency.",
        "file-hint",
      );
    else if (needsWebPZip())
      node(
        "small",
        "On this browser, WebP downloads in a ZIP. Unzip it to get the original WebP image.",
        "file-hint",
      );
    let limit;
    if (type === "compress") {
      limit = field("Maximum KB (optional)", "number");
      limit.min = 1;
      limit.max = 120000;
      limit.placeholder = "e.g. 200";
      node(
        "small",
        "1 KB = 1,000 bytes. " +
          (webp ? "JPEG and WebP adjust" : "JPEG adjusts") +
          " quality up to your setting. PNG keeps its quality. Re-encoding may remove metadata." +
          (webp ? " JPEG flattens transparency." : ""),
        "file-hint",
      );
    }
    width.max = 12000;
    let rotation, mark, adjust;
    if (type === "rotate")
      rotation = field("Clockwise degrees", ["90", "180", "270"]);
    if (type === "mark") mark = field("Watermark", "text", "Munch");
    if (type === "edit") {
      adjust = ["Brightness", "Contrast", "Saturation"].map((name) => {
        const x = field(name, "range");
        x.max = 200;
        x.value = 100;
        const label = x.parentNode.firstChild;
        const update = () => {
          label.textContent = name + " · " + x.value + "%";
        };
        x.addEventListener("input", update);
        update();
        return x;
      });
    }
    const detail = node("p"),
      canvas = node("canvas"),
      id = session;
    let bitmap,
      pending,
      version = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Image preview");
    canvas.hidden = true;
    quality.disabled = format.value === "PNG";

    function clearPreview() {
      if (pending) cancelAnimationFrame(pending);
      pending = 0;
      canvas.hidden = true;
      canvas.width = 0;
      detail.textContent = "";
    }
    function release() {
      version++;
      clearPreview();
      bitmap?.close?.();
      bitmap = null;
    }
    releasePreview = release;

    function layout() {
      return imageLayout(
        bitmap,
        undefined,
        number(width, 1, 12000, true),
        Number(rotation?.value || 0),
      );
    }
    async function drawImage(target, size, preview) {
      const { w, h, W, H, angle } = size;
      const scale = preview ? Math.min(1, 1280 / Math.max(W, H)) : 1;
      target.width = Math.max(1, Math.round(size.width * scale));
      target.height = Math.max(1, Math.round(size.height * scale));
      const ctx = target.getContext("2d");
      if (!ctx)
        throw Error("Image too large for this browser. Reduce the width.");
      const settings = adjust?.map((control) => control.valueAsNumber);
      const filtering = settings?.some((value) => value !== 100);
      const fallback = filtering && !("filter" in ctx);
      const matte = format.value === "JPEG";
      if (matte && !fallback) {
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, target.width, target.height);
      }
      ctx.translate(target.width / 2, target.height / 2);
      ctx.scale(target.width / size.width, target.height / size.height);
      ctx.rotate((angle * Math.PI) / 180);
      if (filtering && !fallback)
        ctx.filter = `brightness(${settings[0]}%) contrast(${settings[1]}%) saturate(${settings[2]}%)`;
      if (!preview) ctx.imageSmoothingQuality = "high";
      ctx.drawImage(
        bitmap,
        (bitmap.width - w) / 2,
        (bitmap.height - h) / 2,
        w,
        h,
        -W / 2,
        -H / 2,
        W,
        H,
      );
      if (fallback) {
        const revision = version;
        const ready = await adjustPhoto(
          ctx,
          settings,
          preview ? null : () => id === session && revision === version,
        );
        if (!ready) return;
        // Filter translucent image pixels before compositing the white
        // JPEG background. PNG keeps the original alpha channel.
        if (matte) {
          ctx.resetTransform();
          ctx.globalCompositeOperation = "destination-over";
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, target.width, target.height);
        }
      }
      if (mark) {
        ctx.font = "bold " + Math.min(W, H) * 0.055 + "px sans-serif";
        ctx.fillStyle = "white";
        ctx.textAlign = "right";
        ctx.shadowBlur = 6 * scale;
        ctx.shadowColor = "black";
        ctx.fillText(mark.value, W * 0.45, H * 0.44, W * 0.9);
      }
    }
    async function preview() {
      pending = 0;
      if (!bitmap || id !== session) return;
      const revision = version;
      try {
        const size = layout();
        await drawImage(canvas, size, true);
        if (id !== session || revision !== version) return;
        canvas.hidden = false;
        detail.textContent =
          bitmap.width +
          " × " +
          bitmap.height +
          " → " +
          size.width +
          " × " +
          size.height +
          " px";
      } catch (e) {
        if (id !== session || revision !== version) return;
        clearPreview();
        status(e.message, true);
      }
    }
    function defaultWidth() {
      const native = imageLayout(bitmap).W;
      width.value = type === "resize" ? Math.min(1200, native) : native;
    }
    for (const control of [
      width,
      quality,
      limit,
      format,
      rotation,
      mark,
      ...(adjust || []),
    ].filter(Boolean)) {
      control.oninput = () => {
        version++;
        status();
        quality.disabled = format.value === "PNG";
        if (!bitmap) return;
        // Quality only affects encoding. Batch all other edits once per frame.
        if (control !== quality && control !== limit && !pending)
          pending = requestAnimationFrame(preview);
      };
    }
    f.onchange = async () => {
      release();
      status();
      width.value = "";
      if (!f.files.length) return;
      const file = f.files[0];
      try {
        selected(f);
        status("Reading image…");
        const img = await decodePhoto(file);
        if (id !== session || file !== f.files[0]) {
          img.close?.();
          return;
        }
        bitmap = img;
        status();
        defaultWidth();
        preview();
      } catch (e) {
        if (id === session && file === f.files[0])
          status(
            e.name === "InvalidStateError" || e.name === "EncodingError"
              ? "Choose a readable JPEG, PNG or WebP image."
              : e.message,
            true,
          );
      }
    };
    button("Download image", async () => {
      if (!bitmap) throw Error("Choose a supported image first.");
      const size = layout();
      const q = quality.disabled ? 100 : number(quality, 1, 100, true);
      const cap =
        limit && (limit.value || limit.validity.badInput)
          ? number(limit, 1, 120000, true) * 1000
          : 0;
      const mime = "image/" + format.value.toLowerCase();
      const revision = version,
        target = document.createElement("canvas");
      status("Encoding image…");
      let blob, used;
      try {
        await drawImage(target, size, false);
        if (id !== session || revision !== version) return;
        const result = await encodeLimited(
          (factor) =>
            new Promise((resolve) => target.toBlob(resolve, mime, factor)),
          mime,
          q,
          cap,
          () => id === session && revision === version,
        );
        if (!result) return;
        blob = result.blob;
        used = result.quality;
      } finally {
        target.width = target.height = 0;
      }
      if (id !== session || revision !== version) return;
      if (!blob) throw Error("Image encoding failed. Try a smaller width.");
      if (blob.type !== mime) {
        // Browsers silently return PNG for unsupported encoders. Keep the
        // filename honest and require a fresh download in the new format.
        format.selectedOptions[0].disabled = true;
        format.value = "PNG";
        quality.disabled = true;
        preview();
        throw Error(
          "That format is unavailable here. PNG is selected. Download again to save it.",
        );
      }
      if (
        (await download(
          "MunchKit-" + type + "." + mime.split("/")[1],
          blob,
        )) === false ||
        id !== session ||
        revision !== version
      )
        return;
      const original = f.files[0].size;
      const change = Math.round((100 * (original - blob.size)) / original);
      status(
        (cap
          ? "Verified " +
            blob.size.toLocaleString() +
            " bytes ≤ " +
            cap.toLocaleString() +
            (quality.disabled
              ? ""
              : " · Quality " + used + (used < 20 ? " (low)" : "")) +
            " · "
          : "") +
          "Output " +
          (blob.size / 1024).toFixed(1) +
          " KiB · Original " +
          (original / 1024).toFixed(1) +
          " KiB" +
          (change
            ? " · " +
              Math.abs(change) +
              "% " +
              (change > 0 ? "smaller" : "larger")
            : ""),
      );
    });
  };
}
// Each tool owns only the current dialog. Clean up media, workers and object URLs on exit.
const cleanups = [];
const kit = {
  openPDF,
  textFile: (name, text) =>
    download(name, new Blob([text], { type: "text/plain;charset=utf-8" })),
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
  live,
  transform,
  number,
  decodePhoto,
  onClose(fn) {
    cleanups.push(fn);
  },
  active() {
    const owner = session;
    return () => session === owner;
  },
};

tool(
  "Image compressor",
  "Images",
  "image-down",
  "Shrink a photo for email or the web.",
  imageTool("compress"),
  "jpg jpeg png webp kilobytes target limit kb reduce size 20kb 50kb 100kb 200kb 500kb 1mb",
);
tool(
  "Merge PDFs",
  "PDF",
  "file-plus",
  "Combine multiple files into one PDF.",
  pdf("merge"),
  "join",
);
tool(
  "JSON formatter",
  "Developer",
  "braces",
  "Validate, indent or minify JSON.",
  transform(formatJSON, ["Pretty print", "Minify"], "data.json"),
);
tool(
  "MunchRecall",
  "Study",
  "layers",
  "Make flashcards, take quizzes and retry mistakes.",
  () => {
    disposeWorkspace = mountStudy(work, download);
  },
  "quizlet school student practice test exam study flash cards learn vocabulary missed questions screenshot deck",
);
tool(
  "MunchCalc",
  "Study",
  "calculator",
  "Graph equations, solve systems and run statistics on a scientific keypad.",
  () => {
    disposeWorkspace = mountCalculator(work, download);
  },
  "graphing calculator ti 84 ti-84 plus calculate84 ce trigonometry math algebra radians degrees lists matrices regression sequences scientific equations calculus distributions finance conics piecewise inequalities probability simulation spreadsheet",
);
tool(
  "QR code maker",
  "Utilities",
  "qr-code",
  "Turn a link or text into a PNG.",
  () => {
    const text = field(
        "Text or URL",
        "text",
        "https://begonebot.github.io/MunchShift/",
      ),
      canvas = node("canvas");
    let revision = 0;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "QR code preview");
    live([text], async () => {
      const id = ++revision;
      canvas.hidden = true;
      canvas.width = 0;
      if (!text.value) return;
      // Even a numeric QR code cannot fit more than 7,089 characters.
      if (text.value.length > 7089)
        throw Error("Too much text for a QR code. Shorten it and try again.");
      await QRCode.toCanvas(canvas, text.value, { width: 768, margin: 4 });
      if (id !== revision) return;
      // The renderer sets both CSS dimensions to the encoded size each time.
      canvas.style.width = "240px";
      canvas.style.maxWidth = "100%";
      canvas.style.height = "auto";
      canvas.hidden = false;
    });
    button("Download PNG", async () => {
      if (canvas.hidden || !canvas.width)
        throw Error("Enter valid QR text first.");
      const value = text.value;
      const blob = await new Promise((resolve) => canvas.toBlob(resolve));
      if (!work.contains(text) || value !== text.value) return;
      if (!blob) throw Error("Could not encode the QR code as a PNG.");
      download("qr-code.png", blob);
    });
  },
  "generator",
);
tool(
  "Word counter",
  "Text",
  "type",
  "Count words, special characters, sentences and read time.",
  () => {
    const text = field("Your text", "area");
    text.placeholder =
      "Paste your writing here. Select a passage to count just that part.";
    text.rows = 7;
    const bar = line();
    const scope = node("p", "Entire text", "", bar);
    button(
      "Clear",
      () => {
        text.value = "";
        refresh();
        text.focus();
      },
      bar,
      "secondary",
    );
    const grid = node("div", "", "words-grid");
    const counters = [
      ["words", "Words"],
      ["characters", "Characters"],
      ["nonSpace", "Without whitespace"],
      ["special", "Special characters"],
      ["letters", "Letters"],
      ["digits", "Digits"],
      ["spaces", "Spaces"],
      ["whitespace", "Whitespace"],
      ["sentences", "Sentences"],
      ["paragraphs", "Paragraphs"],
      ["lines", "Lines"],
      ["minutes", "Min to read"],
    ].map(([key, label]) => {
      const tile = node("div", "", "", grid);
      const value = node("b", "", "", tile);
      node("small", label, "", tile);
      return [value, key];
    });
    const breakdown = node("div", "", "words-breakdown");
    node(
      "p",
      "Words are separated by whitespace. Characters are Unicode code points. Special characters include punctuation and symbols. Blank lines separate paragraphs. Reading time assumes 220 words per minute.",
    );
    const out = output("MunchKit-counts.txt");
    function refresh() {
      const selected = text.selectionStart !== text.selectionEnd;
      const sample = selected
        ? text.value.slice(text.selectionStart, text.selectionEnd)
        : text.value;
      const stats = countText(sample);
      scope.textContent = selected ? "Selected passage" : "Entire text";
      for (const [tile, key] of counters)
        tile.textContent = stats[key].toLocaleString();
      breakdown.replaceChildren();
      if (stats.special) {
        node("small", "Most frequent symbols", "", breakdown);
        for (const [symbol, n] of stats.symbols)
          node("span", symbol + " × " + n, "", breakdown);
      }
      out.value = report(stats);
      status();
    }
    text.oninput = text.onselect = text.onkeyup = text.onmouseup = refresh;
    refresh();
  },
  "MunchCount punctuation letters whitespace digits paragraphs symbols character count reading time",
);
tool(
  "Color picker",
  "Design",
  "palette",
  "Get HEX, RGB and HSL values.",
  () => {
    const picker = field("Pick a color", "color", "#ff652b"),
      hex = field("HEX", "text", "#ff652b"),
      out = output("color.txt");
    picker.oninput = () => {
      hex.value = picker.value;
      hex.oninput();
    };
    live([hex], () => {
      out.value = "";
      out.value = color(hex.value);
      picker.value = hex.value;
    });
  },
);
tool(
  "CSV studio",
  "Data",
  "file-spreadsheet",
  "Convert CSV to JSON and back.",
  () => {
    const f = files(".csv,.json,.txt");
    const mode = field("Action", ["CSV to JSON", "JSON to CSV"]);
    const area = field("Input", "area");
    const out = output(() => (mode.selectedIndex ? "table.csv" : "table.json"));
    let revision = 0;
    live([area, mode], () => {
      revision++;
      out.value = "";
      if (area.value) out.value = csv(area.value, mode.value);
    });
    f.onchange = async () => {
      const id = ++revision;
      const current = () => id === revision && work.contains(f);
      area.value = out.value = "";
      status();
      if (!f.files.length) return;
      try {
        const file = selected(f)[0];
        status("Reading table…");
        const data = await file.text();
        if (current()) {
          mode.selectedIndex = /\.json$/i.test(file.name) ? 1 : 0;
          // A textarea normalizes CRLF even inside quoted fields. Convert the
          // original bytes' text before the user begins editing.
          area.value = data;
          status();
          if (data) out.value = csv(data, mode.value);
        }
      } catch (e) {
        if (current()) status(e.message, true);
      }
    };
  },
  "spreadsheet table",
);
tool(
  "Password generator",
  "Utilities",
  "key-round",
  "Generate passwords or passphrases locally.",
  () => {
    let words = false;
    const owner = session;
    const tabs = node("div", "", "pw-tabs");
    const pw = button("Password", () => switchMode(false), tabs, ""),
      phrase = button("Passphrase", () => switchMode(true), tabs, "");
    const box = node("div", "", "pw-preview");
    const out = node("output", "", "", box);
    out.setAttribute("aria-label", "Generated value");
    out.setAttribute("aria-live", "off");
    out.translate = false;
    const action = (name, image, run) => {
      const b = button("", run, box, "square");
      b.title = name;
      b.setAttribute("aria-label", name);
      b.innerHTML = icon(image);
      return b;
    };
    action("Generate another", "rotate-cw", generate);
    action("Copy", "copy", async () => {
      const text = out.textContent;
      if (!text) throw Error("Check your options first.");
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        if (owner !== session || out.textContent !== text) return;
        const range = document.createRange();
        range.selectNodeContents(out);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        if (!document.execCommand?.("copy"))
          throw Error("Use your keyboard to copy the selected text.");
      }
      if (owner === session && out.textContent === text) status("Copied.");
    });
    draw(box);
    const passwords = node("div", "", "pw-settings");
    const phrases = node("div", "", "pw-settings");
    function numeric(parent, name, initial, min, max) {
      const el = field(name, "number", initial, parent);
      el.min = min;
      el.max = max;
      return el;
    }
    function check(parent, name, checked = true) {
      const label = node("label", "", "pw-check", parent);
      const el = node("input", "", "", label);
      el.type = "checkbox";
      el.checked = checked;
      label.append(name);
      return el;
    }
    const length = numeric(passwords, "Length · 8–256", 20, 8, 256);
    const group = node("div", "", "line", passwords);
    const upper = check(group, "A–Z"),
      lower = check(group, "a–z"),
      digits = check(group, "0–9"),
      symbols = check(group, "!@#$%^&*-_+=");
    const limits = node("div", "", "line", passwords);
    const nums = numeric(limits, "Minimum numbers", 1, 0, 256),
      special = numeric(limits, "Minimum special", 1, 0, 256);
    const exclude = check(
      passwords,
      "Exclude similar characters (0 O 1 I l)",
      false,
    );
    const pair = node("div", "", "line", phrases);
    const count = numeric(pair, "Words · 5–20", 10, 5, 20);
    const sep = field("Separator", "text", "-", pair);
    sep.maxLength = 5;
    const caps = check(phrases, "Capitalize words"),
      numbered = check(phrases, "Include a number");
    function generate() {
      out.replaceChildren();
      status();
      nums.disabled = !digits.checked;
      special.disabled = !symbols.checked;
      try {
        const text = words
          ? passphrase(
              count.valueAsNumber,
              sep.value,
              caps.checked,
              numbered.checked,
            )
          : password(length.valueAsNumber, {
              upper: upper.checked,
              lower: lower.checked,
              digits: digits.checked,
              symbols: symbols.checked,
              exclude: exclude.checked,
              minDigits: nums.valueAsNumber,
              minSymbols: special.valueAsNumber,
            });
        for (const part of text.match(/[0-9]+|[a-z]+|[^a-z0-9]+/gi))
          node(
            "span",
            part,
            /^[0-9]/.test(part)
              ? "pw-digit"
              : /^[a-z]/i.test(part)
                ? ""
                : "pw-symbol",
            out,
          );
      } catch (e) {
        status(e.message, true);
      }
    }
    function switchMode(value) {
      words = value;
      passwords.hidden = words;
      phrases.hidden = !words;
      pw.setAttribute("aria-pressed", String(!words));
      phrase.setAttribute("aria-pressed", String(words));
      generate();
    }
    for (const el of work.querySelectorAll("input")) el.oninput = generate;
    node(
      "p",
      "Generated on this device. Nothing is saved. Copy before closing.",
    );
    switchMode(false);
  },
  "passphrase random words",
);
tool(
  "Photo editor",
  "Images",
  "image",
  "Adjust light, contrast and saturation.",
  imageTool("edit"),
);
tool(
  "Image converter",
  "Images",
  "scan",
  "Switch between JPG, PNG and WebP.",
  imageTool("convert"),
  "jpeg",
);
tool(
  "Image resizer",
  "Images",
  "scaling",
  "Change width and keep proportions.",
  imageTool("resize"),
);
registerSocialCrop(kit);
tool(
  "Rotate photo",
  "Images",
  "rotate-cw",
  "Turn a picture in 90° steps.",
  imageTool("rotate"),
);
tool(
  "MunchTag",
  "Files",
  "file-pen-line",
  "Inspect file metadata and add author credits to a copy.",
  () => {
    disposeWorkspace = mountTag(work, download);
  },
  "photo image metadata author creator copyright tag keywords xmp exif iptc gps properties file info jpeg png pdf",
);
tool(
  "Watermark",
  "Images",
  "stamp",
  "Add a signature to a photo.",
  imageTool("mark"),
);
tool(
  "Extract PDF pages",
  "PDF",
  "file-output",
  "Save a page range or reorder pages.",
  pdf("extract"),
  "split",
);
tool(
  "Rotate PDF",
  "PDF",
  "rotate-cw",
  "Turn every page clockwise.",
  pdf("rotate"),
);
tool(
  "Photos to PDF",
  "PDF",
  "file-image",
  "Make a PDF from JPG or PNG images.",
  pdf("images"),
);
tool(
  "Markdown preview",
  "Text",
  "notebook-pen",
  "Preview formatted text as you type.",
  () => {
    const t = field(
      "Markdown",
      "area",
      "# Notes\n\n- One idea\n- **Another** idea",
    );
    const p = node("div");
    p.id = "preview";
    live([t], () => {
      p.innerHTML = DOMPurify.sanitize(marked.parse(t.value), {
        ALLOWED_TAGS: [
          "h1",
          "h2",
          "h3",
          "h4",
          "h5",
          "h6",
          "b",
          "i",
          "s",
          "del",
          "ul",
          "ol",
          "li",
          "code",
          "pre",
          "blockquote",
          "strong",
          "em",
          "hr",
          "br",
          "p",
          "table",
          "th",
          "td",
          "thead",
          "tbody",
          "tr",
        ],
        ALLOWED_ATTR: [],
      });
    });
    button("Save .md", () => download("notes.md", new Blob([t.value])));
  },
);
tool(
  "Case converter",
  "Text",
  "case-sensitive",
  "Change capitalization or make a slug.",
  transform(
    (s, m) =>
      ({
        UPPERCASE: () => s.toUpperCase(),
        lowercase: () => s.toLowerCase(),
        "Title Case": () =>
          s.toLowerCase().replace(/(^|\s)\p{L}/gu, (l) => l.toUpperCase()),
        "slug-case": () =>
          s
            .toLowerCase()
            .replace(/[^\p{L}\p{N}]+/gu, "-")
            .replace(/^-|-$/g, ""),
      })[m](),
    ["UPPERCASE", "lowercase", "Title Case", "slug-case"],
  ),
);
tool(
  "Line numbers",
  "Text",
  "arrow-down-a-z",
  "Number a draft or remove its numbered prefixes.",
  transform(
    (s, m) =>
      m === "Remove numbers"
        ? s.replace(/^\d+\. /gm, "")
        : s
            .split("\n")
            .map((v, i) => i + 1 + ". " + v)
            .join("\n"),
    ["Add numbers", "Remove numbers"],
    "lines.txt",
  ),
);
tool(
  "Slug generator",
  "Text",
  "arrow-down-a-z",
  "Turn titles into lowercase URL slugs, one per line.",
  transform(
    (s, m) =>
      s
        .split("\n")
        .map(
          (v) =>
            v
              .normalize("NFC")
              .toLowerCase()
              .match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)
              ?.join(m === "Hyphens" ? "-" : "_") || "",
        )
        .join("\n"),
    ["Hyphens", "Underscores"],
    "slugs.txt",
  ),
);
tool(
  "Clean lines",
  "Text",
  "arrow-down-a-z",
  "Sort, trim or remove repeated lines.",
  transform(
    (s, m) => {
      const a = s.split("\n");
      return (
        m === "Remove duplicates"
          ? [...new Set(a)]
          : m === "Sort A–Z"
            ? a.sort((a, b) => a.localeCompare(b))
            : m === "Reverse"
              ? a.reverse()
              : a.map((l) => l.trim()).filter(Boolean)
      ).join("\n");
    },
    ["Remove duplicates", "Sort A–Z", "Trim and remove blanks", "Reverse"],
  ),
);
tool(
  "Find & replace",
  "Text",
  "search",
  "Replace literal text throughout a draft.",
  () => {
    const a = field("Original", "area"),
      r = line(),
      b = field("Find", "text", "", r),
      c = field("Replace with", "text", "", r),
      out = output();
    live([a, b, c], () => {
      out.value = "";
      const source = a.value,
        find = b.value,
        replacement = c.value;
      if (!find || find === replacement) {
        out.value = source;
        return;
      }
      // Avoid materializing an array of every fragment. Treat $& and $1 literally.
      let length = source.length;
      const growth = replacement.length - find.length;
      out.value = source.replaceAll(find, () => {
        length += growth;
        if (growth > 0 && length > 32 * 1024 ** 2)
          throw Error(
            "The replacement would create too much text. Try a smaller section.",
          );
        return replacement;
      });
    });
  },
);
tool(
  "Syscall table",
  "Developer",
  "file-search",
  "Look up Linux MIPS O32 system calls by name or number.",
  () => syscalls({ node, field, button, download }),
  "syscalls syscall linux mips o32 mips_o32 system calls kernel hex registers ABI",
);
tool(
  "Base64",
  "Developer",
  "binary",
  "Encode or decode Unicode text.",
  transform(base64, ["Encode", "Decode"]),
);
tool(
  "URL codec",
  "Developer",
  "link",
  "Encode or decode a URL component.",
  transform(
    (s, m) => (m === "Encode" ? encodeURIComponent(s) : decodeURIComponent(s)),
    ["Encode", "Decode"],
  ),
);
tool(
  "UUID generator",
  "Developer",
  "hash",
  "Generate unique version 4 IDs.",
  () => {
    const n = field("Quantity", "number", 1),
      row = line(),
      out = output();
    const run = () => {
      out.value = "";
      out.value = Array.from({ length: number(n, 1, 500, true) }, () =>
        crypto.randomUUID(),
      ).join("\n");
    };
    live([n], run);
    button("Generate IDs", run, row);
  },
);
tool(
  "File inspector",
  "Files",
  "file-search",
  "Inspect size, type and SHA-256 hash.",
  () => {
    const f = files(""),
      out = output("details.txt");
    live([f], async () => {
      out.value = "";
      if (!f.files.length) return;
      const file = selected(f)[0],
        hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
      if (f.files[0] === file)
        out.value = [
          file.name,
          file.type || "Unknown type",
          file.size + " bytes",
          new Date(file.lastModified).toLocaleString(),
          "SHA-256",
          Array.from(new Uint8Array(hash), (b) =>
            b.toString(16).padStart(2, "0"),
          ).join(""),
        ].join("\n");
    });
  },
  "checksum",
);
tool(
  "Zip files",
  "Files",
  "file-archive",
  "Bundle files in one ZIP archive.",
  () => {
    const f = files("", true);
    const progress = node("progress");
    progress.hidden = true;
    progress.setAttribute("aria-label", "ZIP progress");
    f.onchange = () => status();
    button("Download ZIP", async () => {
      const items = selected(f);
      f.disabled = true;
      progress.hidden = false;
      progress.value = 0;
      try {
        const archive = await zipFiles(items, (done, total) => {
          if (!work.contains(f)) throw Error("Closed.");
          progress.max = total || 1;
          progress.value = done;
          status(
            "Preparing ZIP… " + Math.floor((100 * done) / (total || 1)) + "%",
          );
        });
        if (work.contains(f)) {
          download("bundle.zip", archive);
          status("ZIP ready · " + (archive.size / 1024).toFixed(1) + " KiB");
        }
      } finally {
        progress.hidden = true;
        f.disabled = false;
      }
    });
  },
);
tool(
  "Gradient builder",
  "Design",
  "swatch-book",
  "Mix two colors and copy the CSS.",
  () => {
    const r = line(),
      a = field("Start", "color", "#FF6B26", r),
      b = field("End", "color", "#fdc95f", r),
      c = field("Angle", "number", 110, r);
    const sample = node("div");
    sample.style.cssText = "height:140px;border-radius:12px";
    const out = output("gradient.css");
    out.rows = 2;
    live([a, b, c], () => {
      out.value = "";
      sample.style.background = "";
      const g =
        "linear-gradient(" +
        number(c, -360, 360) +
        "deg, " +
        a.value +
        ", " +
        b.value +
        ")";
      sample.style.background = g;
      out.value = "background: " + g + ";";
    });
  },
);
tool(
  "Unix time",
  "Developer",
  "timer",
  "Convert timestamps and ISO dates.",
  transform(
    timestamp,
    ["Auto", "Seconds", "Milliseconds"],
    "timestamp.txt",
    new Date().toISOString(),
    "Numeric input unit",
  ),
);
tool(
  "Date difference",
  "Utilities",
  "calendar",
  "Count days between two dates.",
  () => {
    const r = line(),
      now = new Date(),
      today = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 10),
      a = field("Start", "date", today, r),
      b = field("End", "date", today, r),
      p = node("div", "", "result");
    live([a, b], () => {
      const days = Math.abs(b.valueAsNumber - a.valueAsNumber) / 86400000;
      p.textContent = Number.isFinite(days)
        ? days + (days === 1 ? " day apart" : " days apart")
        : "Choose two dates.";
    });
  },
);
tool(
  "Percentage",
  "Utilities",
  "percent",
  "Calculate a share or a change.",
  () => {
    const mode = field("Calculation", [
        "A percent of B",
        "A as a percent of B",
        "Change from A to B",
      ]),
      r = line(),
      a = field("A", "number", 15, r),
      b = field("B", "number", 80, r),
      p = node("div", "", "result");
    live([a, b, mode], () => {
      const x = a.valueAsNumber,
        y = b.valueAsNumber,
        n = [(x * y) / 100, (100 * x) / y, (100 * (y - x)) / x][
          mode.selectedIndex
        ];
      p.textContent = Number.isFinite(n)
        ? +n.toPrecision(12) + (mode.selectedIndex ? "%" : "")
        : "Check both numbers and avoid division by zero.";
    });
  },
);
tool(
  "Data size",
  "Data",
  "calculator",
  "Convert file sizes across units.",
  () => {
    const r = line(),
      a = field("Size", "number", 1, r),
      units = ["B", "KB", "MB", "GB", "KiB", "MiB", "GiB"],
      u = field("Unit", units, "MB", r),
      out = output();
    live([a, u], () => {
      out.value = "";
      const factors = [1, 1000, 1e6, 1e9, 1024, 2 ** 20, 2 ** 30],
        n = number(a, 0, 1e15) * factors[u.selectedIndex];
      out.value = units
        .map((k, i) => {
          const size = n / factors[i];
          return (
            (Number.isSafeInteger(size) ? size : +size.toPrecision(12)) +
            " " +
            k
          );
        })
        .join("\n");
    });
  },
);
registerWriting(kit);
registerCrypto(kit);
registerPDF(kit);
registerPictures(kit);
registerSound(kit);
registerFiles(kit);
registerArt(kit);
registerVideo(kit);
registerReader(kit);
registerTables(kit);
registerDesign(kit);
registerUtilities(kit);
registerDocuments(kit);
registerScan(kit);
registerMotion(kit);
registerOffice(kit);
registerConversion(kit);
registerPixConvert(kit);
registerSpeech(kit);
registerVideoExtra(kit);
registerOCR(kit);
registerPDFSecure(kit);
registerPDFAssets(kit);
registerTranscript(kit);
registerVision(kit);
registerPNGTool(kit);
registerRemux(kit);
registerLegacyVideo(kit);
registerMedia(kit, (preset, file) => {
  // Only transfer explicitly picked files in memory. A stale close event cannot
  // clear the next tool, and the URL never contains a filename or setting.
  const target = tools.find((t) => t.title === preset.title);
  if (!target) throw Error("Conversion unavailable.");
  const transfer = new DataTransfer();
  transfer.items.add(file);
  dlg.close();
  openTool(target, false, preset);
  receiveFiles(new Event("drop"), transfer);
});
registerPDFEditor(kit);
// Additional tool registrations
function availablePickers() {
  return [...work.querySelectorAll('input[type="file"]:enabled')].filter(
    (field) => !field.closest("[hidden], [inert], details:not([open])"),
  );
}
function acceptsFiles(picker, files) {
  const types = picker.accept
    .toLowerCase()
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return (
    !types.length ||
    files.every((file) =>
      types.some(
        (x) =>
          file.type === x ||
          (x.endsWith("/*") && file.type.startsWith(x.slice(0, -1))) ||
          (x.startsWith(".") && file.name.toLowerCase().endsWith(x)),
      ),
    )
  );
}
function receiveFiles(event, transfer) {
  if (!transfer?.files?.length) return;
  const pickers = availablePickers();
  if (!pickers.length) return;
  event.preventDefault();
  // A tool can have separate source, signature and engine pack fields.
  // Honor a targeted drop and route general drops by file type.
  const direct = event.target?.closest?.('input[type="file"], label');
  const target = direct?.control || direct;
  const files = [...transfer.files];
  const picker = pickers.includes(target)
    ? target
    : pickers.find((p) => acceptsFiles(p, files)) || pickers[0];
  if (!picker.multiple && files.length > 1) {
    status("Choose one file at a time.", true);
    return;
  }
  if (!acceptsFiles(picker, files)) {
    status(
      "Choose a supported file type (" +
        picker.accept.split(",").join(", ") +
        ").",
      true,
    );
    return;
  }
  try {
    picker.files = transfer.files;
  } catch {
    status("Use the file picker in this browser.", true);
    return;
  }
  for (const name of ["input", "change"])
    picker.dispatchEvent(new Event(name, { bubbles: true }));
}
dlg.addEventListener("dragover", (event) => {
  if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return;
  event.preventDefault();
  if (availablePickers().length) dlg.classList.add("dropping");
});
dlg.addEventListener("dragleave", (event) => {
  if (!dlg.contains(event.relatedTarget)) dlg.classList.remove("dropping");
});
dlg.addEventListener("drop", (event) => {
  dlg.classList.remove("dropping");
  if (!event.dataTransfer?.files?.length) return;
  event.preventDefault();
  receiveFiles(event, event.dataTransfer);
});
dlg.addEventListener("paste", (event) => {
  // Never read the clipboard proactively or redirect a text paste.
  if (current?.cat === "Images" && event.clipboardData?.files?.length)
    receiveFiles(event, event.clipboardData);
});
let disposeWorkspace;
let current = null,
  releasePreview;
function cleanTool() {
  saveDialog.clear();
  for (const release of cleanups.splice(0)) {
    try {
      release();
    } catch (error) {
      console.error("Tool cleanup failed", error);
    }
  }
  disposeWorkspace?.();
  disposeWorkspace = undefined;
  releasePreview?.();
  releasePreview = undefined;
  dlg.classList.remove("dropping");
  work.replaceChildren();
}
function openTool(t, fromURL = false, preset) {
  if (dlg.open) return;
  clearRoutes();
  session++;
  current = t;
  status();
  cleanTool();
  $("#title").textContent = t.title;
  $("#symbol").replaceChildren();
  if (t.card)
    $("#symbol").append(t.card.querySelector(".badge").cloneNode(true));
  t.render();
  if (preset?.title === t.title) prefill(work, preset.values);
  if (t.slug) {
    recent = [t.title, ...recent.filter((n) => n !== t.title)].slice(0, 12);
    save("recent", recent);
    // Only the tool's public name is linkable. Inputs and filenames never enter history.
    if (!fromURL && location.protocol !== "file:") {
      try {
        // Reuse the transient entry when switching among tools.
        const method = history.state?.kitEntry ? "replaceState" : "pushState";
        history[method]({ kitEntry: true }, "", "#" + t.slug);
      } catch {}
    }
  }
  dlg.showModal();
  dlg.scrollTop = 0;
  if (!disposeWorkspace && window.matchMedia?.("(pointer:fine)").matches) {
    work
      .querySelector("textarea:not([readonly]),input[type=text]")
      ?.focus({ preventScroll: true });
  }
}
const hashTool = () => tools.find((t) => "#" + t.slug === location.hash);
function followHash() {
  const target = hashTool();
  if (dlg.open && current !== target) dlg.close();
  else if (target && !dlg.open) openTool(target, true);
}
window.addEventListener("hashchange", followHash);
$("#close").onclick = () => dlg.close();
dlg.onclose = () => {
  // The browser queues close events. A new tool may already own the dialog.
  if (dlg.open) return;
  session++;
  cleanTool();
  if (tab === 2) list();
  const target = hashTool();
  const closed = current;
  current = null;
  if (target && target === closed) {
    try {
      history.replaceState(
        history.state,
        "",
        location.pathname + location.search,
      );
    } catch {}
  } else if (target) followHash();
};
dlg.onclick = (e) => {
  if (e.target !== dlg) return;
  const r = dlg.getBoundingClientRect();
  if (
    e.clientX < r.left ||
    e.clientX > r.right ||
    e.clientY < r.top ||
    e.clientY > r.bottom
  )
    dlg.close();
};
$("#shelf").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.open !== undefined)
    return openTool(tools[+b.dataset.open], false, intent(search.value));
  const t = tools[+b.dataset.pin],
    name = t.title;
  const next = t.card.nextElementSibling || t.card.previousElementSibling;
  pins.has(name) ? pins.delete(name) : pins.add(name);
  t.pin.setAttribute("aria-pressed", String(pins.has(name)));
  save("pins", [...pins]);
  if (tab === 1) {
    list();
    (next?.querySelector(".pin") || tabs[1]).focus({ preventScroll: true });
  }
};
tabs.forEach(
  (b, i) =>
    (b.onclick = () => {
      tab = i;
      list();
    }),
);
function clearFilters() {
  search.value = "";
  category.value = "";
  list();
}
$("#reset").onclick = () => {
  clearFilters();
  search.focus();
};
$("#home").onclick = () => {
  tab = 0;
  clearFilters();
};
function saveOffline() {
  download(
    "MunchKit.html",
    new Blob(["<!doctype html>", offlineShell.outerHTML], {
      type: "text/html",
    }),
  );
}
if (MUNCHKIT_PHONE) mountPhone(kit, openTool, offlineShell);
$("#offline").onclick = saveOffline;
$("#about").onclick = () =>
  openTool({
    title: "About MunchKit",
    render: () => {
      node(
        "p",
        "Your files stay on this device. MunchRecall saves classes, sets, drafts, images and progress in this browser. Use Delete set to remove each set. Theme, favorites and recent tool names are also saved when storage is available.",
      );
      node(
        "p",
        "For offline use, save the HTML file and open it in a modern desktop browser. Press / to search and Enter to open the first result.",
      );
      node(
        "p",
        "Missing a download? Leave the tool open, wait a second and choose Save again. It uses the same file. Check the browser’s download permissions if it still doesn’t appear.",
      );
      button("Save offline copy", saveOffline);
      const packs = node("details", "", "mk-packs");
      node("summary", "Optional offline downloads", "", packs);
      node(
        "p",
        "These packs are separate from the HTML file. Save the ones you need, then select the downloaded file inside its tool. Each tool checks its pack locally. Keep your downloads for the next time you open the app.",
        "",
        packs,
      );
      for (const [label, pin, features] of [
        [
          "legacy video",
          legacyVideoPack,
          "Convert supported AVI and WMV clips to MP4. Keep the ZIP intact.",
        ],
        [
          "narration",
          narrationPack,
          "Export English text or selectable PDF pages as spoken WAV files.",
        ],
        ["OCR", ocrPack, "Read English and Hindi from images and PDF scans."],
        [
          "vision",
          visionPack,
          "Remove backgrounds, detect objects and upscale images.",
        ],
        [
          "voice",
          voicePack,
          "Transcribe local recordings and export captions.",
        ],
      ]) {
        const row = node("div", "", "mk-pack-row", packs);
        packLink(row, pin, label);
        node("small", features, "file-hint", row);
        if (pin === visionPack) {
          const detail = node("div", "", "mk-pack-row", packs);
          maxLink(detail);
          node(
            "small",
            "Higher-detail cutouts and detections, plus full-color 2× and 4× enlargement. Includes compact models.",
            "file-hint",
            detail,
          );
        }
      }
      let snapshot;
      const clear = button(
        "Clear favorites and recents",
        () => {
          if (!snapshot) {
            snapshot = { pins: [...pins], recent };
            pins.clear();
            recent = [];
            clear.textContent = "Undo clear";
            status("Cleared. You can undo this until you close this window.");
          } else {
            snapshot.pins.forEach((n) => pins.add(n));
            recent = snapshot.recent;
            snapshot = null;
            clear.textContent = "Clear favorites and recents";
            status("Restored.");
          }
          save("pins", [...pins]);
          save("recent", recent);
          tools.forEach((t) =>
            t.pin.setAttribute("aria-pressed", String(pins.has(t.title))),
          );
          list();
        },
        work,
        "secondary",
      );
      const d = node("details");
      node("summary", "Open-source credits", "", d);
      d.append($("#credits").content.cloneNode(true));
    },
  });
for (const cat of [...new Set(tools.map((t) => t.cat))].sort())
  category.add(new Option(cat, cat));
const collections = $("#collections");
for (const item of category.options) {
  const name = item.value;
  if (!name) continue;
  const b = node("button", name, "", collections);
  b.dataset.category = name;
  b.onclick = () => {
    category.value = category.value === name ? "" : name;
    list();
  };
}
category.onchange = list;
search.oninput = list;
document.onkeydown = (e) => {
  if (dlg.open || e.isComposing || e.altKey) return;
  if (
    (e.key === "/" &&
      !e.metaKey &&
      !e.ctrlKey &&
      document.activeElement !== search) ||
    ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k")
  ) {
    e.preventDefault();
    search.focus();
    search.select();
  }
  if (e.key === "Enter" && document.activeElement === search && !e.repeat) {
    // Native dialog focus can move to Close before Enter's default action.
    e.preventDefault();
    $("#shelf .open")?.click();
  }
};
function theme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  $("#theme").setAttribute("aria-pressed", String(dark));
  $("#theme").title = dark ? "Switch to light mode" : "Switch to black mode";
  $('meta[name="theme-color"]').content = dark ? "#000000" : "#f7f6f0";
  $("#theme").innerHTML = icon(dark ? "sun" : "moon");
}
$("#theme").onclick = () => {
  const dark = !document.documentElement.classList.contains("dark");
  save("dark", dark);
  theme(dark);
  draw($("#theme"));
};
theme(read("dark", true) !== false);
const clearRoutes = mountRouter(dlg, (title, transfer) => {
  const tool = tools.find((t) => t.title === title);
  if (!tool) throw Error("Tool unavailable");
  openTool(tool);
  receiveFiles(new Event("drop"), transfer);
});
tools.forEach(createCard);
$("#total").textContent = tools.length;
draw(document);
list();
followHash();
