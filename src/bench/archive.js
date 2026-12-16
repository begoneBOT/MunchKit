import { unutf8 } from "./crypto.js";
const MB = 1024 * 1024;
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  let s = i;
  for (let j = 0; j < 8; j++) s = (s >>> 1) ^ (s & 1 ? 0xedb88320 : 0);
  return s;
});
export function crc32(bytes) {
  let crc = -1;
  for (const b of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255];
  return (crc ^ -1) >>> 0;
}
function ensure(ok, msg = "Invalid ZIP structure.") {
  if (!ok) throw Error(msg);
}
export function readArchive(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u = (p) => view.getUint32(p, true),
    s = (p) => view.getUint16(p, true);
  let end = bytes.length - 22;
  const min = Math.max(0, end - 65535);
  while (
    end >= min &&
    (u(end) !== 0x06054b50 || end + 22 + s(end + 20) !== bytes.length)
  )
    end--;
  ensure(end >= min, "Choose a complete ZIP file.");
  ensure(
    !s(end + 4) && !s(end + 6) && s(end + 8) === s(end + 10),
    "Split archives are unsupported.",
  );
  const count = s(end + 10),
    start = u(end + 16);
  ensure(
    count <= 3000 && start + u(end + 12) === end,
    "Use a standard archive with up to 3,000 entries.",
  );
  const entries = new Map(),
    names = new Set();
  let p = start;
  for (let i = 0; i < count; i++) {
    ensure(p + 46 <= end && u(p) === 0x02014b50);
    const flags = s(p + 8),
      method = s(p + 10),
      crc = u(p + 16),
      packed = u(p + 20),
      size = u(p + 24),
      len = s(p + 28),
      local = u(p + 42);
    ensure(!(flags & 1), "Encrypted ZIP entries are unsupported.");
    ensure(
      local + 30 <= start &&
        u(local) === 0x04034b50 &&
        s(local + 8) === method &&
        // Streaming writers may only set the data descriptor bit locally.
        ((s(local + 6) ^ flags) & ~8) === 0,
    );
    const data = local + 30 + s(local + 26) + s(local + 28);
    ensure(data + packed <= start && p + 46 + len <= end);
    const raw = bytes.subarray(p + 46, p + 46 + len);
    let name;
    try {
      name = unutf8(raw);
    } catch {
      throw Error("Use a ZIP with UTF-8 filenames.");
    }
    ensure(
      len &&
        len <= 4096 &&
        s(local + 26) === len &&
        raw.every((b, k) => b === bytes[local + 30 + k]),
    );
    ensure(
      !name.startsWith("/") &&
        !/[\\:\u0000-\u001f]/.test(name) &&
        !name.split("/").includes(".."),
      "Unsupported ZIP path.",
    );
    const id = name.normalize("NFC");
    ensure(!names.has(id), "Duplicate names in archive.");
    names.add(id);
    if (!name.endsWith("/"))
      entries.set(name, { name, method, size, packed, data, crc });
    p += 46 + len + s(p + 30) + s(p + 32);
  }
  ensure(p === end);
  async function extract(name, limit = 64 * MB) {
    const entry = entries.get(name);
    ensure(entry, "ZIP entry missing.");
    const { method, size, packed, data, crc } = entry;
    ensure(size <= limit, "Entry is too large to extract.");
    const part = bytes.subarray(data, data + packed);
    let result;
    if (method === 0) {
      ensure(size === packed);
      result = part;
    } else {
      ensure(
        method === 8,
        "Only stored and deflated ZIP entries are supported.",
      );
      ensure(
        typeof DecompressionStream !== "undefined",
        "Update your browser to extract compressed data.",
      );
      const stream = new Blob([part])
        .stream()
        .pipeThrough(new DecompressionStream("deflate-raw"))
        .getReader();
      result = new Uint8Array(size);
      let n = 0;
      while (true) {
        const { value, done } = await stream.read();
        if (done) break;
        if (n + value.length > size) {
          await stream.cancel();
          throw Error("Invalid expanded size.");
        }
        result.set(value, n);
        n += value.length;
      }
      ensure(n === size);
    }
    ensure(crc32(result) === crc, "Damaged ZIP entry. Checksum mismatch.");
    return result;
  }
  return { entries, extract };
}
