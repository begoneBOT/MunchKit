export function browserLayout(width, height) {
  const unit = Math.min(3, width / 320, Math.max(0.55, width / 940));
  const top = Math.max(1, Math.round(51 * unit));
  const gap = Math.max(1, Math.round(48 * unit));
  return {
    width: width + 2 * gap,
    height: height + 2 * gap + top,
    top,
    gap,
    unit,
  };
}

export function headerText(text, measure, limit) {
  const value = text
    .trim()
    .replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/gu, "");
  if (measure(value) <= limit) return value;
  const chars = Array.from(value);
  while (chars.length && measure(chars.join("") + "…") > limit) chars.pop();
  return chars.length ? chars.join("") + "…" : "";
}

export function browserFrame(
  ctx,
  pic,
  theme,
  address,
  background,
  fill,
  ratio,
) {
  const {
    width: w,
    height: h,
    gap: g,
    top,
    unit: u,
  } = browserLayout(pic.width, pic.height);
  const W = pic.width,
    H = pic.height + top;
  const dark = theme === "Dark";
  function box(x, y, width, height, r, color) {
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, r);
    ctx.fillStyle = color;
    ctx.fill();
  }
  if (background !== "Transparent") {
    if (background === "Solid") ctx.fillStyle = fill;
    else {
      const gradient = ctx.createLinearGradient(0, 0, w, h);
      gradient.addColorStop(0, dark ? "#132543" : "#ffd9af");
      gradient.addColorStop(0.55, dark ? "#645496" : "#f7ae99");
      gradient.addColorStop(1, dark ? "#295b78" : "#bbafed");
      ctx.fillStyle = gradient;
    }
    ctx.fillRect(0, 0, w, h);
  }
  ctx.save();
  ctx.translate(g, g);
  ctx.shadowColor = "rgba(23,20,42,.32)";
  ctx.shadowBlur = 21 * u * ratio;
  ctx.shadowOffsetY = 11 * u * ratio;
  box(0, 0, W, H, 14 * u, dark ? "#242733" : "#f3f4f8");
  ctx.shadowColor = "transparent";
  ctx.clip();
  ctx.drawImage(pic.bitmap, 0, top);
  ctx.fillStyle = dark ? "#151722" : "#d5d6df";
  ctx.fillRect(0, top - Math.max(1, u), W, Math.max(1, u));
  const ink = dark ? "#c1c8dd" : "#576079";
  const mid = top / 2;
  function dot(x, r, color) {
    ctx.beginPath();
    ctx.arc(x * u, mid, r * u, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  for (let i = 0; i < 3; i++)
    dot(
      21 + 16 * i,
      5,
      dark
        ? ["#606a7d", "#778197", "#9aa4b7"][i]
        : ["#a5adc0", "#b9c0cf", "#cbd1dc"][i],
    );
  const wide = W / u >= 560;
  const left = (wide ? 146 : 74) * u;
  const right = W - (wide ? 96 : 45) * u;
  ctx.lineWidth = 1.6 * u;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = ink;
  if (wide) {
    for (const [x, s] of [
      [86, -1],
      [116, 1],
    ]) {
      ctx.beginPath();
      ctx.moveTo((x - s * 4) * u, mid - 6 * u);
      ctx.lineTo((x + s * 2) * u, mid);
      ctx.lineTo((x - s * 4) * u, mid + 6 * u);
      ctx.stroke();
    }
  }
  box(
    left,
    mid - 15 * u,
    right - left,
    30 * u,
    9 * u,
    dark ? "#383e50" : "#ffffff",
  );
  ctx.fillStyle = ink;
  ctx.font = "500 " + 14 * u + "px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(
    headerText(address, (s) => ctx.measureText(s).width, right - left - 24 * u),
    (left + right) / 2,
    mid + u,
  );
  for (const offset of [18, 24, 30]) dot(W / u - offset, 1.7, ink);
  if (wide) {
    ctx.beginPath();
    const x = W - 62 * u;
    ctx.moveTo(x - 6 * u, mid);
    ctx.lineTo(x + 6 * u, mid);
    ctx.moveTo(x, mid - 6 * u);
    ctx.lineTo(x, mid + 6 * u);
    ctx.stroke();
  }
  ctx.restore();
}
