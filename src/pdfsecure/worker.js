import { run } from "@arshad-shah/qpdf-wasm";
import { protect, ProtectionError } from "./engine.js";

// One worker per document. Supply the precompiled local binary directly,
// bypassing the library's default fetch and Node filesystem loaders.
self.onmessage = async ({ data: { wasm, bytes, options } }) => {
  try {
    const module = await WebAssembly.compile(wasm);
    const runtime = { compileWasm: async () => module };
    const result = await protect(bytes, options, (args, files) =>
      run(args, files, runtime),
    );
    self.postMessage({ result }, [result.buffer]);
  } catch (e) {
    self.postMessage({
      message:
        e instanceof ProtectionError
          ? e.message
          : "Could not protect this PDF. Try a smaller standard file in a current browser.",
    });
  }
};
