// Read only the two root streams required for text. Layout references:
// [MS-CFB] §§2.2–2.6 and [MS-DOC] §§2.3.1, 2.5, 2.8.35, 2.9.73.
const FREE = 0xffffffff,
  END = 0xfffffffe,
  FAT = 0xfffffffd,
  DIFAT = 0xfffffffc;
const LIMIT = 16 * 1024 ** 2;
function check(
  condition,
  message = "Damaged or unsupported Word 97–2003 document.",
) {
  if (!condition) throw Error(message);
}
function view(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { u16: (i) => v.getUint16(i, true), u32: (i) => v.getUint32(i, true) };
}

function compound(bytes) {
  check(bytes.length <= LIMIT, "Choose a DOC up to 16 MiB.");
  check(
    bytes.length >= 512 &&
      [208, 207, 17, 224, 161, 177, 26, 225].every((b, i) => bytes[i] === b),
    "Choose a binary Word 97–2003 DOC. RTF, HTML and renamed files are unsupported.",
  );
  const { u16, u32 } = view(bytes);
  const version = u16(26),
    shift = u16(30);
  check(
    ((version === 3 && shift === 9) || (version === 4 && shift === 12)) &&
      u16(28) === 65534 &&
      u16(32) === 6 &&
      u32(56) === 4096,
  );
  const size = 2 ** shift,
    total = bytes.length / size - 1,
    per = size / 4;
  check(Number.isInteger(total) && total > 0);
  const used = new Set();
  function sector(id) {
    check(id < total && !used.has(id));
    used.add(id);
    return bytes.subarray((id + 1) * size, (id + 2) * size);
  }
  const fatCount = u32(44),
    difatCount = u32(72);
  check(
    fatCount > 0 &&
      fatCount <= total &&
      fatCount * per >= total &&
      difatCount <= total,
  );
  const fatIds = [],
    difatIds = [];
  function collect(get, slots) {
    for (let i = 0; i < slots; i++) {
      const id = get(i * 4);
      if (fatIds.length < fatCount) {
        check(id < total);
        fatIds.push(id);
      } else check(id === FREE);
    }
  }
  collect((i) => u32(76 + i), 109);
  let next = u32(68);
  for (let i = 0; i < difatCount; i++) {
    difatIds.push(next);
    const page = view(sector(next));
    collect(page.u32, per - 1);
    next = page.u32(size - 4);
  }
  check(next === END && fatIds.length === fatCount);
  const fat = fatIds.map((id) => view(sector(id)));
  const link = (id) => fat[Math.floor(id / per)].u32((id % per) * 4);
  // macOS textutil writes a chain linking the reserved FAT pages in order.
  // sector() has already claimed every FAT page, preventing reuse as data.
  check(
    fatIds.every((id) => link(id) === FAT) ||
      fatIds.every((id, i) => link(id) === (fatIds[i + 1] ?? END)),
  );
  for (const id of difatIds) check(link(id) === DIFAT);

  // Each physical sector may be used at most once. Reject repeated links,
  // overlaps and chains that outlive their declared stream lengths.
  function read(id, length, directory = false) {
    check(length <= bytes.length);
    const parts = [];
    while (id !== END) {
      check(parts.length * size < length);
      parts.push(sector(id));
      id = link(id);
    }
    if (directory && version === 3) length = parts.length * size;
    check(parts.length === Math.ceil(length / size));
    const out = new Uint8Array(length);
    parts.forEach((part, i) =>
      out.set(part.subarray(0, length - i * size), i * size),
    );
    return out;
  }
  const directoryLength =
    version === 3 ? Math.min(4096 * 128, bytes.length) : u32(40) * size;
  check(directoryLength <= 4096 * 128);
  const directory = read(u32(48), directoryLength, true),
    dir = view(directory);
  const decoder = new TextDecoder("utf-16le", { fatal: true, ignoreBOM: true });
  function entry(id) {
    const p = id * 128;
    check(p + 128 <= directory.length);
    const type = directory[p + 66],
      length = dir.u16(p + 64);
    check(
      length >= 4 &&
        length <= 64 &&
        length % 2 === 0 &&
        dir.u16(p + length - 2) === 0,
    );
    const name = decoder
      .decode(directory.subarray(p, p + length - 2))
      .toLowerCase();
    check(!name.includes("\0"));
    check(
      !/^(?:macros|vba|_vba_project(?:_cur)?|projectwm)$/.test(name),
      "Macro-bearing DOC files are unsupported.",
    );
    check(
      !["encryptioninfo", "encryptedpackage"].includes(name),
      "Encrypted Word files are unsupported.",
    );
    check(version === 3 || dir.u32(p + 124) === 0);
    return {
      type,
      name,
      left: dir.u32(p + 68),
      right: dir.u32(p + 72),
      child: dir.u32(p + 76),
      start: dir.u32(p + 116),
      length: dir.u32(p + 120),
    };
  }
  const root = entry(0);
  check(root.type === 5 && root.name === "root entry");
  const entries = new Map(),
    seen = new Set([0]),
    pending = [root.child];
  while (pending.length) {
    const id = pending.pop();
    if (id === FREE) continue;
    check(!seen.has(id));
    seen.add(id);
    const item = entry(id);
    check((item.type === 1 || item.type === 2) && !entries.has(item.name));
    entries.set(item.name, item);
    // Never descend into embedded objects, other storages or linked content.
    pending.push(item.left, item.right);
  }
  let miniFat, mini;
  const miniSeen = new Set();
  return function stream(name) {
    const item = entries.get(name);
    check(item?.type === 2 && item.length > 0);
    if (item.length >= 4096) return read(item.start, item.length);
    if (!miniFat) {
      miniFat = read(u32(60), u32(64) * size);
      mini = read(root.start, root.length);
    }
    const table = view(miniFat),
      out = new Uint8Array(item.length);
    let id = item.start;
    for (let i = 0; i < item.length; i += 64) {
      check(
        !miniSeen.has(id) &&
          (id + 1) * 64 <= mini.length &&
          (id + 1) * 4 <= miniFat.length,
      );
      miniSeen.add(id);
      out.set(
        mini.subarray(id * 64, id * 64 + Math.min(64, item.length - i)),
        i,
      );
      id = table.u32(id * 4);
    }
    check(id === END);
    return out;
  };
}

