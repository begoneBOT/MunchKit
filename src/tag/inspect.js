import { imagePacket, kind, ascii, encode, decode } from "./images.js";
import { readXmp, writeXmp } from "./xmp.js";

const MiB = 1024 * 1024;
function text(value) {
  return (Array.isArray(value) ? value.join("; ") : String(value ?? ""))
    .replaceAll("\0", "")
    .slice(0, 16384);
}
function simplify(object) {
  const result = {};
  for (const [key, value] of Object.entries(object || {})) {
    if (
      value == null ||
      ArrayBuffer.isView(value) ||
      (typeof value === "object" &&
        !Array.isArray(value) &&
        !(value instanceof Date))
    )
      continue;
    result[key] = text(value);
  }
  return result;
}
async function readPdf(bytes) {
  const { PDFDocument, PDFName } = await import("../pdf-engine.js");
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const facts = { Pages: pdf.getPageCount() };
  for (const key of [
    "Title",
    "Author",
    "Subject",
    "Keywords",
    "Creator",
    "Producer",
    "CreationDate",
    "ModificationDate",
  ]) {
    try {
      const value = pdf["get" + key]();
      if (value) facts[key] = text(value);
    } catch {}
  }
  const entry = PDFName.of("Metadata");
  const raw = pdf.catalog.lookup(entry);
  const fields = {
    title: facts.Title,
    author: facts.Author,
    description: facts.Subject,
    keywords: facts.Keywords,
  };
  const data = { facts, fields };
  if (
    pdf.catalog.has(PDFName.of("Perms")) ||
    pdf.catalog.has(PDFName.of("AcroForm"))
  )
    return {
      ...data,
      reason: "Forms and potentially signed documents use a sidecar.",
    };
  if (
    raw &&
    (raw.dict?.has(PDFName.of("Filter")) ||
      !raw.contents ||
      raw.contents.length > MiB)
  )
    return {
      ...data,
      reason: "Complex PDF metadata detected. Use the sidecar.",
    };
  return {
    ...data,
    packet: raw ? decode(raw.contents) : "",
    async write(xml, values) {
      // Reload from the original for every export so resetting a field is lossless.
      const copy = await PDFDocument.load(bytes, { updateMetadata: false });
      if ("title" in values) copy.setTitle(values.title);
      if ("author" in values) copy.setAuthor(values.author);
      if ("description" in values) copy.setSubject(values.description);
      if ("keywords" in values) copy.setKeywords([values.keywords]);
      const stream = copy.context.stream(encode(xml), {
        Type: "Metadata",
        Subtype: "XML",
      });
      copy.catalog.set(entry, copy.context.register(stream));
      return copy.save({ updateFieldAppearances: false });
    },
  };
}

// Inspect just the core properties of an Office ZIP. Never inflate a document,
// macro or image. Bound the decompressed metadata independently of the header.
async function office(b) {
  const view = new DataView(b.buffer, b.byteOffset, b.length);
  const u = (p) => view.getUint32(p, true),
    s = (p) => view.getUint16(p, true);
  let end = b.length - 22;
  while (end >= 0 && end >= b.length - 65557 && u(end) !== 0x06054b50) end--;
  if (end < 0 || u(end) !== 0x06054b50) return {};
  let pos = u(end + 16);
  for (let i = 0; i < Math.min(10000, s(end + 10)); i++) {
    if (u(pos) !== 0x02014b50) break;
    const len = s(pos + 28),
      next = pos + 46 + len + s(pos + 30) + s(pos + 32);
    if (len === 17 && ascii(b, pos + 46, len) === "docProps/core.xml") {
      const offset = u(pos + 42),
        size = u(pos + 20);
      if (
        size > MiB ||
        u(pos + 24) > MiB ||
        s(pos + 8) & 1 ||
        u(offset) !== 0x04034b50
      )
        return {};
      const start = offset + 30 + s(offset + 26) + s(offset + 28);
      let bytes = b.subarray(start, start + size);
      if (s(pos + 10) === 8) {
        const reader = new Blob([bytes])
          .stream()
          .pipeThrough(new DecompressionStream("deflate-raw"))
          .getReader();
        const parts = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if ((total += value.length) > MiB) {
            await reader.cancel();
            return {};
          }
          parts.push(value);
        }
        bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
      } else if (s(pos + 10) !== 0) return {};
      const source = decode(bytes);
      if (/<!DOCTYPE|<!ENTITY/i.test(source)) return {};
      const xml = new DOMParser().parseFromString(source, "application/xml");
      if (xml.documentElement.localName !== "coreProperties") return {};
      const facts = Object.fromEntries(
        Array.from(xml.documentElement.children, (n) => [
          n.localName,
          text(n.textContent),
        ]),
      );
      return {
        facts,
        fields: {
          title: facts.title,
          author: facts.creator,
          description: facts.description,
          keywords: facts.keywords,
        },
      };
    }
    pos = next;
  }
  return {};
}
function mp3(b) {
  const facts = {};
  const frameKeys = {
    TIT2: "Title",
    TPE1: "Artist",
    TALB: "Album",
    TCOP: "Copyright",
    TDRC: "Recorded",
    TCON: "Genre",
    TCOM: "Composer",
  };
  if (![3, 4].includes(b[3]) || b[5] & 0xc0) return {};
  const size = (p, sync) =>
    b.subarray(p, p + 4).reduce((n, c) => n * (sync ? 128 : 256) + c, 0);
  const end = Math.min(10 + size(6, true), b.length);
  for (let p = 10; p + 10 < end;) {
    const label = frameKeys[ascii(b, p, 4)],
      n = size(p + 4, b[3] === 4);
    if (!n || p + 10 + n > end) break;
    if (label && n < 65536 && !b[p + 9]) {
      const charset = ["latin1", "utf-16le", "utf-16be", "utf-8"][b[p + 10]];
      if (charset)
        facts[label] = text(
          new TextDecoder(charset).decode(b.subarray(p + 11, p + 10 + n)),
        );
    }
    p += 10 + n;
  }
  return {
    facts,
    fields: {
      title: facts.Title,
      author: facts.Artist,
      notice: facts.Copyright,
    },
  };
}

