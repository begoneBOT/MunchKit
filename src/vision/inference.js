// COCO categories in the 80 class columns shared by all three YOLOX models.
export const categories =
  "person|bicycle|car|motorcycle|airplane|bus|train|truck|boat|traffic light|fire hydrant|stop sign|parking meter|bench|bird|cat|dog|horse|sheep|cow|elephant|bear|zebra|giraffe|backpack|umbrella|handbag|tie|suitcase|frisbee|skis|snowboard|sports ball|kite|baseball bat|baseball glove|skateboard|surfboard|tennis racket|bottle|wine glass|cup|fork|knife|spoon|bowl|banana|apple|sandwich|orange|broccoli|carrot|hot dog|pizza|donut|cake|chair|couch|potted plant|bed|dining table|toilet|tv|laptop|mouse|remote|keyboard|cell phone|microwave|oven|toaster|sink|refrigerator|book|clock|vase|scissors|teddy bear|hair drier|toothbrush".split(
    "|",
  );
export const SIDE = 416,
  MASK = 320;
export function inputChannels(rgba, detect, fixedRange = false) {
  const count = rgba.length / 4;
  const floats = new Float32Array(count * 3);
  if (detect) {
    // YOLOX uses raw BGR values in contiguous channel planes.
    for (let i = 0; i < count; i++) {
      floats[i] = rgba[i * 4 + 2];
      floats[i + count] = rgba[i * 4 + 1];
      floats[i + 2 * count] = rgba[i * 4];
    }
  } else {
    let max = fixedRange ? 255 : 1;
    for (let i = 0; i < rgba.length; i += 4)
      max = Math.max(max, rgba[i], rgba[i + 1], rgba[i + 2]);
    for (let i = 0; i < count; i++) {
      floats[i] = (rgba[i * 4] / max - 0.485) / 0.229;
      floats[i + count] = (rgba[i * 4 + 1] / max - 0.456) / 0.224;
      floats[i + 2 * count] = (rgba[i * 4 + 2] / max - 0.406) / 0.225;
    }
  }
  return floats;
}
export function prepare(bitmap, detect, size = detect ? SIDE : MASK) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Image preparation failed.");
  const ratio = size / Math.max(bitmap.width, bitmap.height);
  const w = detect ? Math.max(1, Math.floor(bitmap.width * ratio)) : size;
  const h = detect ? Math.max(1, Math.floor(bitmap.height * ratio)) : size;
  ctx.fillStyle = detect ? "#727272" : "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, 0, 0, w, h);
  const input = inputChannels(
    ctx.getImageData(0, 0, size, size).data,
    detect,
    size !== MASK,
  );
  canvas.width = 0;
  return { size, input };
}
const clamp = (v, max) => Math.max(0, Math.min(max, v));
function matches(a, b) {
  if (a.label !== b.label) return false;
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return false;
  return (w * h) / (a.width * a.height + b.width * b.height - w * h) > 0.45;
}
export function detectionCount(size) {
  return (size / 32) ** 2 * 21;
}
export function boxes(values, width, height, inputSize = SIDE) {
  if (
    ![SIDE, 640].includes(inputSize) ||
    values.length !== detectionCount(inputSize) * 85
  )
    throw Error("Unexpected detection output.");
  const scale = Math.max(width, height) / inputSize;
  const candidates = [];
  let offset = 0;
  for (const stride of [8, 16, 32]) {
    const side = inputSize / stride;
    for (let row = 0; row < side; row++)
      for (let col = 0; col < side; col++, offset += 85) {
        const object = values[offset + 4];
        if (!(object >= 0.1)) continue;
        let best = 0;
        for (let c = 1; c < categories.length; c++)
          if (values[offset + 5 + c] > values[offset + 5 + best]) best = c;
        const confidence = object * values[offset + 5 + best];
        if (!(confidence >= 0.1 && confidence <= 1)) continue;
        const cx = (values[offset] + col) * stride * scale,
          cy = (values[offset + 1] + row) * stride * scale;
        const dx = (Math.exp(values[offset + 2]) * stride * scale) / 2,
          dy = (Math.exp(values[offset + 3]) * stride * scale) / 2;
        const x = clamp(Math.floor(cx - dx), width),
          y = clamp(Math.floor(cy - dy), height);
        const right = clamp(Math.ceil(cx + dx), width),
          bottom = clamp(Math.ceil(cy + dy), height);
        if (!(right > x && bottom > y)) continue;
        candidates.push({
          label: categories[best],
          confidence,
          x,
          y,
          width: right - x,
          height: bottom - y,
        });
      }
  }
  candidates.sort((a, b) => b.confidence - a.confidence);
  const result = [];
  for (const item of candidates) {
    if (!result.some((prev) => matches(prev, item))) result.push(item);
    if (result.length === 100) break;
  }
  return result;
}

export function opacity(scores, center, softness) {
  let min = 1,
    max = 0;
  for (const v of scores) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  if (!Number.isFinite(max - min))
    throw Error("Invalid mask returned by the model.");
  const output = new Uint8ClampedArray(scores.length);
  for (let i = 0; i < scores.length; i++) {
    const normalized =
      max - min > 0.01 ? (scores[i] - min) / (max - min) : scores[i];
    const f = softness
      ? (normalized - center) / softness + 0.5
      : Number(normalized >= center);
    output[i] = f * 255;
  }
  return output;
}
