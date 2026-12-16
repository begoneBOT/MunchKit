const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

// Estimate the scene's translation between two small luminance frames.
// Truncating large residuals limits the influence of moving foreground objects.
export function motion(previous, current, w, h) {
  const radius = Math.min(9, Math.floor(Math.min(w, h) / 6));
  const margin = radius + 1;
  if (radius < 2) return { x: 0, y: 0, reset: true };
  const points = [];
  for (let y = margin; y < h - margin; y += 3) {
    for (let x = margin; x < w - margin; x += 3) {
      const i = y * w + x;
      // Prefer edges over uniform backgrounds.
      if (
        Math.abs(previous[i + 1] - previous[i - 1]) +
          Math.abs(previous[i + w] - previous[i - w]) >=
        12
      )
        points.push(i);
    }
  }
  if (points.length < 24) return { x: 0, y: 0, reset: true };
  function cost(dx, dy) {
    const step = dx + dy * w;
    let sum = 0;
    for (let j = 0; j < points.length; j++) {
      const i = points[j];
      sum += Math.min(40, Math.abs(previous[i] - current[i + step]));
    }
    return sum / points.length;
  }
  const center = cost(0, 0);
  if (center < 0.6) return { x: 0, y: 0, reset: false };
  let best = center,
    bx = 0,
    by = 0;
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const score = cost(dx, dy) + 0.04 * (Math.abs(dx) + Math.abs(dy));
      if (score < best) {
        best = score;
        bx = dx;
        by = dy;
      }
    }
  if (best > 23 || Math.abs(bx) === radius || Math.abs(by) === radius)
    return { x: 0, y: 0, reset: true };
  // Subpixel interpolation around the minimum.
  const zero = cost(bx, by);
  const refine = (a, b) =>
    a + b > 2 * zero + 0.5
      ? clamp((a - b) / (2 * (a + b - 2 * zero)), -0.5, 0.5)
      : 0;
  const x = bx + refine(cost(bx - 1, by), cost(bx + 1, by));
  const y = by + refine(cost(bx, by - 1), cost(bx, by + 1));
  if (best > center * 0.96 && (bx || by)) return { x: 0, y: 0, reset: false };
  return { x, y, reset: false };
}

export function smooth(last, estimate, seconds, damping, bounds) {
  if (estimate.reset || seconds > 0.3) return { x: 0, y: 0 };
  const keep = Math.exp(-seconds / damping);
  return {
    x: clamp(keep * last.x + estimate.x, -bounds.x, bounds.x),
    y: clamp(keep * last.y + estimate.y, -bounds.y, bounds.y),
  };
}

// Measure against a fixed reference, updating it only when the scene
// moves beyond the search window. Incremental estimates alone can drift
// significantly after many subpixel corrections on apparently static shots.
export function tracker(w, h, damping, bounds) {
  const anchor = new Uint8Array(w * h);
  const previous = new Uint8Array(w * h);
  let lastTime = -1,
    relative = { x: 0, y: 0 },
    crop = { x: 0, y: 0 };
  return (current, now) => {
    const dt = now - lastTime;
    if (lastTime < 0 || dt > 0.3 || dt < 0) {
      anchor.set(current);
      relative = crop = { x: 0, y: 0 };
    } else {
      let changed = false;
      for (let i = 0; i < current.length; i++) {
        if (current[i] !== previous[i]) {
          changed = true;
          break;
        }
      }
      if (!changed) return crop;
      const estimate = motion(anchor, current, w, h);
      let delta;
      if (estimate.reset) {
        delta = motion(previous, current, w, h);
        anchor.set(current);
        relative = { x: 0, y: 0 };
      } else {
        delta = { x: estimate.x - relative.x, y: estimate.y - relative.y };
        relative = estimate;
      }
      crop = smooth(crop, delta, dt, damping, bounds);
    }
    lastTime = now;
    previous.set(current);
    return crop;
  };
}

export function stabilizer(area, { margin, damping }) {
  const { w, h, cw, ch } = area;
  const small = document.createElement("canvas");
  const scale = 176 / Math.max(w, h);
  const sw = (small.width = Math.round(w * scale)),
    sh = (small.height = Math.round(h * scale));
  if (Math.min(sw, sh) < 36)
    throw Error(
      "Use a video less than five times as wide as it is tall, or vice versa.",
    );
  const ctx = small.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  const edge = margin / 100;
  // A playing video can advance while the motion search runs. Capture once
  // so the crop always applies to the exact frame used for the estimate.
  const frame = document.createElement("canvas");
  const fw = (frame.width = Math.min(w, Math.ceil(cw / (1 - 2 * edge))));
  const fh = (frame.height = Math.min(h, Math.ceil(ch / (1 - 2 * edge))));
  const snapshot = frame.getContext("2d", { alpha: false });
  const bounds = { x: sw * edge, y: sh * edge };
  const current = new Uint8Array(sw * sh),
    track = tracker(sw, sh, damping, bounds);
  let last = { x: 0, y: 0 },
    time = -1,
    corrected = 0;
  const paint = (out, video) => {
    const now = video.currentTime;
    // The browser may invoke animation callbacks faster than video playback.
    if (now !== time) {
      snapshot.drawImage(video, 0, 0, fw, fh);
      ctx.drawImage(frame, 0, 0, sw, sh);
      const data = ctx.getImageData(0, 0, sw, sh).data;

      for (let i = 0, j = 0; i < current.length; i++, j += 4)
        current[i] = (data[j] + 2 * data[j + 1] + data[j + 2]) >> 2;
      last = track(current, now);
      if (Math.hypot(last.x, last.y) > 0.2) corrected++;
      time = now;
    }
    out.drawImage(
      frame,
      fw * (edge + last.x / sw),
      fh * (edge + last.y / sh),
      fw * (1 - 2 * edge),
      fh * (1 - 2 * edge),
      0,
      0,
      cw,
      ch,
    );
  };
  return {
    paint,
    report: () =>
      corrected
        ? "Motion correction applied to " + corrected + " sampled frames."
        : "No clear translation was detected. Only the crop was applied.",
  };
}