async function photoInfo(bytes) {
  const { parse } = await import("exifr");
  const tags = await parse(bytes, {
    mergeOutput: false,
    iptc: true,
    ihdr: true,
    jfif: true,
    chunked: false,
    reviveValues: false,
  });
  const camera = { ...simplify(tags?.ifd0), ...simplify(tags?.exif) };
  const iptc = simplify(tags?.iptc);
  return { camera, gps: simplify(tags?.gps), iptc };
}
export async function inspect(file) {
  const fileInfo = {
    Name: file.name,
    Bytes: file.size,
    Type: file.type || "Unspecified",
    Modified: file.lastModified
      ? new Date(file.lastModified).toISOString()
      : "Unavailable",
  };
  const large = file.size > 120 * MiB;
  const b = new Uint8Array(
    await (large ? file.slice(0, 65536) : file).arrayBuffer(),
  );
  const format = kind(b) || (/\.xmp$/i.test(file.name) ? "XMP" : "Other");
  let report = {};
  try {
    if (large)
      report.reason = "Above 120 MiB. File information and sidecar only.";
    else if (["PNG", "WebP", "JPEG"].includes(format)) report = imagePacket(b);
    else if (format === "PDF") report = await readPdf(b);
    else if (format === "ZIP container") report = await office(b);
    else if (format === "MP3") report = mp3(b);
    else if (format === "XMP" && b.length <= MiB)
      report = { packet: decode(b), write: encode };
  } catch {
    report.reason =
      "Unable to safely rewrite this file. Use a separate sidecar.";
  }
  const details = {
    File: { ...fileInfo, Format: format },
    Embedded: report.facts || {},
  };
  let fields = { ...report.fields };
  if (
    !large &&
    ["PNG", "JPEG", "WebP", "TIFF", "HEIF / AVIF"].includes(format)
  ) {
    try {
      const { camera, gps, iptc } = await photoInfo(b);
      Object.assign(details, { Camera: camera, GPS: gps, IPTC: iptc });
      fields = {
        title: iptc.ObjectName || details.Embedded["PNG Title"],
        author: iptc.Byline || camera.Artist || details.Embedded["PNG Author"],
        role: iptc.BylineTitle,
        writer: iptc.Writer,
        keywords: iptc.Keywords,
        description:
          iptc.Caption ||
          camera.ImageDescription ||
          details.Embedded["PNG Description"],
        notice:
          iptc.CopyrightNotice ||
          camera.Copyright ||
          details.Embedded["PNG Copyright"],
        credit: iptc.Credit,
        city: iptc.City,
        region: iptc.State,
        country: iptc.Country,
        source: iptc.Source,
      };
    } catch {}
  }
  let packet = report.packet || "";
  let existing = {};
  if (packet) {
    try {
      existing = readXmp(packet);
      details.XMP = existing;
    } catch {
      report.write = null;
      report.reason =
        "Existing XMP cannot be safely merged. Use a separate sidecar.";
      packet = "";
    }
  }
  for (const [k, v] of Object.entries({ ...fields, ...existing }))
    fields[k] = text(v);
  const allow = !!report.write;
  return {
    format,
    details,
    fields,
    original: report.packet || "",
    allow,
    reason:
      report.reason ||
      (!allow ? "This format supports a separate XMP file here." : ""),
    async exportFile(edits, sidecar) {
      const changed = Object.fromEntries(
        Object.entries(edits)
          .filter(([k, v]) => v.trim() !== (fields[k] || "").trim())
          .map(([k, v]) => [k, v.trim()]),
      );
      const values = sidecar
        ? {
            ...Object.fromEntries(
              Object.entries(fields).filter(
                ([key, v]) => v && !Object.hasOwn(existing, key),
              ),
            ),
            ...changed,
          }
        : changed;
      if (!Object.keys(changed).length && !sidecar)
        throw Error("Edit at least one field before downloading a copy.");
      if (!allow && !sidecar) throw Error("Use a separate XMP file.");
      const xml = writeXmp(packet, values);
      if (sidecar) return encode(xml);
      const out = await report.write(xml, values);
      const check =
        format === "PDF"
          ? (await readPdf(out)).packet
          : format === "XMP"
            ? decode(out)
            : imagePacket(out).packet;
      if (check !== xml)
        throw Error("Metadata verification failed. Try a sidecar.");
      return out;
    },
  };
}
