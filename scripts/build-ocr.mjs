import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { zipSync } from "fflate";
import { PACK_SIZE, PACK_HASH, PACK_NAME } from "../src/ocr/pin.js";

const versions = {
  "tesseract.js-core": "6.1.2",
  "@tesseract.js-data/eng": "1.0.0",
  "@tesseract.js-data/hin": "1.0.0",
};
const note = `MunchKit optical character recognition pack
Tesseract.js Core 6.1.2 (LSTM-only JavaScript and WebAssembly).
https://github.com/naptha/tesseract.js-core
English and Hindi 4.0.0_best_int language models, the model files only.
https://github.com/naptha/tessdata
The engine and models are provided under the Apache License 2.0.
The model files come from @tesseract.js-data/eng and @tesseract.js-data/hin
1.0.0, maintained by Balearica and contributors. Their MIT npm wrappers are
not bundled. This ZIP stores the supplied model gzip files without changes.

`;
export function packBytes(modules) {
  const files = {};
  for (const [pkg, version] of Object.entries(versions)) {
    const json = JSON.parse(
      readFileSync(join(modules, pkg, "package.json"), "utf8"),
    );
    if (json.version !== version)
      throw Error("Expected " + pkg + "@" + version);
  }
  const core = join(modules, "tesseract.js-core");
  files["NOTICE.txt"] = Buffer.from(note);
  files["LICENSE.txt"] = readFileSync(join(core, "LICENSE"));
  for (const ext of ["js", "wasm"]) {
    const name = "tesseract-core-lstm." + ext;
    files[name] = readFileSync(join(core, name));
  }
  for (const lang of ["eng", "hin"]) {
    const name = lang + ".traineddata.gz";
    files[name] = [
      readFileSync(
        join(modules, "@tesseract.js-data", lang, "4.0.0_best_int", name),
      ),
      { level: 0 },
    ];
  }
  // Pin the local calendar fields stored by ZIP's timezone-free DOS time.
  return zipSync(files, { mtime: new Date(2000, 0, 1), level: 8 });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const { values } = parseArgs({
    options: {
      modules: { type: "string", default: "node_modules" },
      out: { type: "string", default: join("docs", PACK_NAME) },
    },
  });
  const bytes = packBytes(values.modules);
  const hash = createHash("sha256").update(bytes).digest("hex");
  console.log(PACK_NAME, bytes.length, "bytes", hash);
  if (hash !== PACK_HASH || bytes.length !== PACK_SIZE)
    throw Error(
      "Unexpected OCR pack. Review pinned packages and notices before changing src/ocr/pin.js.",
    );
  writeFileSync(values.out, bytes);
}
