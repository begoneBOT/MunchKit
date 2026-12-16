import { zipSync } from "fflate";
import { extractPages, textHTML, wordReport, compareRows } from "./text.js";
import { images, paint, rasterPDF, release } from "./raster.js";
export { excerpt, extractPages } from "./text.js";

const tools = [
  [
    "view",
    "PDF viewer",
    "file-search",
    "Read, zoom and find pages by text.",
    "open read search password",
  ],
  [
    "images",
    "PDF to images",
    "file-image",
    "Render pages as JPG, PNG or WebP.",
    "pdf to jpg jpeg png webp zip",
  ],
  [
    "text",
    "PDF to text",
    "file-text",
    "Copy selectable text from a page range.",
    "extract txt excerpt",
  ],
  [
    "words",
    "PDF word count",
    "hash",
    "Count words per page and estimate reading time.",
    "pdf word counter",
  ],
  [
    "html",
    "PDF to HTML",
    "code",
    "Make a simple web page from extracted text.",
    "convert",
  ],
  [
    "attachments",
    "PDF attachments",
    "paperclip",
    "Find and save named embedded files.",
    "extract",
  ],
  [
    "compare",
    "Compare PDFs",
    "file-diff",
    "Find text changes page by page.",
    "difference versions",
  ],
  [
    "compress",
    "Compress PDF",
    "file-down",
    "Try a smaller, image-only PDF under a size limit.",
    "reduce size kb mb 100kb 200kb 500kb 1mb",
  ],
  [
    "mask",
    "Mask PDF",
    "scan",
    "Draw black rectangles on a raster copy.",
    "redact redaction hide",
  ],
];

