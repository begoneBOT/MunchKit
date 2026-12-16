import { marked } from "marked";
import { PDFDocument, degrees } from "pdf-lib";

const allowed = new Set(
  "h1 h2 h3 h4 h5 h6 div p section ul ol li strong em b i code pre del small s u sup sub br hr table thead tbody tfoot tr th td caption blockquote dl dt dd".split(
    " ",
  ),
);
const skip = new Set(
  "head script style svg math template noscript iframe object embed img video audio canvas input button select textarea title link meta".split(
    " ",
  ),
);

// Parse into an inert template. Only new, attribute-free nodes and text ever
// enter the live document, including when Markdown contains raw HTML.
export function readable(doc, source, markdown) {
  if (source.length > 80000) throw Error("Use up to 80,000 characters.");
  const inert = doc.implementation.createHTMLDocument("");
  const tree = inert.createElement("template");
  tree.innerHTML = markdown ? marked.parse(source) : source;
  const fragment = doc.createDocumentFragment();
  let remaining = 12000;
  function visit(node, parent, depth) {
    if (--remaining < 0 || depth > 64)
      throw Error("Use a shorter or less nested document.");
    if (node.nodeType === 3) {
      parent.append(doc.createTextNode(node.data));
      return;
    }
    const name = node.localName;
    if (
      node.nodeType !== 1 ||
      skip.has(name) ||
      node.namespaceURI !== "http://www.w3.org/1999/xhtml"
    )
      return;
    if (allowed.has(name)) {
      const element = doc.createElement(name);
      parent.append(element);
      parent = element;
    }
    for (const child of node.childNodes) visit(child, parent, depth + 1);
  }
  for (const child of tree.content.childNodes) visit(child, fragment, 0);
  return fragment;
}

export function paper(kit, refresh) {
  const { node, field, line, button, onClose } = kit;
  const row = line();
  const font = field(
    "Typography",
    ["Modern", "Classic", "Compact"],
    undefined,
    row,
  );
  const color = field(
    "Accent",
    ["Teal", "Indigo", "Copper", "Black"],
    undefined,
    row,
  );
  const actions = line();
  let clear;
  const preview = node("div", "", "doc-sheet");
  preview.setAttribute("aria-label", "Print preview");
  preview.setAttribute("role", "region");
  function restyle() {
    preview.dataset.font = font.value;
    preview.dataset.accent = color.value;
  }
  restyle();
  font.onchange = color.onchange = restyle;
  function print() {
    clear?.();
    refresh();
    if (!preview.textContent.trim())
      throw Error("Add content before printing.");
    if (typeof window.print !== "function")
      throw Error("Printing is unavailable here.");
    const sheet = preview.cloneNode(true);
    sheet.id = "document-print";
    const remove = () => {
      sheet.remove();
      window.removeEventListener("afterprint", remove);
      window.removeEventListener("pagehide", remove);
      document.removeEventListener("pointerdown", remove);
      document.removeEventListener("keydown", remove);
      clear = null;
    };
    clear = remove;
    document.body.append(sheet);
    window.addEventListener("afterprint", remove);
    window.addEventListener("pagehide", remove);
    document.addEventListener("pointerdown", remove);
    document.addEventListener("keydown", remove);
    try {
      window.print();
    } catch (e) {
      remove();
      throw e;
    }
  }
  onClose(() => clear?.());
  button("Print or save PDF", print, actions);
  node(
    "p",
    "Choose Save as PDF in the print dialog. Disable browser headers and footers for a clean page.",
  );
  return { preview, actions, font, color };
}

function importButton(kit, label, accept, read) {
  const { node, button, status, active } = kit;
  const alive = active();
  const input = node("input");
  input.type = "file";
  input.accept = accept;
  input.hidden = true;
  input.setAttribute("aria-label", label);
  input.onchange = async () => {
    const file = input.files[0];
    if (!file) return;
    input.value = "";
    try {
      if (file.size > 512 * 1024)
        throw Error("Choose a text file up to 512 KiB.");
      const text = await file.text();
      if (alive()) {
        status();
        read(text);
      }
    } catch (e) {
      if (alive()) status(e.message, true);
    }
  };
  return (parent) => button(label, () => input.click(), parent, "secondary");
}

