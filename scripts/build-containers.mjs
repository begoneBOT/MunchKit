import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

export async function buildContainers() {
  const root = dirname(createRequire(import.meta.url).resolve("heifer-js"));
  for (const [path, sha] of Object.entries({
    "index.js":
      "d9e217e2f7d1d2030497090867c47f6352d129e339e3909834d820b00d167871",
    "pkg/heifer_npm.js":
      "815599c3ed7902fc5cc423c9354c2e44df142aa1ea99498a58372e062fdfc185",
    "pkg/wasm.js":
      "f111d6637419fa5d7dfaf23439310ecdc6e3e54dad2b2d5980cef73f1cf16bb4",
  })) {
    const hash = createHash("sha256")
      .update(await readFile(join(root, path)))
      .digest("hex");
    if (hash !== sha)
      throw Error("Review updated Heifer browser decoder before packaging.");
  }
  const built = await build({
    entryPoints: ["src/pixconvert/worker.js"],
    bundle: true,
    minify: true,
    target: "es2022",
    write: false,
    format: "iife",
    metafile: true,
    legalComments: "inline",
    // The supplied WASM is always in memory. Disable the generated bindings'
    // unused URL loader even if a caller were to pass a string or a URL.
    // WebKit blocks Blob.stream() from a blob worker on file URLs.
    // Inflate the pinned module in memory and pass the bytes directly to WASM.
    plugins: [
      {
        name: "inline-heic-wasm",
        setup(build) {
          build.onLoad(
            { filter: /heifer-js[\\/]index\.js$/ },
            async ({ path }) => {
              const source = await readFile(path, "utf8");
              const local = source.replace(
                /  const body = new Blob[\s\S]*?\n}/,
                "  return init({ module_or_path: gunzipSync(gzip) });\n}",
              );
              if (source === local)
                throw Error("Review embedded Heifer WASM loader.");
              return {
                contents: 'import {gunzipSync} from "fflate";\n' + local,
              };
            },
          );
        },
      },
    ],
    define: { fetch: "rejectRemoteLoader" },
    banner: {
      js: 'function rejectRemoteLoader(){throw Error("Embedded image decoder required.")}',
    },
  });
  const worker = built.outputFiles[0];
  if (
    built.outputFiles.length !== 1 ||
    Object.values(built.metafile.outputs).some((o) => o.imports.length) ||
    /\b(eval|fetch|importScripts)\s*\(|new Function\s*\(/.test(worker.text)
  )
    throw Error("The image decoder must be self-contained.");
  return {
    worker: worker.contents,
    notices:
      "heifer-js 1.6.0 (Heifer HEIC decoder, MIT). WebAssembly loaded from memory with fflate, URL loading disabled.\nhttps://github.com/HarpeLm/Heifer\n" +
      (await readFile(join(root, "LICENSE-MIT"), "utf8")) +
      "\n\n",
  };
}
