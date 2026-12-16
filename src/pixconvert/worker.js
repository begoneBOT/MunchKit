import { readInfo, decode } from "heifer-js";
import { decodeTiff, limitImage } from "./tiff.js";

self.onmessage = async ({ data: { bytes: buffer, format } }) => {
  try {
    const bytes = new Uint8Array(buffer);
    let result;
    if (format === "tiff") result = decodeTiff(bytes);
    else {
      const info = await readInfo(bytes);
      limitImage(info.width, info.height);
      result = await decode(bytes);
    }
    const { width, height, data } = result;
    limitImage(width, height);
    if (data.length !== width * height * 4) throw Error();
    self.postMessage({ width, height, data }, [data.buffer]);
  } catch (e) {
    self.postMessage({
      error: e?.message?.startsWith("Use ")
        ? e.message
        : format === "tiff"
          ? "Choose a complete RGB or grayscale strip TIFF with 8 or 16 bits per channel."
          : "Could not open this HEIC. Use a supported still photo and a current browser with WebAssembly SIMD.",
    });
  }
};
