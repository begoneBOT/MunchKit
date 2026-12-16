import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { zipSync, unzipSync } from "fflate";
import { build } from "esbuild";
import * as release from "../src/legacyvideo/pin.js";
const codec = "src/legacyvideo/codec";
const local = (name) => readFileSync(join(codec, name));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function prepareLegacyVideo(dir) {
  const { files } = JSON.parse(local("sources.json"));
  const binary = {
    "NOTICE.txt": local("NOTICE.txt"),
    "sources.json": local("sources.json"),
  };
  const source = { ...binary };
  for (const [name, record] of Object.entries(files)) {
    const data = readFileSync(join(dir, name));
    if (data.length !== record.size || sha(data) !== record.sha256)
      throw Error("Unexpected legacy video input " + name);
    if (name === "decoder.wasm") binary[name] = data;
    else if (name.startsWith("licenses/")) binary[name] = source[name] = data;
    else source[name] = [data, { level: 0 }];
  }
  for (const name of [
    "REBUILD.md",
    "verify.mjs",
    "build.sh",
    "bridge.c",
    "replace.mjs",
  ])
    source[name] = local(name);
  const zip = (files) =>
    zipSync(files, { mtime: new Date(2000, 0, 1), level: 8 });
  const pack = zip(binary);
  source["release.txt"] = Buffer.from(
    "mklv1:" + sha(pack) + ":" + pack.length + "\n",
  );
  return { pack, source: zip(source) };
}
export function verifyLegacyVideo({ pack, source }) {
  if (
    pack.length !== release.PACK_SIZE ||
    sha(pack) !== release.PACK_HASH ||
    sha(source) !== release.SOURCE_HASH
  )
    throw Error(
      "Unexpected legacy video ZIP or corresponding source. Check the release pins.",
    );
  const included = unzipSync(source, {
    filter: (entry) =>
      entry.name in
      {
        "NOTICE.txt": 1,
        "REBUILD.md": 1,
        "verify.mjs": 1,
        "build.sh": 1,
        "bridge.c": 1,
        "replace.mjs": 1,
        "sources.json": 1,
      },
  });
  for (const [name, data] of Object.entries(included))
    if (!local(name).equals(data))
      throw Error("Legacy source archive needs rebuilding for " + name);
}
function load(dir) {
  return {
    pack: readFileSync(join(dir, release.PACK_NAME)),
    source: readFileSync(join(dir, release.SOURCE_NAME)),
  };
}
export async function buildMedia(dir = "docs") {
  verifyLegacyVideo(load(dir));
  const result = await build({
    entryPoints: ["src/media-worker.js"],
    bundle: true,
    format: "iife",
    legalComments: "inline",
    target: "es2022",
    write: false,
    minify: true,
    metafile: true,
  });
  const worker = result.outputFiles[0].contents;
  if (
    result.outputFiles.length !== 1 ||
    Object.values(result.metafile.outputs).some((o) => o.imports.length) ||
    /\b(?:fetch|eval|importScripts|import)\s*\(|\bnew (?:XMLHttpRequest|WebSocket|Function)\b/.test(
      result.outputFiles[0].text,
    )
  )
    throw Error("Media worker must be self-contained and offline.");
  return { worker, notices: local("NOTICE.txt").toString() + "\n" };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const {
    values: { assets, out },
  } = parseArgs({
    options: {
      assets: { type: "string" },
      out: { type: "string", default: "docs" },
    },
  });
  const files = assets ? prepareLegacyVideo(assets) : load(out);
  for (const [key, data] of Object.entries(files))
    console.log(key, data.length, sha(data));
  verifyLegacyVideo(files);
  if (assets) {
    writeFileSync(join(out, release.PACK_NAME), files.pack);
    writeFileSync(join(out, release.SOURCE_NAME), files.source);
  }
}
