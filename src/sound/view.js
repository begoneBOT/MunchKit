// A Hann window and a radix-2 FFT for each sampled time slice.
export function spectrum(ch, start, n = 1024) {
  const re = new Float64Array(n),
    im = new Float64Array(n),
    tau = Math.PI * 2;
  for (let i = 0, j = 0; i < n; i++) {
    re[j] = (ch[start + i] || 0) * (0.5 - 0.5 * Math.cos((tau * i) / n));
    let b = n >> 1;
    while (j & b) {
      j ^= b;
      b >>= 1;
    }
    j |= b;
  }
  for (let width = 2; width <= n; width *= 2) {
    const half = width / 2;
    for (let k = 0; k < half; k++) {
      const cos = Math.cos((tau * k) / width),
        sin = -Math.sin((tau * k) / width);
      for (let i = k; i < n; i += width) {
        const j = i + half,
          x = re[j] * cos - im[j] * sin,
          y = re[j] * sin + im[j] * cos;
        re[j] = re[i] - x;
        im[j] = im[i] - y;
        re[i] += x;
        im[i] += y;
      }
    }
  }
  return Float32Array.from(
    re.subarray(0, n / 2),
    (x, i) => (Math.hypot(x, im[i]) * 4) / n,
  );
}

export function draw(canvas, clip, sr, spectral) {
  const w = 1024,
    h = spectral ? 400 : 210,
    pad = 90;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.fillStyle = "#171925";
  ctx.fillRect(0, 0, w, h);
  if (spectral) {
    const img = ctx.createImageData(w - pad, h - 40);
    for (let x = 0; x < img.width; x++) {
      const bins = spectrum(
        clip[0],
        Math.floor((x * clip[0].length) / img.width) - 512,
      );
      for (let y = 0; y < img.height; y++) {
        const bin = Math.floor(((img.height - 1 - y) / img.height) * 512);
        const level = Math.max(
          0,
          Math.min(1, 1 + Math.log10(bins[bin] + 1e-8) / 4),
        );
        const offset = (y * img.width + x) * 4;
        img.data[offset] = 24 + 260 * level;
        img.data[offset + 1] = 26 + 215 * level ** 2;
        img.data[offset + 2] = 46 + 125 * Math.sin(level * Math.PI);
        img.data[offset + 3] = 255;
      }
    }
    ctx.putImageData(img, pad, 0);
  } else {
    const mid = (h - 40) / 2 / clip.length;
    for (let c = 0; c < clip.length; c++) {
      const ch = clip[c];
      ctx.fillStyle = c ? "#ff9365" : "#76e2cf";
      for (let x = 0; x < w - pad; x++) {
        const a = Math.floor((x * ch.length) / (w - pad)),
          b = Math.ceil(((x + 1) * ch.length) / (w - pad));
        let min = ch[a],
          max = ch[a];
        for (let i = a + 1; i < b; i++) {
          min = Math.min(min, ch[i]);
          max = Math.max(max, ch[i]);
        }
        ctx.fillRect(
          pad + x,
          mid * (2 * c + 1 - Math.min(1, max)),
          1,
          1 + mid * (Math.min(1, max) - Math.max(-1, min)),
        );
      }
    }
  }
  ctx.fillStyle = "#f5f5fa";
  ctx.font = "21px sans-serif";
  ctx.textAlign = "center";
  for (let i = 0; i <= 4; i++) {
    const time = (clip[0].length * i) / (sr * 4);
    ctx.fillText(time.toFixed(2) + "s", pad + ((w - pad - 48) * i) / 4, h - 10);
  }
  if (spectral) {
    for (let i = 0; i <= 4; i++)
      ctx.fillText(
        ((sr * (4 - i)) / 8000).toFixed(1) + "k",
        43,
        20 + ((h - 68) * i) / 4,
      );
  } else
    clip.forEach((_, i) =>
      ctx.fillText(
        clip.length === 1 ? "Mono" : i ? "R" : "L",
        42,
        ((i + 0.5) * (h - 40)) / clip.length + 6,
      ),
    );
}
