import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readDoc } from "../src/office/doc.js";

const END = 0xfffffffe,
  FREE = 0xffffffff;
const directory = 1024,
  word = 1536,
  table = 5632;
function dir(bytes, id, name, type, start, length) {
  const p = directory + 128 * id;
  bytes.write(name, p, "utf16le");
  bytes.writeUInt16LE(name.length * 2 + 2, p + 64);
  bytes[p + 66] = type;
  bytes[p + 67] = 1;
  bytes.writeUInt32LE(FREE, p + 68);
  bytes.writeUInt32LE(FREE, p + 72);
  bytes.writeUInt32LE(FREE, p + 76);
  bytes.writeUInt32LE(start, p + 116);
  bytes.writeUInt32LE(length, p + 120);
}

// A root 0Table and a two-piece body. The second piece is stored before
// the first and extends into a separate header subdocument.
function fixture() {
  const bytes = Buffer.alloc(9728);
  bytes.set(Buffer.from("d0cf11e0a1b11ae1", "hex"));
  const put = (p, n) => bytes.writeUInt32LE(n, p);
  const short = (p, n) => bytes.writeUInt16LE(n, p);
  short(24, 62);
  short(26, 3);
  short(28, 65534);
  short(30, 9);
  short(32, 6);
  put(44, 1);
  put(48, 1);
  put(56, 4096);
  put(60, END);
  put(68, END);
  bytes.fill(255, 76, 1024);
  put(76, 0);
  put(512, 0xfffffffd);
  put(516, END);
  for (let i = 2; i <= 17; i++)
    put(512 + i * 4, i === 9 || i === 17 ? END : i + 1);
  dir(bytes, 0, "Root Entry", 5, END, 0);
  dir(bytes, 1, "WordDocument", 2, 2, 4096);
  dir(bytes, 2, "0Table", 2, 10, 4096);
  put(directory + 76, 1);
  put(directory + 128 + 68, 2);
  short(word, 0xa5ec);
  short(word + 2, 0xc1);
  short(word + 10, 0x1000);
  short(word + 32, 14);
  short(word + 62, 22);
  short(word + 152, 93);
  put(word + 64, 4096);
  const piece1 = "Review \x93Budget\x94\r";
  const piece2 =
    'Café \x13 HYPERLINK "https://example.invalid/never" \x14visible result\x15.\r';
  const header = "Only in header\r";
  bytes.write(piece1, word + 2900, "latin1");
  bytes.write(piece2 + header + "\r", word + 1700, "utf16le");
  const body = piece1.length + piece2.length;
  put(word + 76, body);
  put(word + 84, header.length);
  put(word + 418, 0);
  put(word + 422, 39);
  bytes[table] = 1;
  short(table + 1, 3); // Prc, then Pcdt
  bytes[table + 6] = 2;
  put(table + 7, 28);
  put(table + 11, 0);
  put(table + 15, piece1.length);
  put(table + 19, body + header.length + 1);
  put(table + 25, 0x40000000 | 5800);
  put(table + 33, 1700);
  return bytes;
}
const expected = "Review “Budget”\nCafé visible result.";
test("DOC follows the body piece table and ignores commands and other stories", () => {
  assert.equal(readDoc(fixture()), expected);
});
test("DOC rejects invalid versions, chains, piece offsets, body limits and fields", () => {
  const bad = [
    [0, 0],
    [44, 0],
    [516, 1],
    [520, 2],
    [520, END],
    [directory + 128 + 68, 1],
    [directory + 256 + 116, 2],
    [word + 2, 0x77],
    [word + 76, 100002],
    [word + 418, 0x7fffffff],
    [word + 422, 7],
    [word + 64, 9000],
    [table + 7, 14],
    [table + 15, 0],
    [table + 19, 1],
    [table + 25, 0x40000001],
    [table + 33, 4080],
    [table + 33, 16],
  ];
  for (const [position, value] of bad) {
    const bytes = fixture();
    bytes.writeUInt32LE(value, position);
    assert.throws(() => readDoc(bytes), Error, "Offset " + position);
  }
  const broken = fixture();
  broken.writeUInt16LE(0x13, word + 1700);
  assert.throws(() => readDoc(broken), /unbalanced/);
  assert.throws(() => readDoc(Buffer.alloc(16 * 1024 ** 2 + 1)), /16 MiB/);
  assert.throws(() => readDoc(Buffer.from("<html>Hello</html>")), /binary/);
});
test("DOC refuses encryption, write reservations and recognized VBA storage", () => {
  for (const flags of [0x100, 0x8100, 0x800]) {
    const bytes = fixture();
    bytes.writeUInt16LE(flags, word + 10);
    assert.throws(() => readDoc(bytes), /Encrypted/);
  }
  for (const name of [
    "Macros",
    "VBA",
    "_VBA_PROJECT_CUR",
    "EncryptedPackage",
  ]) {
    const bytes = fixture();
    dir(bytes, 3, name, 1, END, 0);
    bytes.writeUInt32LE(3, directory + 128 + 72);
    assert.throws(() => readDoc(bytes), /Macro|Encrypted/);
  }
});

test("DOC reads short streams in MiniFAT and blocks cyclic mini sectors", () => {
  const base = fixture();
  const bytes = Buffer.alloc(5632);
  base.copy(bytes, 0, 0, word);
  const put = (p, n) => bytes.writeUInt32LE(n, p);
  const mini = 2048;
  put(60, 2);
  put(64, 1);
  bytes.fill(255, 520, 1024);
  put(520, END);
  for (let i = 3; i <= 9; i++) put(512 + i * 4, i === 9 ? END : i + 1);
  bytes.fill(255, 1536, 2048);
  for (let i = 0; i <= 48; i++)
    put(1536 + i * 4, i === 47 || i === 48 ? END : i + 1);
  put(directory + 116, 3);
  put(directory + 120, 49 * 64);
  put(directory + 128 + 116, 0);
  put(directory + 128 + 120, 48 * 64);
  put(directory + 256 + 116, 48);
  put(directory + 256 + 120, 39);
  base.copy(bytes, mini, word, word + 48 * 64);
  put(mini + 64, 48 * 64);
  base.copy(bytes, mini + 48 * 64, table, table + 39);
  assert.equal(readDoc(bytes), expected);
  put(1536, 0);
  assert.throws(() => readDoc(bytes));
});

test(
  "native textutil binary Word exports import with exact paragraphs and Unicode",
  { skip: process.platform !== "darwin" },
  () => {
    for (const source of [
      "First line\nCafé — € and “quotes”.\n\nTabbed\ttext 🎉",
      "Page of longer text.\n".repeat(4000),
    ]) {
      const result = spawnSync(
        "/usr/bin/textutil",
        [
          "-format",
          "txt",
          "-encoding",
          "UTF-8",
          "-convert",
          "doc",
          "-stdin",
          "-stdout",
        ],
        { input: source },
      );
      assert.equal(result.status, 0, result.stderr.toString());
      assert.equal(readDoc(result.stdout), source.replace(/\n$/, ""));
    }
  },
);
