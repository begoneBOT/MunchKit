// A malformed GIF must never be able to block the UI thread.
import { GifReader } from "omggif";
let gif,
  pixels,
  index = 0;
self.onmessage = ({ data }) => {
  try {
    if (data.bytes) {
      gif = new GifReader(new Uint8Array(data.bytes));
      const w = gif.width,
        h = gif.height,
        n = gif.numFrames();
      if (
        !n ||
        n > 300 ||
        !w ||
        !h ||
        w > 4096 ||
        h > 4096 ||
        w * h > 4e6 ||
        w * h * n > 40e6
      )
        throw Error(
          "Use up to 300 frames, 4 megapixels each and 40 megapixels total.",
        );
      pixels = new Uint8ClampedArray(w * h * 4);
      self.postMessage({ w, h, n });
      return;
    }
    const frame = gif.frameInfo(index);
    const { x, y, width, height, disposal } = frame;
    if (x + width > gif.width || y + height > gif.height || !width || !height)
      throw Error("Invalid GIF frame.");
    const previous = disposal === 3 ? pixels.slice() : null;
    gif.decodeAndBlitFrameRGBA(index++, pixels);
    const output = pixels.slice();
    if (previous) pixels = previous;
    else if (disposal === 2)
      for (let j = y; j < y + height; j++)
        pixels.fill(
          0,
          (j * gif.width + x) * 4,
          (j * gif.width + x + width) * 4,
        );
    self.postMessage(
      { pixels: output, delay: Math.max(20, frame.delay * 10) },
      [output.buffer],
    );
  } catch (err) {
    self.postMessage({ error: err.message || "Invalid GIF." });
  }
};
