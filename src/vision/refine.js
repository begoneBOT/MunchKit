// These two functions are embedded verbatim in the offline worker. Keep all
// helpers inside each function. Neither operation allocates a display canvas.

// Two back-projection steps anchor the new RGB pixels to the source. Estimate
// the error of each block, then interpolate the corrections at pixel
// centers to avoid adding a visible square pattern. Space is O(source area).
export function fitSource(rgb, rgba, width, height, factor = 4) {
  const stride = width * factor;
  const errors = new Float32Array(width * height * 3);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = y * width + x,
          alpha = rgba[4 * index + 3] / 255;
        for (let c = 0; c < 3; c++) {
          let sum = 0;
          for (let r = 0; r < factor; r++) {
            const pos = ((y * factor + r) * stride + factor * x) * 3 + c;
            sum += rgb[pos] + rgb[pos + 3];
            if (factor === 4) sum += rgb[pos + 6] + rgb[pos + 9];
          }
          const target = rgba[index * 4 + c] * alpha + 255 * (1 - alpha);
          errors[index * 3 + c] = 0.9 * (target - sum / (factor * factor));
        }
      }
    }
    for (let y = 0; y < height * factor; y++) {
      const py = Math.max(0, (y + 0.5) / factor - 0.5),
        top = Math.floor(py),
        fy = py - top;
      const bottom = Math.min(height - 1, top + 1);
      for (let x = 0; x < stride; x++) {
        const px = Math.max(0, (x + 0.5) / factor - 0.5),
          left = Math.floor(px),
          fx = px - left;
        const right = Math.min(width - 1, left + 1);
        const a = (top * width + left) * 3,
          b = (top * width + right) * 3,
          d = (bottom * width + left) * 3,
          e = (bottom * width + right) * 3;
        for (let c = 0; c < 3; c++) {
          const u = errors[a + c] * (1 - fx) + errors[b + c] * fx;
          const v = errors[d + c] * (1 - fx) + errors[e + c] * fx;
          rgb[(y * stride + x) * 3 + c] += u * (1 - fy) + v * fy;
        }
      }
    }
  }
  return rgb;
}

// Edge-aware guided matte. Local linear models use each channel separately
// and give higher-contrast channels more influence near the subject boundary.
// Work at model resolution so a 20 MP photo does not need 20 MP scratch planes.
export function refineMatte(scores, source, side) {
  const n = side * side,
    radius = Math.max(1, Math.round(side / 100));
  const size = 2 * radius + 1,
    eps = 0.001;
  const buffer = () => new Float32Array(n);
  const temp = buffer(),
    guide = buffer(),
    mean = buffer(),
    a = buffer(),
    b = buffer(),
    weight = buffer(),
    total = buffer(),
    sum = buffer(),
    alpha = buffer();
  function pass(input, out, vertical) {
    const delta = vertical ? side : 1;
    for (let row = 0; row < side; row++) {
      const start = vertical ? row : row * side;
      let s = input[start] * (radius + 1);
      for (let i = 1; i <= radius; i++) s += input[start + i * delta];
      for (let i = 0; i < side; i++) {
        out[start + i * delta] = s / size;
        s +=
          input[start + Math.min(side - 1, i + radius + 1) * delta] -
          input[start + Math.max(0, i - radius) * delta];
      }
    }
  }
  function box(input, out) {
    pass(input, temp, false);
    pass(temp, out, true);
  }
  box(scores, alpha);
  for (let c = 0; c < 3; c++) {
    const std = [0.229, 0.224, 0.225][c];
    for (let i = 0; i < n; i++) {
      // A constant shift cancels out of the local regression.
      guide[i] = source[i + c * n] * std;
      a[i] = guide[i] * scores[i];
      b[i] = guide[i] * guide[i];
    }
    box(guide, mean);
    box(a, a);
    box(b, b);
    for (let i = 0; i < n; i++) {
      const variance = Math.max(0, b[i] - mean[i] * mean[i]);
      // Weight coefficients before averaging windows. Doing this afterwards
      // creates a pale ring one radius outside a single-channel edge.
      weight[i] = variance + eps;
      a[i] -= mean[i] * alpha[i];
      b[i] = weight[i] * alpha[i] - a[i] * mean[i];
    }
    box(a, a);
    box(b, b);
    box(weight, weight);
    for (let i = 0; i < n; i++) {
      sum[i] += a[i] * guide[i] + b[i];
      total[i] += weight[i];
    }
  }
  for (let i = 0; i < n; i++)
    scores[i] = Math.min(1, Math.max(0, sum[i] / total[i]));
  return scores;
}

// A second, independent prediction can keep other members of a group or fill
// missing interior detail. Add only very confident foreground, with a smooth
// transition. Average predictions would blur the higher-resolution edge.
export function preserveGroup(detail, context) {
  const side = Math.sqrt(detail.length),
    low = Math.sqrt(context.length);
  if (![side, low].every((n) => Number.isInteger(n) && n > 0))
    throw Error("Invalid mask dimensions.");
  const result = new Float32Array(detail);
  const coord = (x) => Math.max(0, ((x + 0.5) * low) / side - 0.5);
  for (let y = 0; y < side; y++) {
    const py = coord(y),
      top = Math.floor(py),
      bottom = Math.min(top + 1, low - 1),
      fy = py - top;
    for (let x = 0; x < side; x++) {
      const px = coord(x),
        left = Math.floor(px),
        right = Math.min(left + 1, low - 1),
        fx = px - left;
      const a =
        context[top * low + left] * (1 - fx) + context[top * low + right] * fx;
      const b =
        context[bottom * low + left] * (1 - fx) +
        context[bottom * low + right] * fx;
      const t = Math.min(1, Math.max(0, (a * (1 - fy) + b * fy - 0.79) / 0.15));
      const i = y * side + x;
      result[i] = Math.max(detail[i], t * t * (3 - 2 * t));
    }
  }
  return result;
}
