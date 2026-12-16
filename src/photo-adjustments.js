// Match the order of canvas brightness(), contrast() and saturate(). Work
// on straight sRGB bytes, clamping after each stage. Keep alpha unchanged.
export function photoFilter(
  [brightness, contrast, saturation],
  maxSaturation = 200,
) {
  if (
    ![brightness, contrast, saturation].every(
      (n, i) =>
        Number.isFinite(n) && n >= 0 && n <= (i === 2 ? maxSaturation : 200),
    )
  )
    throw Error(
      maxSaturation === 200
        ? "Use adjustments between 0% and 200%."
        : "Check the video color settings.",
    );
  const map = Float64Array.from({ length: 256 }, (_, n) => {
    const light = Math.min(255, (n * brightness) / 100);
    return Math.min(
      255,
      Math.max(0, ((light - 127.5) * contrast) / 100 + 127.5),
    );
  });
  const amount = saturation / 100;
  return (data) => {
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      const r = map[data[i]],
        g = map[data[i + 1]],
        b = map[data[i + 2]];
      const gray = (0.213 * r + 0.715 * g + 0.072 * b) * (1 - amount);
      data[i] = gray + r * amount;
      data[i + 1] = gray + g * amount;
      data[i + 2] = gray + b * amount;
    }
  };
}

// imageLayout already bounds the canvas. Keep each extra readback within
// one MiB. Large exports yield and check cancellation between strips.
export async function adjustPhoto(ctx, settings, current) {
  const { width, height } = ctx.canvas;
  const rows = Math.max(1, Math.floor(262144 / width));
  const apply = photoFilter(settings);
  let start = performance.now();
  for (let y = 0; y < height; y += rows) {
    if (current && !current()) return false;
    const strip = ctx.getImageData(0, y, width, Math.min(rows, height - y));
    apply(strip.data);
    ctx.putImageData(strip, 0, y);
    if (current && y + rows < height && performance.now() - start >= 12) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
  return true;
}