// MS-DOC FcCompressed is a byte-to-Unicode mapping with explicit exceptions.
// Preserve all other bytes as their code points, independent of the OS locale.
const remap = Uint16Array.from({ length: 256 }, (_, i) => i);
for (const [at, chars] of [
  [0x82, "‚ƒ„…†‡ˆ‰Š‹Œ"],
  [0x91, "‘’“”•–—˜™š›œ"],
  [0x9f, "Ÿ"],
]) {
  for (let j = 0; j < chars.length; j++) remap[at + j] = chars.charCodeAt(j);
}

function paragraphs(units) {
  check(
    units.at(-1) === 13,
    "Incomplete main document. Save a plain DOCX and try again.",
  );
  const stack = [];
  let result = "",
    visible = true;
  for (let i = 0; i < units.length - 1; i++) {
    const code = units[i];
    if (code === 19) {
      check(stack.length < 64);
      stack.push({ parent: visible, result: false });
      visible = false;
    } else if (code === 20) {
      const field = stack.at(-1);
      check(field && !field.result);
      field.result = true;
      visible = field.parent;
    } else if (code === 21) {
      check(stack.length);
      visible = stack.pop().parent;
    } else if (visible) {
      if (code === 7 || code === 9) result += "\t";
      else if (code === 11 || code === 12 || code === 13) result += "\n";
      else if (code === 30) result += "-";
      else if (code >= 32) result += String.fromCharCode(code);
    }
  }
  check(
    !stack.length && !/[\ud800-\udfff]/u.test(result),
    "Malformed DOC text or unbalanced Word fields.",
  );
  check(result.trim(), "No supported paragraphs found.");
  return result;
}

export function readDoc(bytes) {
  const stream = compound(bytes);
  const word = stream("worddocument"),
    fib = view(word);
  check(
    word.length >= 426 &&
      fib.u16(0) === 0xa5ec &&
      [0xc1, 0xd9, 0x101, 0x10c, 0x112].includes(fib.u16(2)),
  );
  const flags = fib.u16(10);
  check(
    !(flags & 0x8900),
    "Encrypted or password-protected DOC files are unsupported.",
  );
  check(fib.u16(32) === 14 && fib.u16(62) === 22 && fib.u32(88) === 0);
  const pairCount = fib.u16(152),
    extension = 154 + 8 * pairCount;
  const end = fib.u32(64),
    body = fib.u32(76);
  check(
    pairCount >= 93 &&
      pairCount <= 183 &&
      end <= word.length &&
      extension + 2 <= end,
  );
  const first = extension + 2 + 2 * fib.u16(extension);
  check(
    first <= end && body > 0 && body <= 100001,
    "Use a DOC with up to 100,000 body characters.",
  );
  const other = [80, 84, 92, 96, 100, 104].reduce(
    (sum, at) => sum + fib.u32(at),
    0,
  );
  const expected = body + (other ? other + 1 : 0);
  check(expected <= 0x7fffffff);
  const table = stream(flags & 0x200 ? "1table" : "0table");
  const at = fib.u32(418),
    length = fib.u32(422);
  check(length >= 21 && at + length <= table.length);
  const clx = table.subarray(at, at + length),
    piece = view(clx);
  let p = 0;
  while (clx[p] === 1) {
    check(p + 3 <= length);
    const skip = piece.u16(p + 1);
    check(skip <= 0x3fa2);
    p += 3 + skip;
  }
  check(clx[p] === 2 && p + 5 <= length);
  const size = piece.u32(p + 1),
    count = (size - 4) / 12;
  p += 5;
  check(
    p + size === length &&
      Number.isInteger(count) &&
      count > 0 &&
      count <= 32768,
  );
  check(piece.u32(p) === 0 && piece.u32(p + count * 4) === expected);
  const units = new Uint16Array(body);
  for (let i = 0; i < count; i++) {
    const cp = piece.u32(p + i * 4),
      next = piece.u32(p + i * 4 + 4);
    const fc = piece.u32(p + (count + 1) * 4 + i * 8 + 2);
    const compressed = !!(fc & 0x40000000),
      start = (fc & 0x3fffffff) / (compressed ? 2 : 1);
    check(
      cp < next &&
        next <= expected &&
        Number.isInteger(start) &&
        start >= first,
    );
    check(start + (next - cp) * (compressed ? 1 : 2) <= end);
    for (let j = cp; j < Math.min(next, body); j++) {
      units[j] = compressed
        ? remap[word[start + j - cp]]
        : fib.u16(start + 2 * (j - cp));
    }
  }
  return paragraphs(units);
}
