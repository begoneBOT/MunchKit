import { PDFDocument, PDFName, degrees, rgb } from "pdf-lib";
import { zipSync } from "fflate";
import { pages } from "../core.js";

const MiB = 1024 ** 2;
const name = PDFName.of;
const letter = [612, 792],
  a4 = [595.28, 841.89];

function choose(doc, s) {
  if ((s || "").length > 4096) throw Error("Use a shorter page list.");
  const indices = pages(s || "", doc.getPageCount());
  if (indices.length > 1000) throw Error("Select up to 1,000 pages.");
  return indices;
}

async function copy(src, order) {
  if (!order.length) throw Error("Keep at least one page.");
  if (order.length > 1000) throw Error("Export up to 1,000 pages.");
  const dst = await PDFDocument.create();
  for (const p of await dst.copyPages(src, order)) dst.addPage(p);
  return dst;
}

function organize(src, { mode, range, copies }) {
  const all = src.getPageIndices();
  if (mode === "Reverse") return copy(src, all.reverse());
  if (mode === "Odd" || mode === "Even")
    return copy(
      src,
      all.filter((i) => i % 2 === Number(mode === "Even")),
    );
  if (!range.trim()) throw Error("Enter a page list.");
  const indices = choose(src, range);
  if (mode === "Reorder") return copy(src, indices);
  const picked = new Set(indices);
  if (mode === "Delete")
    return copy(
      src,
      all.filter((i) => !picked.has(i)),
    );
  return copy(
    src,
    all.flatMap((i) => (picked.has(i) ? Array(copies + 1).fill(i) : [i])),
  );
}

async function interleave([front, back], reverse) {
  if (front.getPageCount() + back.getPageCount() > 1000)
    throw Error("Combine up to 1,000 pages.");
  const doc = await PDFDocument.create();
  const a = await doc.copyPages(front, front.getPageIndices());
  const b = await doc.copyPages(back, back.getPageIndices());
  if (reverse) b.reverse();
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i]) doc.addPage(a[i]);
    if (b[i]) doc.addPage(b[i]);
  }
  return doc;
}

async function split(src, { groups, chunk }, check) {
  if (groups.length > 4096) throw Error("Use a shorter group list.");
  const sets = [];
  if (groups.trim()) {
    for (const g of groups.split("|")) {
      if (!g.trim()) throw Error("Enter pages in every group.");
      sets.push(choose(src, g));
    }
  } else {
    const order = src.getPageIndices();
    for (let i = 0; i < order.length; i += chunk)
      sets.push(order.slice(i, i + chunk));
  }
  if (sets.length > 150 || sets.reduce((n, a) => n + a.length, 0) > 1000)
    throw Error(
      "Use larger groups. Export up to 150 PDFs and 1,000 pages total.",
    );
  const archive = {};
  let bytes = 0;
  for (const [index, set] of sets.entries()) {
    check();
    const data = await (await copy(src, set)).save();
    bytes += data.byteLength;
    if (bytes > 80 * MiB) throw Error("ZIP exceeds 80 MiB. Try fewer groups.");
    archive["part-" + String(index + 1).padStart(3, "0") + ".pdf"] = data;
    if (index % 5 === 4) await new Promise((resolve) => setTimeout(resolve, 0));
  }
  return zipSync(archive, { level: 0 });
}

// Convert upright viewer coordinates (origin at bottom left) to PDF user space.
function frame(page) {
  const { x, y, width: w, height: h } = page.getCropBox();
  const r = ((page.getRotation().angle % 360) + 360) % 360;
  if (
    !(w > 0 && h > 0 && w <= 14400 && h <= 14400) ||
    r % 90 ||
    !Number.isFinite(r)
  )
    throw Error("Unsupported page dimensions or rotation.");
  function at(u, v) {
    const [dx, dy] = [
      [u, v],
      [w - v, u],
      [w - u, h - v],
      [v, h - u],
    ][r / 90];
    return { x: x + dx, y: y + dy };
  }
  return {
    r,
    at,
    width: r % 180 ? h : w,
    height: r % 180 ? w : h,
    box: { left: x, bottom: y, right: x + w, top: y + h },
  };
}

function crop(src, { range, top, left, bottom, right }) {
  for (const i of new Set(choose(src, range))) {
    const p = src.getPage(i),
      { at, width, height } = frame(p);
    if (left + right >= width || bottom + top >= height)
      throw Error("Crop leaves no visible area on page " + (i + 1) + ".");
    const a = at(left, bottom),
      b = at(width - right, height - top);
    p.setCropBox(
      Math.min(a.x, b.x),
      Math.min(a.y, b.y),
      Math.abs(a.x - b.x),
      Math.abs(a.y - b.y),
    );
  }
  return src;
}

function paper(o) {
  return o.paper === "Letter"
    ? letter
    : o.paper === "A4"
      ? a4
      : [o.width, o.height];
}

export function signatureOrder(count) {
  const total = Math.ceil(count / 4) * 4;
  const indices = [];
  for (let i = 0; i < total / 2; i += 2)
    indices.push(total - i - 1, i, i + 1, total - i - 2);
  return indices.map((i) => (i < count ? i : null));
}

