import { PDFHexString, PDFString, PDFRef } from "pdf-lib";
import { readXmp, writeXmp } from "../tag/xmp.js";
import { load, read, name, assert, boundedBytes, MiB } from "./common.js";
const xmp = "http://ns.adobe.com/xap/1.0/",
  pdf = "http://ns.adobe.com/pdf/1.3/",
  rdf = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const shared = new Map([
  ["Title", "title"],
  ["Author", "author"],
  ["Subject", "description"],
  ["Keywords", "keywords"],
]);
const scalar = new Map([
  ["Creator", [xmp, "xmp", "CreatorTool"]],
  ["Producer", [pdf, "pdf", "Producer"]],
  ["CreationDate", [xmp, "xmp", "CreateDate"]],
  ["ModDate", [xmp, "xmp", "ModifyDate"]],
  ["Keywords", [pdf, "pdf", "Keywords"]],
]);
export const standard = new Map([
  ["Title", "Title"],
  ["Author", "Author"],
  ["Subject", "Subject"],
  ["Keywords", "Keywords"],
  ["Creator", "Creator application"],
  ["Producer", "PDF producer"],
  ["CreationDate", "Created (UTC)"],
  ["ModDate", "Modified (UTC)"],
]);
const dateField = (k) => k === "CreationDate" || k === "ModDate";
const asUTC = (date) => date.toISOString().replace(/\.\d{3}Z$/, "Z");

function packet(source) {
  const parsed = new DOMParser().parseFromString(source, "application/xml");
  const descriptions = [
    ...parsed.getElementsByTagNameNS(rdf, "Description"),
  ].filter(
    (d) =>
      d.parentElement?.namespaceURI === rdf &&
      d.parentElement.localName === "RDF" &&
      !d.getAttributeNS(rdf, "about"),
  );
  assert(descriptions.length, "Unsupported XMP structure.");
  function matches(ns, local) {
    return descriptions
      .flatMap((d) => [
        d.getAttributeNodeNS(ns, local),
        ...[...d.children].filter(
          (el) => el.namespaceURI === ns && el.localName === local,
        ),
      ])
      .filter(Boolean);
  }
  const values = new Map();
  for (const [key, [ns, , local]] of scalar) {
    const first = matches(ns, local)[0];
    if (first) values.set(key, first.textContent);
  }
  function update(changes) {
    for (const [key, value] of changes) {
      if (!scalar.has(key)) continue;
      const [ns, group, local] = scalar.get(key);
      for (const old of matches(ns, local)) {
        if (old.ownerElement) old.ownerElement.removeAttributeNode(old);
        else old.remove();
      }
      if (!value) continue;
      const el = parsed.createElementNS(ns, group + ":" + local);
      el.textContent = value;
      descriptions[0].appendChild(el);
    }
    const result = new XMLSerializer().serializeToString(parsed);
    readXmp(result);
    return result;
  }
  return { values, update };
}

export async function properties(bytes) {
  const doc = await load(bytes, true);
  const info = doc.getInfoDict();
  const original = read(doc.catalog, "Metadata");
  if (original)
    assert(
      original.contents && !read(original.dict, "DecodeParms"),
      "Unsupported XMP encoding.",
    );
  const xml = original
    ? new TextDecoder("utf-8", { fatal: true }).decode(
        await boundedBytes(original, MiB),
      )
    : "";
  const tags = xml ? readXmp(xml) : {},
    extra = xml ? packet(xml).values : new Map();
  const fields = new Map(standard);
  const custom = new Map();
  for (const key of info.keys()) {
    const label = key.decodeText();
    const raw = info.lookup(key);
    if (
      !standard.has(label) &&
      label !== "Trapped" &&
      (raw instanceof PDFString || raw instanceof PDFHexString)
    ) {
      assert(
        custom.size < 64 && label.length <= 128,
        "Too many custom properties or an oversized key.",
      );
      fields.set(label, "Custom • " + label);
      custom.set(label, key);
    }
  }
  const values = new Map();
  for (const key of fields.keys()) {
    const raw = info.lookup(custom.get(key) || name(key));
    const mapped = shared.has(key) ? tags[shared.get(key)] : undefined;
    let value = raw?.decodeText?.() ?? mapped ?? extra.get(key) ?? "";
    if (dateField(key) && value) {
      try {
        value = asUTC(raw ? raw.decodeDate() : new Date(value));
      } catch {}
    }
    assert(
      value.length <= 16384,
      "A metadata value exceeds 16,384 characters.",
    );
    values.set(key, value);
  }
  async function save(edits) {
    // Always reload the original to keep repeated exports independent.
    const copy = await load(bytes, true),
      dictionary = copy.getInfoDict();
    const changes = new Map(),
      tagChanges = {};
    let count = 0;
    for (const [key, source] of edits) {
      assert(fields.has(key), "Choose an existing property.");
      if (values.get(key) === source) continue;
      const value = source.trim(),
        field = custom.get(key) || name(key);
      assert(
        value.length <= 16384 &&
          !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(value),
        "Invalid or oversized property.",
      );
      if (!value) dictionary.delete(field);
      else if (dateField(key)) {
        const date = new Date(value);
        assert(
          Number.isFinite(+date) && asUTC(date) === value,
          "Enter a UTC date like 2026-05-18T13:30:00Z.",
        );
        dictionary.set(field, PDFString.fromDate(date));
      } else dictionary.set(field, PDFHexString.fromText(value));
      if (standard.has(key)) changes.set(key, value);
      if (shared.has(key)) tagChanges[shared.get(key)] = value;
      count++;
    }
    assert(count, "Edit at least one property.");
    if (changes.size) {
      const updated = packet(writeXmp(xml, tagChanges)).update(changes);
      const data = new TextEncoder().encode(updated);
      assert(data.length <= MiB, "The updated XMP packet exceeds 1 MiB.");
      const stream = copy.context.stream(data, {
        Type: "Metadata",
        Subtype: "XML",
      });
      const old = copy.catalog.get(name("Metadata"));
      if (old instanceof PDFRef) copy.context.assign(old, stream);
      else copy.catalog.set(name("Metadata"), copy.context.register(stream));
    }
    return copy.save({ updateFieldAppearances: false });
  }
  return { fields, values, save };
}