export function safeName(name) {
  const base = String(name)
    .split(/[\\/]/)
    .pop()
    .slice(0, 200)
    .replace(/[\p{Cc}\p{Cf}:*?"<>|]/gu, "_")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 160);
  return "attachment-" + (base || "file");
}

async function destroy(doc) {
  try {
    if (doc?.destroy) await doc.destroy();
    else await doc?.loadingTask?.destroy();
  } catch {}
}

export function registerReader(kit) {
  for (const [key, title, icon, summary, aliases] of tools)
    kit.tool(title, "PDF", icon, summary, () => mount(kit, key), aliases);
}

function mount(kit, key) {
  const {
    files,
    node,
    field,
    line,
    selected,
    button,
    status,
    output,
    work,
    number,
    download,
    onClose,
  } = kit;
  const active = kit.active(),
    isCompare = key === "compare";
  const picker = files("application/pdf,.pdf", isCompare);
  const passwords = node("details", "", "reader-details");
  node("summary", "Password if needed", null, passwords);
  const password = field(
    isCompare ? "First PDF" : "PDF password",
    "password",
    "",
    passwords,
  );
  const second = isCompare
    ? field("Second PDF", "password", "", passwords)
    : null;
  const help = (message) => node("p", message);
  help(
    "Use trusted files up to 16 MiB each. Some fonts or complex pages may look different.",
  );
  let current = null,
    busy = false,
    closed = false,
    reset = () => {};
  const job = {
    check() {
      if (closed || !active()) throw Error("Closed.");
    },
    progress(message) {
      this.check();
      status(message);
    },
  };
  function clear() {
    job.task?.cancel();
    const previous = current;
    current = null;
    void destroy(previous);
    reset();
  }
  onClose(() => {
    closed = true;
    clear();
    password.value = "";
    if (second) second.value = "";
  });
  picker.onchange = () => {
    status();
    clear();
  };
  password.oninput = clear;
  if (second) second.oninput = clear;

  async function get(i = 0) {
    job.check();
    const input = selected(picker);
    if (isCompare && input.length !== 2)
      throw Error("Choose two PDFs together.");
    if (current) return current;
    job.progress("Opening " + input[i].name + "…");
    const doc = await kit.openPDF(
      input[i],
      (i ? second : password).value || undefined,
    );
    if (closed || !active()) {
      await destroy(doc);
      throw Error("Closed.");
    }
    current = doc;
    return doc;
  }

  function act(label, fn, parent, cls) {
    return button(
      label,
      async () => {
        if (busy) return;
        busy = true;
        const controls = [
          ...work.querySelectorAll(
            "input:enabled,select:enabled,button:enabled,textarea:enabled",
          ),
        ];
        controls.forEach((el) => (el.disabled = true));
        try {
          await fn();
        } finally {
          if (isCompare && current) {
            const unused = current;
            current = null;
            await destroy(unused);
          }
          busy = false;
          controls.forEach((el) => (el.disabled = false));
        }
      },
      parent,
      cls,
    );
  }

  const range = () => {
    const el = field("Pages (blank for all)", "text", "");
    el.placeholder = "1, 3-5";
    el.maxLength = 4096;
    return el;
  };
  const note =
    "The new PDF contains JPEG images of all pages. It loses searchable text, links, interactive fields, encryption and digital signatures. Large pages use lower resolution. Check every page before sharing.";
  if (key === "view" || key === "mask") {
    const mask = key === "mask";
    let shown = 0,
      canvas = null,
      masks = [],
      drag;
    act("Open PDF", async () => {
      const doc = await get();
      if (mask && doc.numPages > 40)
        throw Error("Mask up to 40 pages at once.");
      await show(shown || 1);
    });
    if (mask) help(note);
    const panel = node("div", "", "reader-panel");
    panel.hidden = true;
    const row = node("div", "", "reader-nav", panel);
    act("Previous", () => show(shown - 1), row, "secondary");
    const jump = field("Page", "number", 1, row);
    jump.min = 1;
    act(
      "Go",
      () => show(number(jump, 1, current.numPages, true)),
      row,
      "secondary",
    );
    jump.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        row.querySelectorAll("button")[1].click();
      }
    };
    act("Next", () => show(shown + 1), row, "secondary");
    const zoom = field(
      "Zoom",
      ["Fit width", "125%", "150%", "200%", "300%"],
      undefined,
      row,
    );
    const label = node("output", "", "", panel);
    const frame = node("div", "", "reader-frame", panel);
    frame.tabIndex = 0;
    frame.setAttribute("aria-label", "Page preview");
    const sheet = node(
      "div",
      "",
      mask ? "reader-sheet editable" : "reader-sheet",
      frame,
    );
    zoom.onchange = () =>
      (sheet.style.width = zoom.selectedIndex ? zoom.value : "100%");
    const badge = node("p", "", "", panel);
    function marks() {
      sheet.querySelectorAll(".reader-mask").forEach((el) => el.remove());
      if (!mask) return;
      const local = masks.filter((m) => m.page === shown);
      undo.hidden = !local.length;
      for (const m of local) {
        const block = node("span", "", "reader-mask", sheet);
        Object.assign(block.style, {
          left: m.x * 100 + "%",
          top: m.y * 100 + "%",
          width: m.w * 100 + "%",
          height: m.h * 100 + "%",
        });
      }
      badge.textContent =
        local.length +
        " masks here • " +
        masks.length +
        " total" +
        (masks.length
          ? " • Pages " +
            [...new Set(masks.map((m) => m.page))]
              .sort((a, b) => a - b)
              .join(", ")
          : "");
    }
    async function show(n) {
      if (n < 1 || n > current.numPages)
        throw Error("Choose page 1 to " + current.numPages + ".");
      job.progress("Rendering page " + n + "…");
      const next = await paint(current, n, 0, job);
      if (closed || !active()) {
        release(next.canvas);
        return;
      }
      if (canvas) release(canvas);
      canvas = next.canvas;
      shown = n;
      jump.max = current.numPages;
      jump.value = n;
      sheet.replaceChildren(canvas);
      frame.scrollTop = frame.scrollLeft = 0;
      panel.hidden = false;
      label.textContent = "Page " + n + " of " + current.numPages;
      canvas.setAttribute("aria-label", label.textContent);
      badge.textContent = "";
      marks();
      status();
    }
    reset = () => {
      panel.hidden = true;
      shown = 0;
      masks = [];
      drag = null;
      sheet.replaceChildren();
      if (canvas) release(canvas);
      canvas = null;
    };
    if (!mask) {
      const search = node("div", "", "line", panel);
      const term = field("Find text on a page", "search", "", search);
      term.maxLength = 200;
      const find = act(
        "Find next",
        async () => {
          const target = term.value.trim().toLowerCase();
          if (!target) throw Error("Enter text to find.");
          const total = current.numPages;
          if (total > 500) throw Error("Search supports up to 500 pages.");
          for (let i = 0; i < total; i++) {
            const n = ((shown + i) % total) + 1;
            job.progress("Searching page " + n + "…");
            const [{ text }] = await extractPages(
              current,
              String(n),
              job.check,
            );
            const at = text.toLowerCase().indexOf(target);
            if (at < 0) continue;
            await show(n);
            job.check();
            badge.textContent =
              "Match on page " +
              n +
              " • " +
              text.slice(Math.max(0, at - 60), at + target.length + 60);
            return;
          }
          badge.textContent =
            "No match in extracted text. Scanned pages may have no text.";
          status();
        },
        search,
        "secondary",
      );
      term.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          find.click();
        }
      };
      return;
    }
    node(
      "p",
      "Drag across the page to cover an area. Leave space around the text. Masks are specific to each page. Review the exported file closely.",
      "",
      panel,
    );
    function point(e) {
      const r = sheet.getBoundingClientRect();
      const clamp = (v) => Math.min(1, Math.max(0, v));
      return [
        clamp((e.clientX - r.left) / r.width),
        clamp((e.clientY - r.top) / r.height),
      ];
    }
    sheet.onpointerdown = (e) => {
      if (busy || e.button !== 0 || drag || masks.length >= 500) return;
      e.preventDefault();
      sheet.setPointerCapture(e.pointerId);
      const [x, y] = point(e);
      const rect = { page: shown, x, y, w: 0, h: 0 };
      masks.push(rect);
      drag = { x, y, rect, id: e.pointerId };
    };
    sheet.onpointermove = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const [x, y] = point(e);
      Object.assign(drag.rect, {
        x: Math.min(drag.x, x),
        y: Math.min(drag.y, y),
        w: Math.abs(x - drag.x),
        h: Math.abs(y - drag.y),
      });
      marks();
    };
    sheet.onpointerup = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      sheet.onpointermove(e);
      if (drag.rect.w < 0.001 || drag.rect.h < 0.001) masks.pop();
      drag = null;
      marks();
    };
    sheet.onlostpointercapture = sheet.onpointercancel = (e) => {
      if (drag?.id === e.pointerId) {
        masks.pop();
        drag = null;
        marks();
      }
    };
    const manual = node("details", "", "reader-details", panel);
    node("summary", "Add a mask by percentage", "", manual);
    const fields = node("div", "", "line", manual);
    const dims = ["Left", "Top", "Width", "Height"].map((s, i) =>
      field(s + " (%)", "number", [10, 10, 30, 5][i], fields),
    );
    act(
      "Add mask",
      () => {
        if (masks.length >= 500) throw Error("Use up to 500 masks.");
        const [x, y, w, h] = dims.map(
          (el, i) => number(el, i < 2 ? 0 : 0.1, 100) / 100,
        );
        if (x + w > 1 || y + h > 1)
          throw Error("Keep the mask inside the page.");
        masks.push({ page: shown, x, y, w, h });
        marks();
      },
      manual,
      "secondary",
    );
    const actions = node("div", "", "line", panel);
    const undo = act(
      "Undo on page",
      () => {
        const index = masks.findLastIndex((m) => m.page === shown);
        if (index >= 0) masks.splice(index, 1);
        marks();
      },
      actions,
      "secondary",
    );
    act(
      "Download masked PDF",
      async () => {
        if (!masks.length || drag)
          throw Error("Draw a complete rectangle first.");
        const { blob } = await rasterPDF(current, job, { masks });
        job.check();
        download("MunchKit-masked.pdf", blob);
        status("Check every page of the exported PDF.");
      },
      actions,
    );
    return;
  }
  if (key === "images") {
    const pages = range();
    const row = line(),
      format = field("Format", ["PNG", "JPG", "WebP"], undefined, row);
    const dpi = field(
      "Resolution (dpi)",
      ["72", "96", "144", "180", "216", "300"],
      "144",
      row,
    );
    const quality = field("Quality (%)", "number", 90, row);
    format.onchange = () => (quality.disabled = format.value === "PNG");
    format.onchange();
    help(
      "Multiple pages download as a ZIP. Up to 60 pages, 10 megapixels each, 120 megapixels total and 48 MiB per download. Quality applies to JPG and WebP. WebP export depends on your browser.",
    );
    act("Download images", async () => {
      const { name, blob } = await images(
        await get(),
        pages.value,
        format.value.toLowerCase(),
        Number(dpi.value),
        format.value === "PNG" ? 1 : number(quality, 1, 100, true) / 100,
        job,
      );
      job.check();
      if ((await download(name, blob)) === false) return;
      job.check();
      status("Ready • " + blob.size.toLocaleString() + " bytes");
    });
    return;
  }
  if (key === "compress") {
    const limit = field("Maximum size (KiB)", "number", 500);
    help(
      note +
        " Up to 40 pages. Lower targets reduce legibility. Only files that fit the target and shrink the original are saved.",
    );
    act("Download smaller PDF", async () => {
      const doc = await get();
      const size = selected(picker)[0].size,
        target = number(limit, 10, 16384, true) * 1024;
      const { blob, dpi } = await rasterPDF(doc, job, {
        limit: Math.min(target, size - 1),
      });
      job.check();
      download("MunchKit-smaller.pdf", blob);
      status(
        size.toLocaleString() +
          " → " +
          blob.size.toLocaleString() +
          " bytes • " +
          dpi +
          " dpi minimum",
      );
    });
    return;
  }
  if (key === "attachments") {
    help(
      "Shows named attachments from the PDF catalog. Each download creates a ZIP containing one file. Only open files you trust.",
    );
    act("List attachments", async () => {
      reset();
      const doc = await get();
      const map = await doc.getAttachments();
      job.check();
      const entries = map instanceof Map ? [...map] : Object.entries(map || {});
      if (entries.length > 200)
        throw Error("Choose a document with at most 200 attachments.");
      entries.forEach(([id, meta], i) => {
        const row = node("li", "", "", list);
        const filename = safeName(meta.filename || id);
        node("span", filename, "", row);
        const save = act(
          "ZIP",
          async () => {
            const bytes = meta.content || (await doc.getAttachmentContent(id));
            job.check();
            if (!bytes || bytes.byteLength > 16 * 1024 ** 2)
              throw Error("Attachment missing or larger than 16 MiB.");
            download(
              "MunchKit-attachment-" + (i + 1) + ".zip",
              new Blob([zipSync({ [filename]: bytes }, { level: 0 })], {
                type: "application/zip",
              }),
            );
            status("Saved " + filename + " in a ZIP.");
          },
          row,
          "secondary",
        );
        save.setAttribute("aria-label", "Download " + filename + " as ZIP");
      });
      status(
        entries.length
          ? entries.length + " named attachments."
          : "No named attachments found.",
      );
    });
    const list = node("ol", "", "file-order reader-files");
    reset = () => list.replaceChildren();
    return;
  }

  const pages = isCompare ? null : range();
  const option = isCompare
    ? field("Line comparison", [
        "Exact extracted lines",
        "Ignore whitespace changes",
      ])
    : key === "text"
      ? field("Page breaks", ["Blank lines", "Page labels"])
      : null;
  help(
    "Uses the PDF text layer. Scans may need OCR. Columns and reading order can change. Up to 500 pages and two million characters per PDF.",
  );
  if (isCompare)
    help(
      "Choose two PDFs together in earlier, later order. Compares corresponding pages. Images and styling are excluded.",
    );
  const html = key === "html";
  act(
    {
      html: "Prepare HTML",
      text: "Extract text",
      words: "Count words",
      compare: "Compare text",
    }[key],
    async () => {
      reset();
      const first = await get();
      job.progress("Reading page text…");
      const rows = await extractPages(first, pages?.value, job.check);
      job.check();
      const input = selected(picker);
      if (isCompare) {
        current = null;
        await destroy(first);
        const other = await get(1);
        const later = await extractPages(other, "", job.check);
        job.check();
        current = null;
        await destroy(other);
        job.check();
        result.value =
          "− " +
          input[0].name +
          "\n+ " +
          input[1].name +
          "\n\n" +
          compareRows(rows, later, option.selectedIndex === 1);
      } else {
        if (!rows.some((r) => r.text))
          throw Error(
            "No readable text found. Image-only pages may require OCR.",
          );
        result.value =
          key === "words"
            ? wordReport(rows)
            : html
              ? textHTML(rows, input[0].name)
              : rows
                  .map(
                    (r) =>
                      (option.selectedIndex ? "Page " + r.page + "\n" : "") +
                      r.text,
                  )
                  .join("\n\n");
      }
      status(
        isCompare
          ? "Comparison ready."
          : "Read " +
              rows.length +
              " pages • " +
              rows.filter((r) => !r.text).length +
              " without text.",
      );
    },
  );
  const result = output("MunchKit-" + key + (html ? ".html" : ".txt"));
  result.rows = 10;
  reset = () => (result.value = "");
  if (pages) pages.oninput = reset;
  if (option) option.onchange = reset;
}
