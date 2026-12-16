import { PDFDocument } from "pdf-lib";
import { encodeLimited } from "../encode-limit.js";

// Points are fractions along the source edges in clockwise order.
export const fullFrame = () => [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

export function mapping(points) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = points;
  for (let i = 0; i < 4; i++) {
    const [x, y] = points[i],
      [b, c] = points[(i + 1) % 4],
      [d, e] = points[(i + 2) % 4];
    if (
      ![x, y].every((v) => v >= 0 && v <= 1) ||
      (b - x) * (e - y) - (c - y) * (d - x) < 0.0001
    )
      throw Error(
        "Keep the four corners in clockwise order, with each corner outside the other three.",
      );
  }
  const dx = x0 - x1 + x2 - x3,
    dy = y0 - y1 + y2 - y3;
  const det = (x1 - x2) * (y3 - y2) - (x3 - x2) * (y1 - y2);
  const g = (dx * (y3 - y2) - dy * (x3 - x2)) / det;
  const h = (dy * (x1 - x2) - dx * (y1 - y2)) / det;
  return [
    x1 * (1 + g) - x0,
    x3 * (1 + h) - x0,
    x0,
    y1 * (1 + g) - y0,
    y3 * (1 + h) - y0,
    y0,
    g,
    h,
  ];
}

export function scanSize(points, w, h, longest) {
  const edge = (a, b) =>
    Math.hypot(
      (points[a][0] - points[b][0]) * w,
      (points[a][1] - points[b][1]) * h,
    );
  const W = Math.max(edge(0, 1), edge(2, 3)),
    H = Math.max(edge(1, 2), edge(3, 0));
  const s = Math.min(1, longest / Math.max(W, H));
  return [Math.max(1, Math.round(s * W)), Math.max(1, Math.round(s * H))];
}

// Inverse perspective projection at pixel centers followed by bilinear sampling.
// The caller composites transparency over white and applies masks first.
export function rectify(src, target, points, mode, contrast, cutoff) {
  const [a, b, c, d, e, f, g, h] = mapping(points);
  const { data: p, width: w, height: H } = src;
  const { data: out, width, height } = target;
  for (let y = 0; y < height; y++) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5) / width,
        div = g * u + h * v + 1;
      const sx = Math.min(
        w - 1,
        Math.max(0, ((a * u + b * v + c) * w) / div - 0.5),
      );
      const sy = Math.min(
        H - 1,
        Math.max(0, ((d * u + e * v + f) * H) / div - 0.5),
      );
      const ix = Math.floor(sx),
        iy = Math.floor(sy);
      const fx = sx - ix,
        fy = sy - iy;
      const i = (iy * w + ix) * 4,
        j = ix < w - 1 ? i + 4 : i,
        row = iy < H - 1 ? w * 4 : 0;
      const o = (y * width + x) * 4;
      for (let k = 0; k < 3; k++) {
        const top = p[i + k] * (1 - fx) + p[j + k] * fx;
        const bottom = p[i + row + k] * (1 - fx) + p[j + row + k] * fx;
        out[o + k] =
          ((top * (1 - fy) + bottom * fy - 128) * contrast) / 100 + 128;
      }
      if (mode !== "Color") {
        const l = out[o] * 0.2126 + out[o + 1] * 0.7152 + out[o + 2] * 0.0722;
        out[o] =
          out[o + 1] =
          out[o + 2] =
            mode === "Grayscale" ? l : l >= cutoff ? 255 : 0;
      }
      out[o + 3] = 255;
    }
  }
}

export function placement(w, h, x, y, boxWidth, boxHeight) {
  const scale = Math.min(boxWidth / w, boxHeight / h);
  return {
    x: x + (boxWidth - w * scale) / 2,
    y: y + (boxHeight - h * scale) / 2,
    width: w * scale,
    height: h * scale,
  };
}

export async function makePDF(
  images,
  { id, paper, footer },
  active = () => true,
) {
  const doc = await PDFDocument.create();
  const [width, height] = paper === "Letter" ? [612, 792] : [595.28, 841.89];
  const stamp = footer ? await doc.embedPng(footer) : null;
  let page;
  const gap = 18,
    pad = 32,
    base = pad + (stamp ? 72 : 0);
  const slot = (height - base - pad - gap) / 2;
  for (let i = 0; i < images.length; i++) {
    if (!active()) return null;
    if (!id || i === 0) {
      page = doc.addPage([width, height]);
      if (stamp)
        page.drawImage(
          stamp,
          placement(stamp.width, stamp.height, pad, pad, width - 2 * pad, 64),
        );
    }
    const photo = await doc.embedJpg(images[i]);
    const pos = id
      ? placement(
          photo.width,
          photo.height,
          pad,
          base + (1 - i) * (slot + gap),
          width - 2 * pad,
          slot,
        )
      : placement(
          photo.width,
          photo.height,
          pad,
          base,
          width - 2 * pad,
          height - base - pad,
        );
    page.drawImage(photo, pos);
  }
  if (!active()) return null;
  return new Blob([await doc.save()], { type: "application/pdf" });
}

export async function fitPDF(render, limit, active) {
  const result = await encodeLimited(
    render,
    "application/pdf",
    92,
    limit,
    active,
  );
  if (!result || !active()) return null;
  const { blob, quality } = result;
  if (
    !blob?.size ||
    blob.type !== "application/pdf" ||
    (limit && blob.size > limit)
  )
    throw Error("Could not make a PDF within that size.");
  return { blob, quality };
}