async function impose(src, o, check) {
  const dest = await PDFDocument.create();
  const per = o.action === "booklet" ? 2 : o.per || 1;
  const cols = per === 1 ? 1 : per === 9 ? 3 : 2,
    rows = per / cols;
  const order =
    o.action === "booklet"
      ? signatureOrder(src.getPageCount())
      : src.getPageIndices();
  let sheet;
  for (const [i, n] of order.entries()) {
    check();
    const slot = i % per;
    if (!slot && o.paper !== "Original") {
      const size = paper(o);
      sheet = dest.addPage(per === 2 ? [size[1], size[0]] : size);
    }
    if (n === null) continue;
    const page = src.getPage(n),
      { r, box, width, height } = frame(page);
    if (o.paper === "Original")
      sheet = dest.addPage([width + 2 * o.margin, height + 2 * o.margin]);
    const w = (sheet.getWidth() - (cols + 1) * o.margin) / cols;
    const h = (sheet.getHeight() - (rows + 1) * o.margin) / rows;
    if (w <= 0 || h <= 0)
      throw Error("Reduce the margin or increase the paper size.");
    if (!page.node.Contents()) continue;
    const scale = Math.min(w / width, h / height);
    const x =
      o.margin + (slot % cols) * (w + o.margin) + (w - width * scale) / 2;
    const y =
      o.margin +
      (rows - 1 - Math.floor(slot / cols)) * (h + o.margin) +
      (h - height * scale) / 2;
    const embedded = await dest.embedPage(page, box);
    // drawPage rotates about the physical page's lower-left corner.
    sheet.drawPage(embedded, {
      x: x + ([180, 270].includes(r) ? width * scale : 0),
      y: y + ([90, 180].includes(r) ? height * scale : 0),
      xScale: scale,
      yScale: scale,
      rotate: degrees(-r),
    });
  }
  return dest;
}

async function stamp(src, o) {
  const font = await src.embedFont("Helvetica");
  const indices = [...new Set(choose(src, o.range))].sort((a, b) => a - b);
  const color = rgb(
    ...o.color
      .slice(1)
      .match(/../g)
      .map((s) => parseInt(s, 16) / 255),
  );
  if (!o.text.trim()) throw Error("Enter text to place on the page.");
  for (const [index, i] of indices.entries()) {
    const page = src.getPage(i),
      { at, r, width, height } = frame(page);
    const text = o.text
      .replaceAll("{page}", String(i + 1))
      .replaceAll("{total}", String(src.getPageCount()))
      .replaceAll("{n}", String(o.start + index).padStart(o.digits, "0"));
    const size = o.size;
    const length = font.widthOfTextAtSize(text, size);
    const mark = o.action === "watermark";
    const angle = mark ? o.angle : 0,
      rad = (angle * Math.PI) / 180;
    if (
      length * Math.cos(rad) + size * Math.abs(Math.sin(rad)) > width - 20 ||
      length * Math.abs(Math.sin(rad)) + size * Math.cos(rad) > height - 20
    )
      throw Error(
        "Text may clip on page " +
          (i + 1) +
          ". Reduce the size or shorten the label.",
      );
    const x = mark
      ? width / 2 - (length / 2) * Math.cos(rad) + size * 0.3 * Math.sin(rad)
      : o.align === "Left"
        ? 12
        : o.align === "Right"
          ? width - length - 12
          : (width - length) / 2;
    const y = mark
      ? height / 2 - (length / 2) * Math.sin(rad) - size * 0.3 * Math.cos(rad)
      : o.edge === "Header"
        ? height - size - 10
        : 10 + size * 0.25;
    page.drawText(text, {
      ...at(x, y),
      size,
      font,
      color,
      rotate: degrees(r + angle),
      opacity: mark ? o.opacity / 100 : 1,
    });
  }
  return src;
}

async function typeset(o) {
  if (!o.text.trim() || o.text.length > 100000)
    throw Error("Enter up to 100,000 characters.");
  const doc = await PDFDocument.create(),
    font = await doc.embedFont(o.font);
  const [width, height] = paper(o);
  let page,
    y = 0;
  const size = o.size,
    margin = 42,
    max = width - 2 * margin;
  function print(line) {
    if (y < margin) {
      if (doc.getPageCount() >= 250) throw Error("Limit text to 250 pages.");
      page = doc.addPage([width, height]);
      y = height - margin - size;
    }
    if (line) page.drawText(line, { x: margin, y, font, size });
    y -= size * 1.35;
  }
  for (const paragraph of o.text
    .replace(/\r\n?/g, "\n")
    .replaceAll("\t", "    ")
    .split("\n")) {
    let line = "",
      used = 0;
    for (const word of paragraph.match(/\S+|\s+/g) || []) {
      const length = font.widthOfTextAtSize(word, size);
      if (used && used + length > max) {
        print(line);
        line = "";
        used = 0;
        if (!word.trim()) continue;
      }
      if (length <= max) {
        line += word;
        used += length;
        continue;
      }
      for (const c of word) {
        const w = font.widthOfTextAtSize(c, size);
        if (used + w > max) {
          print(line);
          line = "";
          used = 0;
        }
        line += c;
        used += w;
      }
    }
    print(line);
  }
  return doc;
}