function writer(kit, markdown) {
  const { node, field, status, button, download } = kit;
  const sample = markdown
    ? "# Project notes\n\n## Next steps\n\n- Check the outline\n- **Review** the draft"
    : "<h1>Project notes</h1>\n<h2>Next steps</h2>\n<ul>\n  <li>Check the outline</li>\n  <li><strong>Review</strong> the draft</li>\n</ul>";
  const source = field(markdown ? "Markdown" : "HTML source", "area", sample);
  source.rows = 9;
  node(
    "p",
    "Preview keeps text, headings, lists, tables and basic formatting. Links become plain text. Images, scripts and custom styling are omitted.",
  );
  const { preview, actions } = paper(kit, render);
  function render() {
    preview.replaceChildren();
    preview.append(readable(document, source.value, markdown));
  }
  source.oninput = () => {
    try {
      render();
      status();
    } catch (e) {
      status(e.message, true);
    }
  };
  importButton(
    kit,
    "Open file",
    markdown ? ".md,.markdown,.txt" : ".html,.htm,.txt",
    (text) => {
      if (text.length > 80000) throw Error("Use up to 80,000 characters.");
      source.value = text;
      render();
    },
  )(actions);
  button(
    "Save source",
    () =>
      download(
        markdown ? "document.md" : "document.html.txt",
        new Blob([source.value], { type: "text/plain;charset=utf-8" }),
      ),
    actions,
    "secondary",
  );
  render();
}

const categories = [
  "Experience",
  "Education",
  "Projects",
  "Community",
  "Certifications",
  "Awards",
];
const topFields = [
  "name",
  "role",
  "contact",
  "location",
  "link",
  "summary",
  "skills",
];
const itemFields = ["kind", "title", "place", "dates", "points"];
export function parseResume(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {}
  const valid = (entry, keys) =>
    keys.every(
      (k) => typeof entry?.[k] === "string" && entry[k].length <= 4000,
    );
  if (
    data?.version !== 1 ||
    !valid(data, topFields) ||
    !Array.isArray(data.entries) ||
    data.entries.length > 24 ||
    !data.entries.every(
      (entry) => valid(entry, itemFields) && categories.includes(entry.kind),
    ) ||
    !["Teal", "Indigo", "Copper", "Black"].includes(data.accent) ||
    !["Modern", "Classic", "Compact"].includes(data.font)
  )
    throw Error("Choose a valid MunchKit résumé draft.");
  return data;
}

export function renderResume(root, data) {
  root.replaceChildren();
  const make = (tag, value, parent = root, style) => {
    const el = root.ownerDocument.createElement(tag);
    if (value) el.textContent = value;
    if (style) el.className = style;
    parent.append(el);
    return el;
  };
  const clean = (s) => s.trim();
  if (clean(data.name)) make("h1", clean(data.name));
  if (clean(data.role)) make("div", clean(data.role), root, "doc-role");
  const contact = [data.contact, data.location, data.link]
    .map(clean)
    .filter(Boolean);
  if (contact.length) make("div", contact.join("   ·   "), root, "doc-contact");
  if (clean(data.summary)) make("p", clean(data.summary), root, "doc-summary");
  const groups = new Map();
  for (const entry of data.entries) {
    if (
      ![entry.title, entry.place, entry.dates, entry.points].some((s) =>
        clean(s),
      )
    )
      continue;
    if (!groups.has(entry.kind)) groups.set(entry.kind, []);
    groups.get(entry.kind).push(entry);
  }
  for (const [title, items] of groups) {
    make("h2", title);
    for (const entry of items) {
      const section = make("div", "", root, "doc-entry");
      const head = make("div", "", section, "doc-item-heading");
      make("strong", clean(entry.title), head);
      make("span", clean(entry.dates), head);
      if (clean(entry.place)) make("em", clean(entry.place), section);
      if (clean(entry.points)) {
        const list = make("ul", "", section);
        for (const line of entry.points.split("\n").map(clean).filter(Boolean))
          make("li", line.replace(/^[-*•]\s+/, ""), list);
      }
    }
  }
  if (clean(data.skills)) {
    make("h2", "Skills");
    make("div", clean(data.skills));
  }
}

