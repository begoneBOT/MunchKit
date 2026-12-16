// Rotate, mirror in the viewer's coordinate system and center the resulting crop.
// Composing this in one draw avoids a second full-size intermediate canvas.
export const turns = ["None", "90° clockwise", "180°", "90° counterclockwise"];
export const mirrors = ["None", "Horizontal", "Vertical", "Both"];
export const ratios = [
  "Keep entire image",
  "1:1",
  "4:5",
  "3:2",
  "4:3",
  "16:9",
  "9:16",
];

export function outputSize(width, height, max) {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 40000000 ||
    Math.max(width, height) > 16000
  )
    throw Error("Use up to 40 megapixels and 16,000 pixels per side.");
  if (max && (!Number.isInteger(max) || max < 1 || max > 8192))
    throw Error("Use an edge of 1 to 8,192 pixels.");
  const s = max ? Math.min(1, max / Math.max(width, height)) : 1;
  const w = Math.max(1, Math.round(width * s)),
    h = Math.max(1, Math.round(height * s));
  if (w * h > 20000000 || Math.max(w, h) > 8192)
    throw Error(
      "Set a smaller maximum edge. Output limit is 20 MP and 8,192 px per side.",
    );
  return [w, h];
}

export function planTransform(
  image,
  { turn = 0, mirror = 0, crop = 0, edge = 0 } = {},
) {
  for (const [idx, options] of [
    [turn, turns],
    [mirror, mirrors],
    [crop, ratios],
  ]) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= options.length)
      throw Error("Choose an available transform.");
  }
  const { width, height } = image;
  // Check the decoder's full input budget even if only a small crop is requested.
  outputSize(width, height, 1);
  const swap = turn % 2 === 1;
  let croppedWidth = swap ? height : width,
    croppedHeight = swap ? width : height;
  if (crop) {
    const [a, b] = ratios[crop].split(":").map(Number);
    croppedWidth = Math.min(croppedWidth, (croppedHeight * a) / b);
    croppedHeight = Math.min(croppedHeight, (croppedWidth * b) / a);
    if (croppedWidth < 1 || croppedHeight < 1)
      throw Error("That image is too small for this crop.");
  }
  const sourceWidth = swap ? croppedHeight : croppedWidth;
  const sourceHeight = swap ? croppedWidth : croppedHeight;
  const [w, h] = outputSize(croppedWidth, croppedHeight, edge);
  return {
    x: (width - sourceWidth) / 2,
    y: (height - sourceHeight) / 2,
    sourceWidth,
    sourceHeight,
    w,
    h,
    turn,
    flipX: !!(mirror & 1),
    flipY: !!(mirror & 2),
  };
}

export function paintTransform(canvas, img, plan, flatten, previewEdge = 0) {
  const { x, y, sourceWidth, sourceHeight, turn, flipX, flipY } = plan;
  const [w, h] = previewEdge
    ? outputSize(plan.w, plan.h, previewEdge)
    : [plan.w, plan.h];
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Choose a smaller edge.");
  if (flatten) {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingQuality = "high";
  const swap = turn % 2 === 1,
    dw = swap ? h : w,
    dh = swap ? w : h;
  // Integral quarter-turn matrices avoid interpolation at transparent edges.
  const [a, b, c, d] = [
    [1, 0, 0, 1],
    [0, 1, -1, 0],
    [-1, 0, 0, -1],
    [0, -1, 1, 0],
  ][turn];
  const sx = flipX ? -1 : 1,
    sy = flipY ? -1 : 1;
  ctx.setTransform(a * sx, b * sy, c * sx, d * sy, w / 2, h / 2);
  ctx.drawImage(img, x, y, sourceWidth, sourceHeight, -dw / 2, -dh / 2, dw, dh);
}
