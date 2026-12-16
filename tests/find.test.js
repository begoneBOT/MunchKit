import assert from "node:assert/strict";
import test from "node:test";
import { app } from "./helpers.js";
import { intent } from "../src/find.js";
import { suggest } from "../src/route.js";
import catalog from "./catalog.json" with { type: "json" };

test("A task search selects the appropriate form and settings without running or saving it", (t) => {
  const { q, titles, w, downloads } = app(t);
  const cases = [
    ["flatten PDF", "Flatten PDF forms", "flatten-mode", "Image-only pages"],
    ["flatten forms", "Flatten PDF forms", "flatten-mode", "Form fields only"],
    ["edit PDF", "PDF editor"],
    ["signature resize 140x60", "Print photo", "width", "140"],
    ["add name and date to photo", "Print photo"],
    ["MP4 to MOV", "Remux video", "new-container", "MOV"],
    ["WMV to MP4", "AVI and WMV to MP4"],
    ["AVI to MP4", "AVI and WMV to MP4"],
    ["PDF to JPG", "PDF to images", "format", "JPG"],
    ["JPG to PDF", "Photos to PDF"],
    ["Find and replace", "Find & replace"],
    ["Percentage calculator", "Percentage"],
    ["Sort lines", "Clean lines", "action", "Sort A–Z"],
    ["Screenshot studio", "Picture frame", "shape", "Browser"],
    ["Mirror images", "Batch image converter", "mirror", "Horizontal"],
    ["Background image", "Picture frame", "background", "Solid"],
    ["HEIC to PDF", "Batch image converter", "convert-to", "PDF"],
    ["DOC to PDF", "Word to PDF"],
    ["Unlock PDF", "Change PDF password", "action", "Remove password"],
    ["Restrict PDF", "Protect PDF", "permissions", "No edits"],
    ["  HINDI-PDF_OCR  ", "Image and PDF OCR", "language", "Hindi"],
    ["sepia photo", "Photo effects", "effect", "Sepia"],
    ["compress pdf to 100 KB", "Compress PDF", "maximum-size-kib-", "97"],
    ["Compress video to 25MB", "Compress video", "target-mb", "25"],
    [
      "compress-image-to-1mb",
      "Image compressor",
      "maximum-kb-optional-",
      "1000",
    ],
    ["compress png to 20 KB", "PNG compressor", "maximum-kb-optional-", "20"],
    ["JPEG to WebP", "Image converter", "export-as", "WebP"],
    ["gif to PNG", "Batch image converter", "convert-to", "PNG"],
    ["remove PDF pages", "Organize PDF", "action", "Delete"],
    ["merge jpg to pdf under 200kb", "Document scanner", "max-pdf-kb", "200"],
    ["excel to json", "Excel export", "format", "JSON rows"],
    ["json to csv", "CSV studio", "action", "JSON to CSV"],
    ["csv transpose", "Table tools", "task", "Transpose"],
    ["signature resize 140x60", "Print photo", "height", "60"],
    ["square video", "Video aspect ratio", "frame", "1:1"],
    ["decrypt text", "Text encryption", "action", "Decrypt"],
    [
      "Hindi audio to text",
      "Transcribe audio & video",
      "spoken-language",
      "Hindi",
    ],
    ["date pdf", "PDF stamps", "preset", "Date"],
    ["text to audio", "Text to speech"],
    ["quizlet import", "MunchRecall"],
    ["ti 84 plus", "MunchCalc"],
  ];
  for (const [phrase, title, name, expected] of cases) {
    const search = q("#search");
    search.value = phrase;
    search.dispatchEvent(new w.Event("input"));
    assert.equal(titles()[0], title, phrase);
    search.focus();
    search.dispatchEvent(
      new w.KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
    assert.equal(q("#title").textContent, title, phrase);
    if (name)
      assert.equal(q('#work [name="' + name + '"]')?.value, expected, phrase);
    assert.ok(!q("#status.error"), phrase + " " + q("#status").textContent);
    q("#close").click();
  }
  assert.equal(downloads.length, 0);
});
test("File routing matches the inputs of currently registered tools", async (t) => {
  const { q, open } = app(t);
  for (const [name, prefix, multiple] of [
    ["p.pdf", "%PDF-1.7", 1],
    ["p.pdf", "%PDF-1.7", 2],
    ["cat.png", "\x89PNG\r\n\x1a\n", 1],
    ["cat.png", "\x89PNG\r\n\x1a\n", 3],
    ["talk.mp3", "ID3"],
    ["play.wav", "RIFF----WAVE"],
    ["pack.zip", "PK\x03\x04"],
    ["sample.xlsx", "PK\x03\x04"],
    ["notes.doc", "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"],
    ["note.docx", "PK\x03\x04"],
    ["test.mkv", "\x1a\x45\xdf\xa3"],
    ["test.mov", "1234ftypqt  "],
    ["anim.gif", "GIF89a"],
    ["file.vtt", "WEBVTT"],
    ["data.csv", "header"],
    ["voice.flac", "fLaC"],
    ["custom.mke", "MK01"],
  ]) {
    const file = new File([Buffer.from(prefix, "latin1")], name);
    const { names } = await suggest(Array(multiple || 1).fill(file));
    assert.equal(names.length, new Set(names).size);
    for (const title of names) {
      assert.ok(catalog.includes(title), title);
      open(title);
      const picker = q('#work input[type="file"]:not([hidden])');
      assert.ok(picker, name + " → " + title);
      if (multiple > 1) assert.equal(picker.multiple, true, title);
      assert.ok(
        !picker.accept ||
          picker.accept.split(",").some((a) => name.endsWith(a)),
        name + " → " + title + " " + picker.accept,
      );
      q("#close").click();
    }
  }
});
test("Sized shortcuts never round up or transfer user data", () => {
  assert.equal(
    intent("compress PDF to 100kb").values["Maximum size (KiB)"] * 1024,
    99328,
  );
  assert.equal(intent("PDF to 1MiB").values["Maximum size (KiB)"], 1024);
  assert.equal(intent("image to 100 KiB").values["Maximum KB (optional)"], 102);
  assert.equal(intent("image to -1"), undefined);
  assert.equal(intent("image to 0 kb"), undefined);
  assert.equal(intent("video to 25   mb").values["Target MB"], 25);
});
