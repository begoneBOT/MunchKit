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
  FileText,
  KeyRound,
  Scan,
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
  FileJson,
  Copy,
  Download,
  SquareCode,
  Timer,
  Stamp,
  Ratio,
  Percent,
  Calculator,
  ALargeSmall,
  NotebookPen,
  Shapes,
  Focus,
  FileCode,
  SquareDashed,
  ChartColumn,
  Shuffle,
} from "lucide";
import QRCode from "qrcode";
import { zipSync } from "fflate";
import { marked } from "marked";
import DOMPurify from "dompurify";
import {
  pages,
  pdfWork,
  csv,
  base64,
  wordStats,
  password,
  color,
} from "./core.js";

// Capture the bundled app once, before any inputs, preferences or generated results exist.
const offlineHTML = "<!doctype html>" + document.documentElement.outerHTML;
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
  FileText,
  KeyRound,
  Scan,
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
  FileJson,
  Copy,
  Download,
  SquareCode,
  Timer,
  Stamp,
  Ratio,
  Percent,
  Calculator,
  ALargeSmall,
  NotebookPen,
  Shapes,
  Focus,
  FileCode,
  SquareDashed,
  ChartColumn,
  Shuffle,
};
const $ = (s) => document.querySelector(s),
  draw = () => createIcons({ icons }),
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
let pins = new Set(read("pins", [])),
  recent = read("recent", []),
  tab = 0,
  session = 0;
