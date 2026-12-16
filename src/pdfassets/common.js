import { PDFDocument, PDFName, PDFArray } from "pdf-lib";
export const name = PDFName.of;
export const read = (dict, key) => dict?.lookup?.(name(key));
export const numeric = (dict, key) => read(dict, key)?.asNumber?.();
export const MiB = 1024 ** 2;
export function assert(ok, why) {
  if (!ok) throw Error(why);
}
export async function load(bytes, edit = false) {
  assert(
    bytes.length > 0 && bytes.length <= 16 * MiB,
    "Use a PDF up to 16 MiB.",
  );
  let doc;
  try {
    doc = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    });
  } catch {
    throw Error("Choose a standard, unencrypted PDF.");
  }
  if (edit)
    assert(
      !doc.catalog.has(name("Perms")),
      "Choose an unsigned PDF without document restrictions.",
    );
  return doc;
}
export function filter(dict) {
  const f = read(dict, "Filter");
  if (!f) return "Raw";
  if (f instanceof PDFArray)
    return f.size() === 1
      ? f.lookup(0)?.decodeText?.() || "Unknown"
      : "Multiple filters";
  return f.decodeText?.() || "Unknown";
}
export async function boundedBytes(stream, limit) {
  const kind = filter(stream.dict);
  if (kind === "Raw") {
    assert(stream.contents.length <= limit, "Unexpected stream length.");
    return stream.contents;
  }
  assert(
    kind === "FlateDecode" || kind === "Fl",
    "Unsupported compression (" + kind + ").",
  );
  assert(
    typeof DecompressionStream !== "undefined",
    "Update your browser to decode compressed streams.",
  );
  const reader = new Blob([stream.contents])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  const out = new Uint8Array(limit);
  let n = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (n + value.length > limit) {
        await reader.cancel();
        throw Error();
      }
      out.set(value, n);
      n += value.length;
    }
  } catch {
    throw Error("Damaged or oversized compressed stream.");
  }
  return out.subarray(0, n);
}
