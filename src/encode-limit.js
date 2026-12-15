// Keep only verified candidates. Browser quality scales are not strictly monotonic.
export async function encodeLimited(encode, mime, quality, limit, active) {
  let best = null,
    low = 1,
    high = quality;
  while (low <= high) {
    const mid = limit ? Math.floor((low + high) / 2) : high;
    const blob = await encode(mid / 100);
    if (!active()) return null;
    if (!blob || blob.type !== mime) return { blob };
    if (!limit || blob.size <= limit) {
      best = { blob, quality: mid };
      if (!limit || mime === "image/png") break;
      low = mid + 1;
    } else {
      if (mime === "image/png") break;
      high = mid - 1;
    }
  }
  if (!best)
    throw Error(
      "Could not meet this limit. Reduce the width, raise the limit or try a different format.",
    );
  return best;
}
