// Parameters are [label, minimum, maximum, default]. Spatial filters work in
// source pixels so their size stays consistent in a reduced preview.
const threshold = ["Cutoff", 0, 255, 128];
const grid = ["Cell size (px)", 2, 160, 12];
export const effects = {
  Grayscale: null,
  Invert: null,
  Sepia: null,
  Pixelate: grid,
  Blur: ["Radius (px)", 1, 80, 6],
  Sharpen: ["Strength (%)", 1, 300, 80],
  Duotone: null,
  Colorize: null,
  Gamma: ["Gamma × 100", 10, 400, 160],
  Hue: ["Rotation (degrees)", -180, 180, 90],
  Grain: ["Amount", 1, 128, 25],
  Posterize: ["Levels per channel", 2, 32, 5],
  Threshold: threshold,
  Solarize: threshold,
  Emboss: null,
  Edges: null,
  Sketch: null,
  Halftone: grid,
  Vignette: null,
  "Remove solid color": ["Tolerance", 0, 255, 24],
};
const luminance = (r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722;
const unpack = (hex) =>
  hex
    .slice(1)
    .match(/../g)
    .map((v) => parseInt(v, 16));
function blur(data, w, h, radius) {
  // Separable, sliding-window box blur with alpha-weighted colors.
  const temp = new Uint8ClampedArray(data.length);
  function pass(source, target, rows, length, step, stride) {
    for (let y = 0; y < rows; y++) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0,
        count = 0;
      function update(x, direction) {
        if (x < 0 || x >= length) return;
        const i = y * stride + x * step,
          weight = source[i + 3] * direction;
        r += source[i] * weight;
        g += source[i + 1] * weight;
        b += source[i + 2] * weight;
        a += weight;
        count += direction;
      }
      for (let x = 0; x < radius; x++) update(x, 1);
      for (let x = 0; x < length; x++) {
        update(x + radius, 1);
        update(x - radius - 1, -1);
        const i = y * stride + x * step;
        target[i] = a ? r / a : 0;
        target[i + 1] = a ? g / a : 0;
        target[i + 2] = a ? b / a : 0;
        target[i + 3] = a / count;
      }
    }
  }
  pass(data, temp, h, w, 4, w * 4);
  pass(temp, data, w, h, w * 4, 4);
}
function mosaic(data, w, h, size, dots) {
  for (let y = 0; y < h; y += size)
    for (let x = 0; x < w; x += size) {
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      const right = Math.min(w, x + size),
        bottom = Math.min(h, y + size);
      for (let j = y; j < bottom; j++)
        for (let i = x; i < right; i++) {
          const k = 4 * (j * w + i),
            weight = data[k + 3];
          r += data[k] * weight;
          g += data[k + 1] * weight;
          b += data[k + 2] * weight;
          a += weight;
        }
      if (!a) continue;
      r /= a;
      g /= a;
      b /= a;
      const radius2 = (1 - luminance(r, g, b) / 255) * 0.5;
      for (let j = y; j < bottom; j++)
        for (let i = x; i < right; i++) {
          const k = 4 * (j * w + i);
          if (dots) {
            const d =
              ((i - x + 0.5) / (right - x) - 0.5) ** 2 +
              ((j - y + 0.5) / (bottom - y) - 0.5) ** 2;
            data[k] = data[k + 1] = data[k + 2] = d < radius2 ? 0 : 255;
          } else {
            data[k] = r;
            data[k + 1] = g;
            data[k + 2] = b;
          }
        }
    }
}
export function filterPixels(
  { width: w, height: h, data: d },
  name,
  p,
  shadow = "#151343",
  light = "#ffd893",
) {
  if (name === "Blur") return blur(d, w, h, p);
  if (name === "Pixelate" || name === "Halftone")
    return mosaic(d, w, h, p, name === "Halftone");
  const low = unpack(shadow),
    high = unpack(light);
  const c = Math.cos((p * Math.PI) / 180),
    s = Math.sin((p * Math.PI) / 180);
  const src = ["Edges", "Emboss", "Sketch", "Sharpen"].includes(name)
    ? d.slice()
    : null;
  const gray = (i) => luminance(src[i], src[i + 1], src[i + 2]);
  let seed = 1234567;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4,
        r = d[i],
        g = d[i + 1],
        b = d[i + 2],
        l = luminance(r, g, b);
      switch (name) {
        case "Grayscale":
          d[i] = d[i + 1] = d[i + 2] = l;
          break;
        case "Invert":
          d[i] = 255 - r;
          d[i + 1] = 255 - g;
          d[i + 2] = 255 - b;
          break;
        case "Sepia":
          d[i] = 0.393 * r + 0.769 * g + 0.189 * b;
          d[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b;
          d[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b;
          break;
        case "Gamma":
          for (let k = i; k < i + 3; k++)
            d[k] = 255 * Math.pow(d[k] / 255, 100 / p);
          break;
        case "Hue":
          d[i] = l + (r - l) * c + (-0.213 * r - 0.715 * g + 0.928 * b) * s;
          d[i + 1] = l + (g - l) * c + (0.143 * r + 0.14 * g - 0.283 * b) * s;
          d[i + 2] = l + (b - l) * c + (-0.787 * r + 0.715 * g + 0.072 * b) * s;
          break;
        case "Duotone":
        case "Colorize":
          for (let k = 0; k < 3; k++) {
            const floor = name === "Colorize" ? 0 : low[k];
            d[i + k] = floor + ((high[k] - floor) * l) / 255;
          }
          break;
        case "Grain": {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          const n = p * (seed / 2147483648 - 1);
          d[i] += n;
          d[i + 1] += n;
          d[i + 2] += n;
          break;
        }
        case "Posterize":
          for (let k = i; k < i + 3; k++)
            d[k] = (Math.round((d[k] * (p - 1)) / 255) * 255) / (p - 1);
          break;
        case "Threshold":
          d[i] = d[i + 1] = d[i + 2] = l >= p ? 255 : 0;
          break;
        case "Solarize":
          for (let k = i; k < i + 3; k++) if (d[k] >= p) d[k] = 255 - d[k];
          break;
        case "Vignette": {
          const t = ((x + 0.5) / w - 0.5) ** 2 + ((y + 0.5) / h - 0.5) ** 2;
          const factor = Math.max(0, 1 - 3.8 * t * t);
          d[i] *= factor;
          d[i + 1] *= factor;
          d[i + 2] *= factor;
          break;
        }
        case "Remove solid color":
          if (
            Math.max(
              Math.abs(r - low[0]),
              Math.abs(g - low[1]),
              Math.abs(b - low[2]),
            ) <= p
          )
            d[i + 3] = 0;
          break;
        case "Edges":
        case "Sketch":
        case "Emboss":
        case "Sharpen": {
          const left = x ? i - 4 : i,
            right = x < w - 1 ? i + 4 : i,
            top = y ? i - w * 4 : i,
            bottom = y < h - 1 ? i + w * 4 : i;
          if (name === "Sharpen") {
            for (let k = 0; k < 3; k++)
              d[i + k] +=
                (p / 100) *
                (4 * src[i + k] -
                  src[left + k] -
                  src[right + k] -
                  src[top + k] -
                  src[bottom + k]);
          } else {
            const dx = gray(right) - gray(left),
              dy = gray(bottom) - gray(top);
            const edge = Math.sqrt(dx * dx + dy * dy);
            d[i] =
              d[i + 1] =
              d[i + 2] =
                name === "Emboss"
                  ? 128 + (dx + dy) / 2
                  : name === "Edges"
                    ? edge
                    : 255 - edge;
          }
          break;
        }
        default:
          throw Error("Choose an effect.");
      }
    }
}

export function palette(data, count) {
  // Rank 4-bit RGB bins by visible coverage, return each bin's weighted mean.
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (!a) continue;
    const key =
      ((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4);
    let bin = bins.get(key);
    if (!bin) {
      bin = [0, 0, 0, 0];
      bins.set(key, bin);
    }
    for (let k = 0; k < 3; k++) bin[k] += a * data[i + k];
    bin[3] += a;
  }
  return [...bins.values()]
    .sort((a, b) => b[3] - a[3])
    .slice(0, count)
    .map(
      (bin) =>
        "#" +
        bin
          .slice(0, 3)
          .map((x) =>
            Math.round(x / bin[3])
              .toString(16)
              .padStart(2, "0"),
          )
          .join(""),
    );
}
export function ascii({ data, width }, inverse) {
  const ramp = " .:-=+*#%@";
  let out = "";
  for (let i = 0; i < data.length; i += 4) {
    const light = luminance(data[i], data[i + 1], data[i + 2]) / 255;
    out +=
      ramp[
        Math.round((((inverse ? light : 1 - light) * data[i + 3]) / 255) * 9)
      ];
    if ((i / 4 + 1) % width === 0) out += "\n";
  }
  return out;
}
