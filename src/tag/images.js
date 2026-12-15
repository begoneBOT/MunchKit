export const encode = (s) => new TextEncoder().encode(s);
export const decode = (bytes) =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes);
export const ascii = (bytes, p, n) =>
  String.fromCharCode(...bytes.subarray(p, p + n));
function check(value, message = "Invalid or incomplete image structure.") {
  if (!value) throw Error(message);
}
function join(...parts) {
  const result = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let pos = 0;
  for (const part of parts) {
    result.set(part, pos);
    pos += part.length;
  }
  return result;
}
function u32(n, little = false) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, n, little);
  return b;
}
const crcTable = Uint32Array.from({ length: 256 }, (_, v) => {
  for (let j = 0; j < 8; j++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  return v;
});
function crc(b) {
  let c = -1;
  for (const v of b) c = (c >>> 8) ^ crcTable[(v ^ c) & 255];
  return (c ^ -1) >>> 0;
}
export function kind(b) {
  const start = ascii(b, 0, 12);
  if (start.startsWith("\x89PNG\r\n\x1a\n")) return "PNG";
  if (start.startsWith("\xff\xd8\xff")) return "JPEG";
  if (start.startsWith("RIFF") && start.slice(8) === "WEBP") return "WebP";
  if (start.startsWith("%PDF-")) return "PDF";
  if (start.startsWith("II*\x00") || start.startsWith("MM\x00*")) return "TIFF";
  if (start.startsWith("GIF8")) return "GIF";
  if (start.slice(4, 8) === "ftyp")
    return /avif|avis|hei[cf]|mif1|heix/.test(start.slice(8))
      ? "HEIF / AVIF"
      : "MP4 / MOV";
  if (start.startsWith("ID3")) return "MP3";
  if (start.startsWith("PK\x03\x04")) return "ZIP container";
  return "";
}
const jpegPrefix = "http://ns.adobe.com/xap/1.0/\0",
  pngPrefix = "XML:com.adobe.xmp\0";
export function imagePacket(b) {
  const type = kind(b);
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u = (p, little = false) => view.getUint32(p, little);
  let packet = "",
    from,
    to,
    insert,
    count = 0;
  const facts = {};
  function record(start, end, data) {
    check(
      from === undefined,
      "Multiple XMP packets. Use a sidecar to keep them intact.",
    );
    check(data.length <= 2 ** 20, "XMP is over 1 MiB.");
    packet = decode(data);
    from = start;
    to = end;
  }
  function splice(chunk) {
    return join(b.subarray(0, from ?? insert), chunk, b.subarray(to ?? insert));
  }
  if (type === "JPEG") {
    let p = 2;
    insert = 2;
    while (p < b.length) {
      check(++count <= 10000 && b[p] === 255);
      while (b[p + 1] === 255) p++;
      const tag = b[p + 1],
        length = view.getUint16(p + 2),
        end = p + 2 + length;
      check(length >= 2 && end <= b.length);
      if (tag === 0xda) break;
      if (tag === 0xe0 || tag === 0xe1) insert = end;
      if (tag === 0xe1 && ascii(b, p + 4, jpegPrefix.length) === jpegPrefix)
        record(p, end, b.subarray(p + 4 + jpegPrefix.length, end));
      if (
        tag === 0xe1 &&
        ascii(b, p + 4, 35).startsWith("http://ns.adobe.com/xmp/extension/")
      )
        throw Error("Extended XMP detected.");
      if (tag === 0xe2 && ascii(b, p + 4, 4) === "MPF\0")
        throw Error("Multi-picture JPEG detected.");
      if (tag === 0xeb && ascii(b, p + 4, 2) === "JP")
        throw Error("JPEG contains a JUMBF record.");
      if ([192, 193, 194, 195, 201, 202].includes(tag)) {
        facts.Height = view.getUint16(p + 5);
        facts.Width = view.getUint16(p + 7);
      }
      p = end;
    }
    check(
      facts.Width &&
        facts.Height &&
        b[p + 1] === 0xda &&
        b[b.length - 2] === 255 &&
        b[b.length - 1] === 217,
    );
    return {
      packet,
      facts,
      write(xml) {
        const data = encode(jpegPrefix + xml),
          n = data.length + 2;
        check(
          n <= 65535,
          "JPEG metadata is too large. Download the XMP sidecar instead.",
        );
        return splice(join(Uint8Array.of(255, 225, n >>> 8, n & 255), data));
      },
    };
  }
  if (type === "PNG") {
    let p = 8,
      endSeen = false;
    while (p + 12 <= b.length) {
      const n = u(p),
        tag = ascii(b, p + 4, 4),
        data = p + 8,
        end = data + n + 4;
      check(++count <= 100000 && end <= b.length);
      check(u(end - 4) === crc(b.subarray(p + 4, end - 4)));
      if (p === 8) {
        check(tag === "IHDR" && n === 13);
        facts.Width = u(data);
        facts.Height = u(data + 4);
      }
      if (tag === "caBX")
        throw Error("PNG contains a content credentials record.");
      if (tag === "IDAT") insert ??= p;
      if (["iTXt", "tEXt", "zTXt"].includes(tag)) {
        const header = ascii(b, data, Math.min(n, 80)),
          key = header.split("\0")[0];
        if (header.startsWith(pngPrefix)) {
          check(
            tag === "iTXt" && n >= 22 && ascii(b, data + 18, 4) === "\0\0\0\0",
            "Unsupported compressed or localized XMP.",
          );
          record(p, end, b.subarray(data + 22, end - 4));
        } else if (n < 65536 && tag === "tEXt" && key.length < 80) {
          facts["PNG " + key] = ascii(
            b,
            data + key.length + 1,
            n - key.length - 1,
          );
        }
      }
      p = end;
      if (tag === "IEND") {
        check(n === 0);
        endSeen = true;
        break;
      }
    }
    check(insert && endSeen && p === b.length && facts.Width && facts.Height);
    return {
      packet,
      facts,
      write(xml) {
        const block = encode("iTXt" + pngPrefix + "\0\0\0\0" + xml);
        return splice(join(u32(block.length - 4), block, u32(crc(block))));
      },
    };
  }
  check(type === "WebP" && u(4, true) + 8 === b.length);
  let p = 12,
    extended = false,
    flags = 0,
    image = false;
  const triple = (pos) => b[pos] | (b[pos + 1] << 8) | (b[pos + 2] << 16);
  while (p + 8 <= b.length) {
    const tag = ascii(b, p, 4),
      n = u(p + 4, true),
      data = p + 8,
      end = data + n + (n % 2);
    check(++count <= 100000 && end <= b.length);
    if (tag === "VP8X") {
      check(p === 12 && n === 10);
      extended = true;
      facts.Width = 1 + triple(data + 4);
      facts.Height = 1 + triple(data + 7);
    } else if (tag === "XMP ") record(p, end, b.subarray(data, data + n));
    else if (tag === "VP8 " || tag === "VP8L" || tag === "ANMF") {
      image = true;
      if (!extended) {
        check(p === 12 && end === b.length);
        if (tag === "VP8L") {
          check(n >= 5 && b[data] === 47);
          const bits = u(data + 1, true);
          facts.Width = 1 + (bits & 16383);
          facts.Height = 1 + ((bits >>> 14) & 16383);
          if (bits & (1 << 28)) flags |= 16;
        } else {
          check(
            tag === "VP8 " &&
              n >= 10 &&
              ascii(b, data + 3, 3) === "\x9d\x01\x2a",
          );
          facts.Width = view.getUint16(data + 6, true) & 16383;
          facts.Height = view.getUint16(data + 8, true) & 16383;
        }
      }
    }
    p = end;
  }
  check(image && facts.Width && facts.Height && p === b.length);
  insert = p;
  return {
    packet,
    facts,
    write(xml) {
      const data = encode(xml);
      let out = splice(
        join(
          encode("XMP "),
          u32(data.length, true),
          data,
          new Uint8Array(data.length % 2),
        ),
      );
      if (!extended)
        out = join(
          out.subarray(0, 12),
          encode("VP8X"),
          u32(10, true),
          u32(flags, true),
          u32(facts.Width - 1, true).subarray(0, 3),
          u32(facts.Height - 1, true).subarray(0, 3),
          out.subarray(12),
        );
      out[20] |= 4;
      out.set(u32(out.length - 8, true), 4);
      return out;
    },
  };
}