function resume(kit) {
  const { node, line, field, button, status, download } = kit;
  const fields = {};
  const input = (target, key, label, type = "text", parent) => {
    const el = field(label, type, undefined, parent);
    el.maxLength = 4000;
    if (type === "area") el.rows = 3;
    target[key] = el;
    el.oninput = refresh;
    return el;
  };
  const head = line();
  input(fields, "name", "Full name", "text", head);
  input(fields, "role", "Professional title", "text", head);
  const contact = line();
  input(fields, "contact", "Email or phone", "text", contact);
  input(fields, "location", "Location", "text", contact);
  input(fields, "link", "Portfolio", "text", contact);
  input(fields, "summary", "Profile", "area");
  input(fields, "skills", "Skills").placeholder = "Separate with commas";
  node(
    "p",
    "Add one entry per role, degree or project. Entries in the same section stay together. Empty fields disappear from the preview.",
  );
  const container = node("div", "", "doc-entries");
  const entries = [];
  const addRow = line();
  const kind = field("Section", categories, undefined, addRow);
  button(
    "Add entry",
    () => add({ kind: kind.value }, true),
    addRow,
    "secondary",
  );
  const removals = [];
  const undo = button(
    "Undo removal",
    () => {
      if (entries.length >= 24)
        throw Error("Remove another entry before restoring this one.");
      const { entry, index } = removals.pop();
      container.insertBefore(entry.box, entries[index]?.box ?? null);
      entries.splice(index, 0, entry);
      refresh();
      entry.fields.title.focus();
    },
    addRow,
    "secondary",
  );
  undo.hidden = true;
  const { preview, actions, font, color } = paper(kit, refresh);
  preview.classList.add("doc-resume");
  function values(inputs) {
    return Object.fromEntries(
      Object.entries(inputs).map(([k, el]) => [k, el.value]),
    );
  }
  function draft() {
    return {
      version: 1,
      ...values(fields),
      entries: entries.map((e) => values(e.fields)),
      font: font.value,
      accent: color.value,
    };
  }
  function refresh() {
    undo.hidden = !removals.length;
    entries.forEach((entry, i) => (entry.move.hidden = i === 0));
    renderResume(preview, draft());
  }
  function assign(fields, data) {
    for (const key of Object.keys(fields)) fields[key].value = data[key] ?? "";
  }
  function add(data, focus = false) {
    if (entries.length >= 24)
      throw Error("A résumé can have up to 24 entries.");
    const box = node("div", "", "doc-editor", container);
    const entry = { box, fields: {} };
    entries.push(entry);
    const row = node("div", "", "line", box);
    entry.fields.kind = field("Section", categories, data.kind, row);
    entry.fields.kind.onchange = refresh;
    input(entry.fields, "dates", "Dates", "text", row);
    const labels = node("div", "", "line", box);
    input(entry.fields, "title", "Role, degree or project", "text", labels);
    input(entry.fields, "place", "Organization", "text", labels);
    input(entry.fields, "points", "Highlights · one per line", "area", box);
    assign(entry.fields, data);
    const actions = node("div", "", "line", box);
    entry.move = button(
      "Move up",
      () => {
        const i = entries.indexOf(entry);
        if (i > 0) {
          container.insertBefore(box, entries[i - 1].box);
          entries.splice(i, 1);
          entries.splice(i - 1, 0, entry);
          refresh();
          entry.fields.title.focus();
        }
      },
      actions,
      "secondary",
    );
    button(
      "Remove",
      () => {
        const index = entries.indexOf(entry);
        entries.splice(index, 1);
        removals.push({ entry, index });
        box.remove();
        refresh();
      },
      actions,
      "secondary",
    );
    if (focus) entry.fields.title.focus();
    refresh();
  }
  function apply(data) {
    assign(fields, data);
    font.value = data.font;
    color.value = data.accent;
    font.onchange();
    entries.length = 0;
    removals.length = 0;
    container.replaceChildren();
    data.entries.forEach((e) => add(e));
    refresh();
  }
  button(
    "Save draft",
    () =>
      download(
        "resume.json",
        new Blob([JSON.stringify(draft(), null, 2)], {
          type: "application/json",
        }),
      ),
    actions,
    "secondary",
  );
  const drafts = [];
  importButton(kit, "Load draft", ".json", (source) => {
    const data = parseResume(source);
    drafts.push(draft());
    apply(data);
    restore.hidden = false;
  })(actions);
  const restore = button(
    "Restore previous draft",
    () => {
      apply(drafts.pop());
      restore.hidden = !drafts.length;
    },
    actions,
    "secondary",
  );
  restore.hidden = true;
  node(
    "p",
    "Save a draft before closing to edit it later. The JSON file contains the personal details you enter.",
  );
  add({ kind: "Experience" });
}

