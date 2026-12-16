import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import { app } from "./helpers.js";
import {
  digest,
  envelope,
  hex,
  utf8,
  unutf8,
  fromHex,
} from "../src/bench/crypto.js";
import {
  links,
  integerBase,
  parseURL,
  characters,
  differences,
  decodeToken,
} from "../src/bench/text.js";
import {
  records,
  workbook,
  readWorkbook,
  processTable,
  validateTable,
} from "../src/bench/tables.js";
import { compareFiles, rename, hexPage, mime } from "../src/bench/files.js";
import { readArchive, crc32 } from "../src/bench/archive.js";
import { contrast, harmony } from "../src/bench/design.js";
import {
  calendarAge,
  duration,
  hms,
  payment,
  convertUnit,
} from "../src/bench/math.js";

test("Link extraction does not fetch, alters no query values and preserves duplicates on request", () => {
  const s =
    "(https://example.org/a). https://example.org/a https://test.example/foo_(bar)";
  assert.equal(links(s, "Hosts"), "example.org\ntest.example");
  assert.equal(links(s, "Every occurrence").split("\n").length, 3);
  assert.equal(
    parseURL(
      "https://example.com/view?a=x%20y&utm_source=sample&a=2&fbclid=x#doc",
      "Remove trackers",
    ),
    "https://example.com/view?a=x%20y&a=2#doc",
  );
  assert.deepEqual(
    JSON.parse(parseURL("http://example.org/?q=1&q=2", "Inspect")).parameters,
    [
      ["q", "1"],
      ["q", "2"],
    ],
  );
  assert.throws(() => parseURL("javascript:foo", "Inspect"));
});
test("Integer conversion remains exact beyond IEEE 754, Unicode preserves astral characters", () => {
  assert.equal(integerBase("9007199254740993", 10, 16), "20000000000001");
  assert.equal(integerBase("-ff", 16, 2), "-11111111");
  assert.throws(() => integerBase("12", 2, 10));
  assert.match(characters("a🌙"), /U\+1F319/);
  assert.equal(unutf8(fromHex(hex(utf8("Hi 🌙")))), "Hi 🌙");
  assert.throws(() => fromHex("112"));
  assert.equal(
    differences("a\nb", "a\nc", "Lines").filter((x) => x.removed)[0].value,
    "b",
  );
  const s =
    btoa('{"alg":"none"}') +
    "." +
    btoa('{"sub":"local"}').replace(/=/g, "") +
    ".";
  assert.match(decodeToken(s.replace(/=/g, "")), /unverified/);
});
test("HMAC-SHA-256 matches RFC 4231 test case 1", async () => {
  assert.equal(
    await digest(utf8("Hi There"), "SHA-256", new Uint8Array(20).fill(11)),
    "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
  );
});
test("Encrypted copies use fresh random material and reject altered data or a bad passphrase", async () => {
  const password = "a test only 🐱",
    original = utf8("🌙 with \x00 byte");
  const a = await envelope(original, password),
    b = await envelope(original, password);
  assert.notDeepEqual(a, b);
  assert.deepEqual(await envelope(a, password, true), original);
  await assert.rejects(envelope(a, "no", true), /Wrong/);
  a[a.length - 1] ^= 4;
  await assert.rejects(envelope(a, password, true), /Wrong/);
  await assert.rejects(envelope(original, password, true), /MunchKit/);
});
test("Archive bounds, CRC and filenames are checked before extraction", async () => {
  const bytes = utf8("123456789");
  assert.equal(crc32(bytes), 0xcbf43926);
  const normal = readArchive(zipSync({ "notes/日本.txt": bytes }));
  assert.deepEqual(await normal.extract("notes/日本.txt"), bytes);
  await assert.rejects(normal.extract("notes/日本.txt", 8), /large/);
  assert.throws(() => readArchive(zipSync({ "../test": bytes })), /path/);
  const data = zipSync({ demo: bytes }, { level: 0 });
  data[34] ^= 1;
  await assert.rejects(readArchive(data).extract("demo"), /Checksum/);
});
test("Comparison handles chunk boundaries and different lengths, batch naming preserves extensions", async () => {
  const a = new Uint8Array(262145),
    b = a.slice();
  b[262144] = 4;
  assert.equal(await compareFiles(new Blob([a]), new Blob([b])), 262144);
  assert.equal(await compareFiles(new Blob([a]), new Blob([a])), -1);
  assert.equal(
    await compareFiles(new Blob([a]), new Blob([a.subarray(0, 4)])),
    4,
  );
  assert.deepEqual(rename(["x.jpg", "b.txt"], "file-", 8, 3, 0), [
    "file-008.jpg",
    "file-009.txt",
  ]);
  assert.throws(() => rename(["x"], "../", 8, 2, 0));
  assert.match(hexPage(utf8("abc"), 512), /^00000200  61 62 63/);
  assert.equal(mime("file.pdf"), ".pdf   application/pdf");
});
test("CSV tools preserve fields, verify shape and escape formula-like text", () => {
  const s = records(
    'id,name,tag\n001,"Doe, Jane",\n001,"Doe, Jane",\n002,René,=1+1\n',
  );
  assert.equal(s.length, 4);
  assert.equal(validateTable(s).length, 0);
  assert.match(processTable(s, "Missing cells"), /2,3,tag/);
  assert.equal(records(processTable(s, "Keep first")).length, 3);
  assert.equal(records(processTable(s, "Find duplicates")).length, 2);
  assert.equal(records(processTable(s, "Transpose"))[1][1], "Doe, Jane");
  assert.equal(
    records(processTable(s, "Select columns", { columns: "2,1" }))[1][1],
    "001",
  );
  assert.match(
    processTable(s, "Change delimiter", { delimiter: ";" }),
    /'=1\+1/,
  );
  assert.match(processTable([["a", "a"], ["1"]], "Validate"), /Duplicate/);
  assert.throws(() => processTable(s, "Select columns", { columns: "3,0" }));
});
test("XLSX loads inline, sparse and shared strings, never imports formulas as active content", async (t) => {
  const { window } = new JSDOM("");
  globalThis.DOMParser = window.DOMParser;
  t.after(() => {
    window.close();
    delete globalThis.DOMParser;
  });
  const rows = [
    ["id", "Name", "Other"],
    ["001", "Doe, Jane", "=TODAY()"],
    ["002", "   🌙 < &", "_x000A_"],
  ];
  const bytes = workbook(rows);
  assert.deepEqual(await (await readWorkbook(bytes)).sheet(0), rows);
  const zip = unzipSync(bytes);
  assert.ok(!strFromU8(zip["xl/worksheets/sheet1.xml"]).includes("<f>"));
  zip["xl/sharedStrings.xml"] = strToU8("<sst><si><t>Value</t></si></sst>");
  zip["xl/worksheets/sheet1.xml"] = strToU8(
    '<worksheet><sheetData><row r="2"><c r="B2" t="s"><v>0</v></c><c r="C2"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>',
  );
  assert.deepEqual(await (await readWorkbook(zipSync(zip))).sheet(0), [
    ["", "", ""],
    ["", "Value", "2"],
  ]);
});
test("Contrast, unit math, fixed payments and dates cover boundaries", () => {
  assert.equal(contrast("#000000", "#ffffff"), 21);
  assert.equal(contrast("#abcdef", "#abcdef"), 1);
  assert.deepEqual(harmony("#ff0000", "Triad"), [
    "#ff0000",
    "#00ff00",
    "#0000ff",
  ]);
  assert.equal(convertUnit("Length", 1, "in", "cm"), 2.54);
  assert.equal(convertUnit("Temperature", 32, "°F", "°C"), 0);
  assert.equal(payment(10000, 8, 10).toFixed(2), "1037.03");
  assert.equal(payment(2500, 0, 5), 500);
  assert.deepEqual(calendarAge("2000-02-29", "2023-02-28"), [23, 0, 0]);
  assert.deepEqual(calendarAge("2000-02-29", "2024-02-28"), [23, 11, 30]);
  assert.equal(hms(duration("25:00") - duration("1:05:05")), "23:54:55");
  assert.throws(() => duration("12:60"));
});
test("Category navigation, a filtered search and clearing preserve existing catalog behavior", (t) => {
  const { q, titles, w } = app(t);
  q('#collections [data-category="Audio"]').click();
  assert.ok(titles().includes("Audio trimmer"));
  assert.ok(!titles().includes("Image compressor"));
  q("#reset").click();
  q("#search").value = "video-to-gif";
  q("#search").dispatchEvent(new w.Event("input"));
  assert.equal(titles()[0], "Video to GIF");
});

test("An export format change while Excel is opening does not cancel the workbook", async (t) => {
  const { open, files, q, input, result, action } = app(t);
  open("Excel export");
  const rows = [
    ["ID", "value"],
    ["001", "a,b"],
  ];
  const file = new File([workbook(rows)], "sample.xlsx");
  const reading = files(file).onchange();
  await input("select[name=format]", "JSON rows");
  await reading;
  assert.equal(q("button.primary").disabled, false, q("#status").textContent);
  await action("Convert worksheet");
  assert.deepEqual(JSON.parse(result()), rows);
});
test("The ZIP extractor reads MunchKit streaming ZIP output and rejects conflicting encryption flags", async (t) => {
  const { open, files, action, downloads } = app(t);
  open("Batch rename");
  await files(
    new File(["hi"], "a.txt"),
    new File(["hello"], "b.txt"),
  ).onchange?.();
  await action("Download renamed ZIP");
  const archive = new Uint8Array(await downloads.at(-1).blob.arrayBuffer());
  assert.equal(
    strFromU8(await readArchive(archive).extract("Study-002.txt")),
    "hello",
  );
  archive[6] ^= 1;
  assert.throws(() => readArchive(archive), /ZIP/);
});