const tools = [];
function tool(title, cat, sym, info, render, aliases = "") {
  tools.push({ title, cat, sym, info, render, aliases });
}
function badge(t) {
  return '<span class="badge ' + t.cat + '">' + icon(t.sym) + "</span>";
}
function list() {
  const q = search.value.trim().toLowerCase().split(/\s+/);
  const filtered = tools.filter(
    (t) =>
      (!category.value || category.value === t.cat) &&
      q.every((w) =>
        [t.title, t.info, t.cat, t.aliases].join(" ").toLowerCase().includes(w),
      ),
  );
  let items =
    tab === 1
      ? filtered.filter((t) => pins.has(t.title))
      : tab === 2
        ? recent.map((n) => filtered.find((t) => t.title === n)).filter(Boolean)
        : filtered;
  $("#filter").classList.toggle("filtered", !!category.value);
  $("#views").innerHTML = ["All tools", "Favorites", "Recent"]
    .map(
      (n, i) =>
        '<button data-tab="' +
        i +
        '" class="' +
        (tab === i ? "active" : "") +
        '" aria-pressed="' +
        (tab === i) +
        '">' +
        icon(["layout-grid", "star", "clock"][i]) +
        n +
        (i === 0 ? "<small>" + tools.length + "</small>" : "") +
        "</button>",
    )
    .join("");
  $("#shelf").innerHTML =
    items
      .map((t) => {
        const id = tools.indexOf(t),
          fav = pins.has(t.title);
        return (
          '<article class="card"><button class="open" data-open="' +
          id +
          '">' +
          badge(t) +
          "<b>" +
          t.title +
          "</b><small>" +
          t.info +
          '</small></button><button class="pin" data-pin="' +
          id +
          '" aria-label="Favorite ' +
          t.title +
          '" aria-pressed="' +
          fav +
          '">' +
          icon("star") +
          "</button></article>"
        );
      })
      .join("") ||
    '<p class="empty">' +
      (category.value || search.value
        ? "No matches. Try a different search or category."
        : tab === 1
          ? "Star a tool to keep it here."
          : "Tools appear here as you use them.") +
      "</p>";
  draw();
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
  if (Array.isArray(type)) type.forEach((x) => el.add(new Option(x, x)));
  else if (type === "area") {
    el.rows = 6;
    el.spellcheck = false;
  } else el.type = type;
  if (value !== undefined) el.value = value;
  return el;
}
function button(name, fn, parent = work, cls = "primary") {
  const b = node("button", name, cls, parent),
    id = session;
  b.onclick = async () => {
    if (b.disabled) return;
    b.disabled = true;
    status();
    try {
      await fn();
    } catch (e) {
      if (id === session)
        status(e.message || "Check your input and try again.", true);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function download(name, blob) {
  const a = document.createElement("a");
  a.download = name;
  a.href = URL.createObjectURL(blob);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function output(filename = "result.txt") {
  const box = field("Result", "area");
  box.readOnly = true;
  box.rows = 5;
  const actions = line();
  button(
    "Copy",
    async () => {
      if (!box.value) return;
      try {
        await navigator.clipboard.writeText(box.value);
      } catch {
        box.select();
        if (!document.execCommand("copy"))
          throw Error("Select and copy the result manually.");
      }
      status("Copied.");
    },
    actions,
    "secondary",
  );
  button(
    "Download",
    () => {
      if (box.value)
        download(
          filename,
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
function transform(fn, modes, name, example = "") {
  return () => {
    const mode = modes ? field("Action", modes) : null;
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
  return f;
}
function selected(f) {
  const a = [...f.files];
  if (!a.length) throw Error("Choose a file first.");
  if (a.reduce((s, x) => s + x.size, 0) > 120 * 1024 ** 2)
    throw Error("Choose less than 120 MB at a time.");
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
    const f = files(
      action === "images" ? "image/png,image/jpeg" : "application/pdf",
      ["images", "merge"].includes(action),
    );
    const opt =
      action === "rotate"
        ? field("Clockwise degrees", ["90", "180", "270"])
        : action === "extract"
          ? field("Pages, e.g. 1, 3-5", "text", "1")
          : null;
    const order = node("div");
    f.onchange = () => {
      order.textContent = [...f.files].map((x) => x.name).join(" → ");
    };
    const id = session;
    button("Download PDF", async () => {
      const list = selected(f);
      if (action === "merge" && list.length < 2)
        throw Error("Choose at least two PDFs together.");
      status("Preparing PDF…");
      const data = await pdfWork(action, list, opt?.value);
      if (session === id) {
        download(
          "MunchKit-" + action + ".pdf",
          new Blob([data], { type: "application/pdf" }),
        );
        status("PDF ready.");
      }
    });
    node(
      "p",
      "Processes standard, unencrypted files in the order shown. Digital signatures and interactive forms may not carry over.",
    );
  };
}
function imageTool(type) {
  return () => {
    const f = files("image/jpeg,image/png,image/webp");
    const row = line(),
      format = field(
        "Export as",
        ["JPEG", "PNG", "WebP"],
        ["compress", "convert"].includes(type) ? "WebP" : "PNG",
        row,
      ),
      quality = field("Quality (1–100)", "number", 82, row);
    const width = field("Width in pixels", "number", undefined, row);
    let rotation, mark, frame, adjust;
    if (type === "rotate")
      rotation = field("Clockwise degrees", ["90", "180", "270"]);
    if (type === "mark") mark = field("Watermark", "text", "Munch");
    if (type === "crop")
      frame = field("Center crop", ["1:1", "4:5", "16:9", "9:16"]);
    if (type === "edit") {
      adjust = ["Brightness", "Contrast", "Saturation"].map((name) => {
        const x = field(name, "range");
        x.max = 200;
        x.value = 100;
        return x;
      });
    }
    let bitmap;
    const detail = node("p"),
      canvas = node("canvas"),
      id = session;
    canvas.hidden = true;
    function paint() {
      quality.disabled = format.value === "PNG";
      if (!bitmap) return;
      let w = bitmap.width,
        h = bitmap.height;
      if (frame) {
        let [a, b] = frame.value.split(":").map(Number);
        w = Math.min(w, (h * a) / b);
        h = Math.min(h, (w * b) / a);
      }
      const W = number(width, 1, 12000, true),
        H = Math.max(1, Math.round((W * h) / w));
      if (W * H > 32000000 || H > 16000) throw Error("Reduce the output size.");
      const angle = Number(rotation?.value || 0),
        swap = angle % 180 !== 0;
      canvas.width = swap ? H : W;
      canvas.height = swap ? W : H;
      canvas.hidden = false;
      const ctx = canvas.getContext("2d");
      if (format.value === "JPEG") {
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((angle * Math.PI) / 180);
      if (adjust && !("filter" in ctx))
        throw Error(
          "Photo filters require a newer browser. Try Chrome or Firefox.",
        );
      if (adjust)
        ctx.filter =
          "brightness(" +
          adjust[0].value +
          "%) contrast(" +
          adjust[1].value +
          "%) saturate(" +
          adjust[2].value +
          "%)";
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
      if (mark) {
        ctx.font = "bold " + Math.min(W, H) * 0.055 + "px sans-serif";
        ctx.fillStyle = "white";
        ctx.textAlign = "right";
        ctx.shadowBlur = 6;
        ctx.shadowColor = "black";
        ctx.fillText(mark.value, W * 0.45, H * 0.44, W * 0.9);
      }
      detail.textContent =
        bitmap.width +
        " × " +
        bitmap.height +
        " → " +
        canvas.width +
        " × " +
        canvas.height;
    }
    live(
      [width, quality, format, rotation, mark, frame, ...(adjust || [])].filter(
        Boolean,
      ),
      paint,
    );
    f.onchange = async () => {
      bitmap?.close();
      bitmap = null;
      canvas.width = 0;
      status();
      try {
        const file = selected(f)[0],
          img = await createImageBitmap(file);
        if (id !== session || file !== f.files[0]) {
          img.close();
          return;
        }
        bitmap = img;
        width.value = type === "resize" ? Math.min(1200, img.width) : img.width;
        paint();
      } catch (e) {
        if (id === session) status(e.message, true);
      }
    };
    button("Download image", async () => {
      if (!bitmap) throw Error("Choose a supported image first.");
      paint();
      const mime = "image/" + format.value.toLowerCase();
      const blob = await new Promise((resolve) =>
        canvas.toBlob(
          resolve,
          mime,
          quality.disabled ? 1 : number(quality, 1, 100) / 100,
        ),
      );
      if (id !== session) return;
      if (!blob || blob.type !== mime)
        throw Error("Format unsupported here. Try PNG or JPEG.");
      download("MunchKit-" + type + "." + mime.split("/")[1], blob);
      status(
        "Output " +
          (blob.size / 1024).toFixed(1) +
          " KB · Original " +
          (f.files[0].size / 1024).toFixed(1) +
          " KB",
      );
    });
  };
}
tool(
  "Image compressor",
  "Images",
  "image-down",
  "Shrink a photo for email or the web.",
  imageTool("compress"),
  "jpg jpeg png webp",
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
  transform(
    (s, m) => JSON.stringify(JSON.parse(s), null, m === "Minify" ? 0 : 2),
    ["Pretty print", "Minify"],
    "data.json",
  ),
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
    canvas.style.width = "240px";
    live([text], async () => {
      canvas.width = 0;
      if (text.value)
        await QRCode.toCanvas(canvas, text.value, { width: 768, margin: 4 });
    });
    button("Download PNG", () => {
      if (!canvas.width) throw Error("Enter text first.");
      canvas.toBlob((b) => download("qr-code.png", b));
    });
  },
  "generator",
);
tool(
  "Word counter",
  "Text",
  "type",
  "Count words, characters and read time.",
  transform(wordStats),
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
    transform(csv, ["CSV to JSON", "JSON to CSV"], "table.txt")();
    const s = $("#work select"),
      area = $("#work textarea");
    f.onchange = async () => {
      try {
        const file = selected(f)[0];
        s.selectedIndex = /\.json$/i.test(file.name) ? 1 : 0;
        const data = await file.text();
        if (work.contains(f) && file === f.files[0]) {
          area.value = data;
          area.oninput();
        }
      } catch (e) {
        if (work.contains(f)) status(e.message, true);
      }
    };
  },
  "spreadsheet table",
);
tool(
  "Password generator",
  "Utilities",
  "key-round",
  "Make a random password locally.",
  () => {
    const row = line(),
      length = field("Length", "number", 20, row),
      kind = field(
        "Alphabet",
        ["All characters", "Letters and digits"],
        undefined,
        row,
      );
    const act = line(),
      out = output();
    const gen = () => {
      out.value = "";
      out.value = password(number(length, 8, 256, true), kind.value);
    };
    live([length, kind], gen);
    button("Generate another", gen, act);
  },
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
tool(
  "Social crop",
  "Images",
  "ratio",
  "Crop to square, story or feed size.",
  imageTool("crop"),
  "image",
);
tool(
  "Rotate photo",
  "Images",
  "rotate-cw",
  "Turn a picture in 90° steps.",
  imageTool("rotate"),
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
    live(
      [a, b, c],
      () =>
        (out.value = b.value ? a.value.split(b.value).join(c.value) : a.value),
    );
  },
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
    button("Download ZIP", async () => {
      const data = Object.create(null);
      const items = selected(f);
      await Promise.all(items.map((file) => file.arrayBuffer())).then(
        (values) => {
          if (!work.contains(f)) return;
          items.forEach((file, i) => {
            if (
              file.name in data ||
              file.name in Object.prototype ||
              /[\\/]/.test(file.name)
            )
              throw Error("Please choose files with distinct, simple names.");
            data[file.name] = new Uint8Array(values[i]);
          });
          download(
            "bundle.zip",
            new Blob([zipSync(data)], { type: "application/zip" }),
          );
        },
      );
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
    (s) => {
      const n = Number(s),
        d = new Date(
          Number.isFinite(n) ? n * (Math.abs(n) < 1e11 ? 1000 : 1) : s,
        );
      if (isNaN(+d)) throw Error("Try a Unix timestamp or ISO date.");
      return (
        d.toISOString() +
        "\n" +
        d.toLocaleString() +
        "\n" +
        Math.floor(+d / 1000) +
        " seconds\n" +
        +d +
        " milliseconds"
      );
    },
    null,
    "timestamp.txt",
    new Date().toISOString(),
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
    live(
      [a, b],
      () =>
        (p.textContent =
          a.value && b.value
            ? Math.abs(b.valueAsNumber - a.valueAsNumber) / 86400000 +
              " days apart"
            : "Choose two dates."),
    );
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
        ? +n.toFixed(6) + (mode.selectedIndex ? "%" : "")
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
        .map((k, i) => +(n / factors[i]).toPrecision(10) + " " + k)
        .join("\n");
    });
  },
);
function openTool(t) {
  session++;
  status();
  work.replaceChildren();
  $("#title").textContent = t.title;
  $("#symbol").innerHTML = t.sym ? badge(t) : "";
  t.render();
  if (t.sym) {
    recent = [t.title, ...recent.filter((n) => n !== t.title)].slice(0, 12);
    save("recent", recent);
  }
  draw();
  dlg.showModal();
  dlg.scrollTop = 0;
}
$("#close").onclick = () => dlg.close();
dlg.onclose = () => {
  session++;
  work.replaceChildren();
  if (tab === 2) list();
};
dlg.onclick = (e) => {
  if (e.target === dlg) {
    const r = dlg.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      dlg.close();
  }
};
$("#shelf").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  if (b.dataset.open !== undefined) openTool(tools[+b.dataset.open]);
  else {
    const n = tools[+b.dataset.pin].title;
    pins.has(n) ? pins.delete(n) : pins.add(n);
    save("pins", [...pins]);
    list();
  }
};
$("#views").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) {
    tab = +b.dataset.tab;
    list();
  }
};
$("#home").onclick = () => {
  tab = 0;
  search.value = "";
  category.value = "";
  list();
};
$("#about").onclick = () =>
  openTool({
    title: "About MunchKit",
    render: () => {
      node(
        "p",
        "Your files are processed in this tab. No account or upload is needed. Only theme, favorites and recent tool names are saved on this device.",
      );
      node(
        "p",
        "For offline use, download the single HTML file, then open it in a modern browser.",
      );
      button("Save offline copy", () => {
        download(
          "MunchKit.html",
          new Blob([offlineHTML], { type: "text/html" }),
        );
      });
      button(
        "Clear favorites and recents",
        () => {
          pins.clear();
          recent = [];
          save("pins", []);
          save("recent", []);
          list();
          status("Cleared.");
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
category.onchange = list;
search.oninput = list;
document.onkeydown = (e) => {
  if (dlg.open) return;
  if (
    (e.key === "/" && document.activeElement !== search) ||
    ((e.metaKey || e.ctrlKey) && e.key === "k")
  ) {
    e.preventDefault();
    search.focus();
    search.select();
  }
  if (e.key === "Enter" && document.activeElement === search)
    $("#shelf .open")?.click();
};
function theme(dark) {
  document.documentElement.classList.toggle("dark", dark);
  $("#theme").innerHTML = icon(dark ? "sun" : "moon");
  draw();
}
$("#theme").onclick = () => {
  let d = !document.documentElement.classList.contains("dark");
  save("dark", d);
  theme(d);
};
theme(read("dark", false));
list();