// PDF.js knows about page rotation, crop origins and custom user units.
// Derive both image axes from the displayed rectangle's lower-left corner.
export function pdfPlacement(viewport, rect) {
  const point = (x, y) => viewport.convertToPdfPoint(x, y);
  const { left, top, width, height } = rect;
  const [x, y] = point(left, top + height);
  const distance = ([a, b]) => Math.hypot(a - x, b - y);
  return {
    x,
    y,
    width: distance(point(left + width, top + height)),
    height: distance(point(left, top)),
    rotate: degrees(viewport.rotation),
  };
}
export async function imprint(file, page, position, png) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), {
    updateMetadata: false,
  });
  const image = await doc.embedPng(png);
  doc.getPage(page - 1).drawImage(image, position);
  return doc.save();
}

function signature(kit) {
  const {
    files,
    node,
    selected,
    field,
    line,
    button,
    number,
    download,
    openPDF,
    decodePhoto,
    status,
    active,
    onClose,
  } = kit;
  const alive = active();
  const input = files("application/pdf,.pdf");
  const row = line();
  const page = field("Page", "number", 1, row);
  page.min = 1;
  const style = field(
    "Mark",
    ["Typed signature", "Printed note", "Signature image"],
    undefined,
    row,
  );
  const ink = field("Ink", "color", "#152856", row);
  const text = field("Name or note", "text", "");
  text.maxLength = 100;
  const image = field("Signature image · PNG or JPEG", "file");
  image.accept = "image/png,image/jpeg,.png,.jpg,.jpeg";
  const pos = line();
  const control = (title, value, min, max) => {
    const el = field(title, "number", value, pos);
    Object.assign(el, { min, max, step: "any" });
    return el;
  };
  const x = control("Left (%)", 10, 0, 100),
    y = control("Top (%)", 75, 0, 100),
    width = control("Width (%)", 25, 1, 100);
  node(
    "p",
    "Choose a PDF up to 16 MiB. Click the page to place the top left of the mark, or enter percentages. Width adjusts the mark proportionally.",
  );
  const stage = node("canvas", undefined, "doc-page");
  stage.hidden = true;
  stage.setAttribute("aria-label", "Page with signature placement");
  const details = node("p");
  const mark = document.createElement("canvas");
  let revision = 0,
    doc,
    view,
    imageRevision = 0,
    bitmap,
    renderTask;
  async function release() {
    revision++;
    view = null;
    stage.hidden = true;
    details.textContent = "";
    renderTask?.cancel();
    renderTask = null;
    const old = doc;
    doc = null;
    await old?.destroy().catch(() => {});
  }
  onClose(() => {
    release();
    bitmap?.close?.();
  });
  function draw() {
    if (!view) return;
    const { pageCanvas, viewport } = view;
    const ctx = stage.getContext("2d");
    ctx.drawImage(pageCanvas, 0, 0);
    if (style.selectedIndex === 2) {
      if (!bitmap) return;
      const scale = Math.min(1, 1600 / bitmap.width, 800 / bitmap.height);
      mark.width = Math.max(1, Math.round(bitmap.width * scale));
      mark.height = Math.max(1, Math.round(bitmap.height * scale));
      mark.getContext("2d").drawImage(bitmap, 0, 0, mark.width, mark.height);
    } else {
      const value = text.value.trim();
      if (!value) return;
      const font =
        style.selectedIndex === 0
          ? "italic 80px Georgia, serif"
          : "72px Arial, sans-serif";
      const ctx = mark.getContext("2d");
      ctx.font = font;
      const metrics = ctx.measureText(value);
      mark.width = Math.ceil(
        Math.max(0, metrics.actualBoundingBoxLeft) +
          Math.max(metrics.width, metrics.actualBoundingBoxRight) +
          20,
      );
      mark.height = 150;
      ctx.font = font;
      ctx.fillStyle = ink.value;
      ctx.fillText(value, 10 + Math.max(0, metrics.actualBoundingBoxLeft), 104);
    }
    const w = (viewport.width * number(width, 1, 100)) / 100;
    const h = (w * mark.height) / mark.width;
    const left = (number(x, 0, 100) * viewport.width) / 100;
    const top = (number(y, 0, 100) * viewport.height) / 100;
    ctx.drawImage(mark, left, top, w, h);
    if (left + w > viewport.width + 0.001 || top + h > viewport.height + 0.001)
      throw Error(
        "Move the mark inwards or reduce its width to fit this page.",
      );
    return pdfPlacement(viewport, { left, top, width: w, height: h });
  }
  function update() {
    const pic = style.selectedIndex === 2;
    text.parentElement.hidden = ink.parentElement.hidden = pic;
    image.parentElement.hidden = !pic;
    try {
      draw();
      status();
    } catch (e) {
      status(e.message, true);
    }
  }
  update();
  for (const el of [text, ink, x, y, width]) el.oninput = update;
  style.onchange = update;
  stage.onclick = (e) => {
    const r = stage.getBoundingClientRect();
    x.value = ((100 * (e.clientX - r.left)) / r.width).toFixed(2);
    y.value = ((100 * (e.clientY - r.top)) / r.height).toFixed(2);
    update();
  };
  image.onchange = async () => {
    const id = ++imageRevision;
    bitmap?.close?.();
    bitmap = null;
    update();
    try {
      const file = image.files[0];
      if (!file) return;
      if (
        file.size > 5 * 1024 ** 2 ||
        !["image/png", "image/jpeg"].includes(file.type)
      )
        throw Error("Choose a PNG or JPEG up to 5 MiB.");
      const pic = await decodePhoto(file);
      if (id !== imageRevision || !alive()) {
        pic.close?.();
        return;
      }
      bitmap = pic;
      update();
    } catch (e) {
      if (id === imageRevision && alive()) status(e.message, true);
    }
  };
  async function preview() {
    const id = ++revision;
    const current = () => alive() && id === revision;
    view = null;
    stage.hidden = true;
    details.textContent = "";
    renderTask?.cancel();
    try {
      if (!input.files.length) return;
      status("Opening PDF…");
      const [file] = selected(input);
      if (!doc) {
        const loaded = await openPDF(file);
        if (!current()) {
          await loaded.destroy();
          return;
        }
        doc = loaded;
      }
      page.max = doc.numPages;
      const index = number(page, 1, doc.numPages, true);
      const pdfPage = await doc.getPage(index);
      if (!current()) return;
      const normal = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({
        scale: 1500 / Math.max(normal.width, normal.height),
      });
      const pageCanvas = document.createElement("canvas");
      stage.width = pageCanvas.width = Math.ceil(viewport.width);
      stage.height = pageCanvas.height = Math.ceil(viewport.height);
      renderTask = pdfPage.render({
        canvasContext: pageCanvas.getContext("2d"),
        viewport,
      });
      await renderTask.promise;
      pdfPage.cleanup();
      if (!current()) return;
      view = { file, pageCanvas, viewport, index };
      stage.hidden = false;
      details.textContent = "Page " + index + " of " + doc.numPages;
      update();
    } catch (e) {
      if (current()) status(e.message, true);
    }
  }
  input.onchange = () => {
    release();
    page.value = 1;
    preview();
  };
  page.onchange = preview;
  button("Download marked PDF", async () => {
    if (!view || view.index !== page.valueAsNumber)
      throw Error("Choose a PDF and wait for the selected page to appear.");
    const placement = draw();
    if (!placement)
      throw Error("Enter a name or note, or choose a signature image.");
    const source = view;
    // A new preview during encoding used to silently discard this download.
    const controls = [input, page, style, ink, text, image, x, y, width];
    controls.forEach((el) => (el.disabled = true));
    stage.inert = true;
    try {
      status("Saving marked PDF…");
      const png = await new Promise((resolve) => mark.toBlob(resolve));
      if (!png) throw Error("This image could not be embedded.");
      if (!alive()) return;
      const bytes = await imprint(
        source.file,
        source.index,
        placement,
        await png.arrayBuffer(),
      );
      if (alive() && source === view) {
        download("marked.pdf", new Blob([bytes], { type: "application/pdf" }));
        status("Marked PDF ready.");
      }
    } finally {
      stage.inert = false;
      controls.forEach((el) => (el.disabled = false));
    }
  });
  node(
    "p",
    "Adds one visible graphic to an unencrypted PDF. This tool does not verify identity or apply a digital certificate. Editing may invalidate existing digital signatures.",
  );
}

export function registerDocuments(kit) {
  kit.tool(
    "Resume builder",
    "PDF",
    "file-text",
    "Build a résumé, save a draft and print a copy.",
    () => resume(kit),
    "cv career job application",
  );
  kit.tool(
    "Markdown to PDF",
    "PDF",
    "notebook-pen",
    "Format Markdown for printing or saving as a PDF.",
    () => writer(kit, true),
    "md printable",
  );
  kit.tool(
    "HTML to PDF",
    "PDF",
    "code",
    "Print text and basic formatting from local HTML.",
    () => writer(kit, false),
    "webpage html convert",
  );
  kit.tool(
    "Sign PDF",
    "PDF",
    "file-pen-line",
    "Place a typed note, name or signature image on a page.",
    () => signature(kit),
    "esign pdf e-sign annotate pdf add text",
  );
}
