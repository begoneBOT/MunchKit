// Serialized as a standalone function into the authenticated worker. Keep
// bounded tile sizes on both backends, and never send raw floats to the UI.
export async function enhanceRGB(
  ort,
  session,
  { input, width, height, factor = 4 },
  progress,
) {
  const step = 112,
    halo = 20,
    scale = 4;
  if (factor !== 4 && factor !== 2) throw Error("Invalid enlargement scale.");
  const sample = scale / factor;
  // Divide the work evenly to avoid a second full tile for a single extra pixel.
  const columns = Math.ceil(width / step),
    rows = Math.ceil(height / step);
  const stepX = Math.ceil(width / columns),
    stepY = Math.ceil(height / rows);
  const tileWidth = stepX + 2 * halo;
  const tileHeight = stepY + 2 * halo;
  const area = tileWidth * tileHeight,
    plane = area * scale * scale;
  const tile = new Float32Array(area * 3);
  const result = new Uint8ClampedArray(width * height * factor * factor * 3);
  const total = columns * rows;
  function mirror(i, n) {
    if (n === 1) return 0;
    const period = 2 * (n - 1);
    const k = Math.abs(i) % period;
    return k < n ? k : period - k;
  }
  let done = 0;
  for (let y = 0; y < height; y += stepY) {
    for (let x = 0; x < width; x += stepX) {
      // Discard a 20-pixel source border on every tile. Mirror the outside
      // instead of letting zero padding create a dark frame or grid.
      for (let r = 0; r < tileHeight; r++) {
        const row = mirror(y + r - halo, height) * width;
        for (let c = 0; c < tileWidth; c++) {
          const src = (row + mirror(x + c - halo, width)) * 4,
            index = r * tileWidth + c;
          const alpha = input[src + 3] / 255;
          for (let k = 0; k < 3; k++)
            tile[index + k * area] =
              (input[src + k] * alpha) / 255 + (1 - alpha);
        }
      }
      const tensor = new ort.Tensor("float32", tile, [
        1,
        3,
        tileHeight,
        tileWidth,
      ]);
      const out = (await session.run({ [session.inputNames[0]]: tensor }))[
        session.outputNames[0]
      ];
      const values = out.data;
      if (values.length !== 3 * plane) throw Error("Invalid enlargement tile.");
      // Integrate 2 × 2 predicted samples before rounding in 2× mode.
      // Only the requested result survives the tile, even for a 4 MP input.
      const stride = tileWidth * scale;
      for (let r = 0; r < factor * Math.min(stepY, height - y); r++) {
        let index = (r * sample + halo * scale) * stride + halo * scale;
        let dest = ((y * factor + r) * width + x) * factor * 3;
        for (
          let c = 0;
          c < factor * Math.min(stepX, width - x);
          c++, index += sample
        ) {
          for (let k = 0; k < 3; k++) {
            const p = index + k * plane;
            const v =
              sample === 1
                ? values[p]
                : (values[p] +
                    values[p + 1] +
                    values[p + stride] +
                    values[p + stride + 1]) /
                  4;
            if (!Number.isFinite(v)) throw Error("Invalid model output.");
            result[dest++] = v * 255;
          }
        }
      }
      out.dispose?.();
      tensor.dispose?.();
      progress(++done, total);
    }
  }
  return result;
}

// Restore full color from the model without replacing the input alpha. The
// network was fed a white composite. Fade its residual out at soft edges.
export function mergeRGB(rgba, enhanced) {
  if (enhanced.length !== (rgba.length / 4) * 3)
    throw Error("Invalid pixel count.");
  for (let i = 0, j = 0; i < rgba.length; i += 4, j += 3) {
    const a = rgba[i + 3] / 255;
    for (let k = 0; k < 3; k++) {
      const base = rgba[i + k];
      rgba[i + k] = base + a * (enhanced[j + k] - (base * a + 255 * (1 - a)));
    }
  }
}