function inspect(doc, file) {
  const objects = doc.context.enumerateIndirectObjects();
  const lines = [
    file.name + " • " + file.size + " bytes",
    "PDF header " + doc.context.header.major + "." + doc.context.header.minor,
    doc.getPageCount() +
      " pages • " +
      objects.length +
      " parsed indirect objects",
  ];
  let streamBytes = 0,
    imageBytes = 0,
    images = 0,
    attachments = 0;
  const fonts = new Set(),
    spaces = new Set();
  const read = (obj, k) => obj?.lookup?.(name(k));
  const add = (set, val) => {
    if (val instanceof PDFName && set.size < 200)
      set.add(val.decodeText().slice(0, 100));
  };
  for (const [, obj] of objects) {
    const d = obj.dict?.lookup ? obj.dict : obj;
    if (!d?.keys || !d.lookup) continue;
    const length = obj.getContentsSize?.() || 0;
    streamBytes += length;
    if (read(d, "Subtype") === name("Image")) {
      images++;
      imageBytes += length;
    }
    if (read(d, "Type") === name("EmbeddedFile")) attachments++;
    add(fonts, read(d, "BaseFont"));
    const cs = read(d, "ColorSpace");
    if (Array.isArray(cs?.array)) add(spaces, cs.lookup(0));
    else add(spaces, cs);
    const palette = read(read(d, "Resources"), "ColorSpace");
    if (palette?.keys)
      for (const k of palette.keys()) {
        const v = palette.lookup(k);
        add(spaces, Array.isArray(v?.array) ? v.lookup(0) : v);
      }
  }
  lines.push(
    streamBytes +
      " stored stream bytes • " +
      images +
      " image objects (" +
      imageBytes +
      " bytes)",
    attachments + " embedded file streams",
    "Detected base fonts • " + ([...fonts].join(", ") || "none"),
    "Declared color spaces • " + ([...spaces].join(", ") || "none"),
    "Page • visible width × height in PDF units • rotation",
  );
  doc.getPages().forEach((p, i) => {
    const { width, height, r } = frame(p);
    lines.push(
      i +
        1 +
        " • " +
        width.toFixed(2) +
        " × " +
        height.toFixed(2) +
        " • " +
        r +
        "°",
    );
  });
  return lines.join("\n");
}

export async function produce(input, o, check = () => {}) {
  if (input.length > 20 || input.reduce((n, f) => n + f.size, 0) > 32 * MiB)
    throw Error("Choose up to 20 files and 32 MiB total.");
  if (o.action === "interleave" && input.length !== 2)
    throw Error("Choose exactly two PDFs.");
  const loaded = [];
  let count = 0;
  for (const file of input) {
    check();
    let doc;
    try {
      doc = await PDFDocument.load(await file.arrayBuffer(), {
        updateMetadata: false,
      });
    } catch {
      throw Error(
        "Choose a standard, unencrypted PDF. Could not open " + file.name + ".",
      );
    }
    check();
    count += doc.getPageCount();
    if (!doc.getPageCount() || count > 1000)
      throw Error("Choose PDFs with 1 to 1,000 pages total.");
    loaded.push(doc);
  }
  const [src] = loaded;
  let result;
  switch (o.action) {
    case "inspect":
      return (
        loaded.map((d, i) => inspect(d, input[i])).join("\n\n") +
        "\n\nTotal pages • " +
        count
      );
    case "split":
      return split(src, o, check);
    case "organize":
      result = await organize(src, o);
      break;
    case "interleave":
      result = await interleave(loaded, o.reverse);
      break;
    case "crop":
      result = crop(src, o);
      break;
    case "text":
      result = await typeset(o);
      break;
    case "stamp":
    case "watermark":
      result = await stamp(src, o);
      break;
    case "resize":
    case "booklet":
    case "nup":
      result = await impose(src, o, check);
      break;
    case "flatten": {
      const fields = src.catalog.lookup(name("AcroForm"));
      if (!fields || fields.has(name("XFA")))
        throw Error("Choose a PDF with standard form fields.");
      const form = src.getForm();
      if (!form.getFields().length) throw Error("No form fields found.");
      if (
        form
          .getFields()
          .some((f) => f.acroField.dict.lookup(name("FT")) === name("Sig"))
      )
        throw Error("Signature fields are unsupported.");
      form.flatten();
      if (form.getFields().length)
        throw Error("Some form fields could not be flattened.");
      // pdf-lib leaves an empty field tree. Removing it makes the copy
      // unambiguously static for viewers that check only for /AcroForm.
      src.catalog.delete(name("AcroForm"));
      result = src;
      break;
    }
    default:
      throw Error("Unknown PDF operation.");
  }
  check();
  return result.save();
}
