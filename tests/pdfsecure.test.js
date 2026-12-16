import test from "node:test";
import assert from "node:assert/strict";
import { run } from "@arshad-shah/qpdf-wasm";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDFDocument, PDFName } from "pdf-lib";
import { protect, validate, maxInput } from "../src/pdfsecure/engine.js";
import { buildPDFSecure } from "../scripts/build-pdfsecure.mjs";

const phrase = "MunchKit local test 76!";
const replacement = "Café + another passphrase";
const options = (password, current) => ({
  change: current !== undefined,
  current,
  password,
  confirm: password,
});
const attachment = "Attachment synthetic content";
async function fixture(sig = false) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Synthetic password test");
  const first = pdf.addPage([350, 500]);
  first.drawText("Secret sample", { x: 20, y: 300 });
  const input = pdf.getForm().createTextField("Field");
  input.setText("Details");
  input.addToPage(first, { x: 50, y: 190, width: 120, height: 24 });
  if (sig) input.acroField.dict.set(PDFName.of("FT"), PDFName.of("Sig"));
  pdf.addPage([430, 510]);
  await pdf.attach(new TextEncoder().encode(attachment), "test.txt");
  return pdf.save({ updateFieldAppearances: !sig });
}
async function verify(bytes, password) {
  const task = getDocument({
    data: bytes.slice(),
    password,
    useSystemFonts: true,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    assert.equal(doc.numPages, 2);
    const page = await doc.getPage(1);
    const text = await page.getTextContent();
    assert.ok(text.items.some((item) => item.str === "Secret sample"));
    assert.equal(
      (await doc.getMetadata()).info.Title,
      "Synthetic password test",
    );
    assert.equal(
      (await doc.getFieldObjects())
        .get("Field")
        .find((field) => field.type === "text").value,
      "Details",
    );
    assert.equal(
      new TextDecoder().decode(await doc.getAttachmentContent("test.txt")),
      attachment,
    );
  } finally {
    await task.destroy();
  }
}

test("AES-256 R6 outputs require an opening password and preserve pages, fields, metadata and attachments", async () => {
  const input = await fixture();
  const bytes = await protect(input, options(phrase), run);
  const second = await protect(input, options(phrase), run);
  assert.notDeepEqual(second, bytes);
  for (const plain of [phrase, "Secret sample", attachment, "Details"])
    assert.equal(Buffer.from(bytes).includes(plain), false);
  await assert.rejects(verify(bytes), { name: "PasswordException" });
  await assert.rejects(verify(bytes, "wrong"), { name: "PasswordException" });
  await verify(bytes, phrase);
  await assert.rejects(protect(bytes, options(replacement), run), /protected/);
  await assert.rejects(
    protect(bytes, options(replacement, "wrong"), run),
    /not accepted/,
  );
  const changed = await protect(bytes, options(replacement, phrase), run);
  await assert.rejects(verify(changed, phrase), { name: "PasswordException" });
  await verify(changed, replacement);
});

test("Wrong file type, restrictions and signature fields prevent rewriting", async () => {
  const data = await fixture();
  await assert.rejects(
    protect(data, options(replacement, phrase), run),
    /no password/,
  );
  await assert.rejects(
    protect(await fixture(true), options(phrase), run),
    /signature/,
  );
  const protectedFile = await run(
    [
      "--encrypt",
      "--user-password=" + phrase,
      "--owner-password=synthetic-owner",
      "--bits=256",
      "--print=none",
      "--",
      "in.pdf",
      "out.pdf",
    ],
    { "in.pdf": data },
  );
  for (const pass of [phrase, "synthetic-owner"])
    await assert.rejects(
      protect(protectedFile.files["out.pdf"], options(replacement, pass), run),
      /permission restrictions/,
    );
  await assert.rejects(
    protect(new Uint8Array([65, 66]), options(phrase), run),
    /intact/,
  );
});

test("Reject missing, mismatched, truncated, invalid passwords and oversized sources", async () => {
  for (const invalid of [
    "",
    "  ",
    "a\u0000b",
    "a".repeat(128),
    "ä".repeat(64),
    "\ud800",
  ])
    assert.throws(() => validate(options(invalid)));
  assert.throws(() => validate({ ...options("hello"), confirm: "other" }));
  assert.throws(() => validate(options("hello", "")));
  assert.throws(() => validate(options("hello", "hello")));
  assert.doesNotThrow(() => validate(options("a".repeat(127))));
  await assert.rejects(
    protect(new Uint8Array(maxInput + 1), options(phrase), () => assert.fail()),
    /16 MiB/,
  );
});

test("Offline worker and pinned QPDF binary have no runtime module imports or JavaScript evaluation", async () => {
  const { worker, wasm, notices } = await buildPDFSecure();
  assert.ok(WebAssembly.validate(wasm));
  const source = new TextDecoder().decode(worker);
  assert.doesNotMatch(source, /\bimport\s*\(|\beval\s*\(|new Function\s*\(/);
  assert.match(notices, /Independent JPEG Group/);
  assert.match(notices, /Apache License/);
});

test("Only a known password on an unrestricted PDF can produce a password-free copy", async () => {
  const data = await fixture();
  const first = await protect(data, options(phrase), run);
  const remove = { change: true, remove: true, current: phrase };
  await assert.rejects(
    protect(first, { ...remove, current: "wrong" }, run),
    /not accepted/,
  );
  await assert.rejects(
    protect(first, { ...remove, current: "" }, run),
    /required|current/,
  );
  await verify(await protect(first, remove, run));
  await assert.rejects(protect(data, remove, run), /no password/);
});
test("Reading permissions use a distinct verified owner credential", async () => {
  const data = await fixture();
  const owner = "Separate owner for this test";
  for (const restrictions of [1, 2, 3]) {
    const bytes = await protect(
      data,
      { ...options(phrase), owner, confirmOwner: owner, restrictions },
      run,
    );
    await verify(bytes, phrase);
    await verify(bytes, owner);
    await assert.rejects(
      protect(bytes, { change: true, remove: true, current: phrase }, run),
      /permission restrictions/,
    );
  }
  assert.throws(() =>
    validate({
      ...options(phrase),
      owner: phrase,
      confirmOwner: phrase,
      restrictions: 1,
    }),
  );
});
