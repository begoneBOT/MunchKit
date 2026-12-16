// Only inspect MP4s produced by this app's MediaRecorder. On stop WebKit
// occasionally puts a negative final sample duration (−1, −4…) in the unsigned
// trun field. At 600 ticks per second, that extends playback by 83 days.
// Keep the final sample and use one tick, like neighboring flush samples.
// Touch neither payloads nor byte offsets. Leave other layouts unchanged.
const type = (view, offset) =>
  String.fromCharCode(
    ...[0, 1, 2, 3].map((n) => view.getUint8(offset + 4 + n)),
  );

function boxes(view, start, end) {
  const result = [];
  while (start + 8 <= end) {
    const size = view.getUint32(start);
    if (size < 8 || start + size > end) return [];
    result.push({
      type: type(view, start),
      start: start + 8,
      end: start + size,
    });
    start += size;
  }
  return start === end ? result : [];
}

function correctFragment(view) {
  let changed = false;
  for (const box of boxes(view, 8, view.byteLength)) {
    if (box.type !== "traf") continue;
    const run = boxes(view, box.start, box.end)
      .filter((b) => b.type === "trun")
      .at(-1);
    if (!run || run.end - run.start < 12) continue;
    const flags = view.getUint32(run.start) & 0xffffff;
    const samples = view.getUint32(run.start + 4);
    if (!samples || !(flags & 0x100) || flags & ~0xf05) continue;
    const base = run.start + 8 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0);
    const stride =
      4 +
      (flags & 0x200 ? 4 : 0) +
      (flags & 0x400 ? 4 : 0) +
      (flags & 0x800 ? 4 : 0);
    if (base + samples * stride !== run.end) continue;
    const final = run.end - stride;
    if (view.getUint32(final) >= 0xffff0000) {
      view.setUint32(final, 1);
      changed = true;
    }
  }
  return changed;
}

export async function finalizeRecording(blob, signal) {
  if (blob.type !== "video/mp4") return blob;
  let last,
    at = 0;
  // Read only the small box headers and the final fragment's metadata.
  for (let count = 0; count < 1024 && at + 8 <= blob.size; count++) {
    signal?.throwIfAborted();
    const header = new DataView(await blob.slice(at, at + 8).arrayBuffer());
    const size = header.getUint32(0);
    if (size < 8 || at + size > blob.size) return blob;
    if (type(header, 0) === "moof") last = { start: at, end: at + size };
    at += size;
  }
  if (at !== blob.size || !last || last.end - last.start > 1024 ** 2)
    return blob;
  const fragment = await blob.slice(last.start, last.end).arrayBuffer();
  if (!correctFragment(new DataView(fragment))) return blob;
  return new Blob([blob.slice(0, last.start), fragment, blob.slice(last.end)], {
    type: blob.type,
  });
}
