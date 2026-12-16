import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export async function buildPDFSecure() {
  const wasmFile = createRequire(import.meta.url).resolve(
    "@arshad-shah/qpdf-wasm/qpdf.wasm",
  );
  const dir = dirname(dirname(wasmFile));
  const wasm = await readFile(wasmFile);
  if (
    createHash("sha256").update(wasm).digest("hex") !==
    "843495f51c8249f49863649a5e2e719e76709aa05f871e56d080e032fac45508"
  )
    throw Error("Review updated qpdf WASM and its licenses before packaging.");
  // Emscripten still requires a base URL to key its module cache when supplied
  // an in-memory module. No resource is loaded from this placeholder.
  const result = await build({
    entryPoints: ["src/pdfsecure/worker.js"],
    bundle: true,
    format: "iife",
    target: "es2022",
    define: {
      "import.meta.url": JSON.stringify("file:///munchkit-qpdf.js"),
      process: "undefined",
    },
    write: false,
    minify: true,
    metafile: true,
    legalComments: "inline",
    plugins: [
      {
        name: "pdfsecure-browser",
        setup(build) {
          build.onResolve(
            { filter: /^(module|node:fs\/promises)$/ },
            (args) => ({ path: args.path, namespace: "unused-node" }),
          );
          build.onLoad({ filter: /.*/, namespace: "unused-node" }, () => ({
            contents:
              "export const readFile = () => {throw Error('Local WASM required')}; export const createRequire = readFile;",
          }));
        },
      },
    ],
  });
  const worker = result.outputFiles[0];
  if (
    result.outputFiles.length !== 1 ||
    Object.values(result.metafile.outputs).some((out) => out.imports.length) ||
    /\beval\s*\(|new Function\s*\(/.test(worker.text)
  )
    throw Error("The offline PDF worker must be self-contained.");
  const notices =
    "@arshad-shah/qpdf-wasm 0.1.0 • Browser bundle uses the embedded WASM module and omits Node loaders.\n" +
    (await readFile(join(dir, "LICENSE"), "utf8")) +
    "\n" +
    (await readFile(join(dir, "THIRD_PARTY_LICENSES"), "utf8")) +
    "\n\n";
  return { worker: worker.contents, wasm, notices };
}
