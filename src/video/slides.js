import { mediaWorker } from "../bench/engines.js";

// A loaded desktop may let the canvas clock run well ahead of a software
// WebM recorder. Supply explicit timestamps so each still keeps its hold.
export async function webmSlides(canvas, bitrate, durations, paint, signal) {
  const { width, height } = canvas;
  const config = {
    codec: "vp8",
    width,
    height,
    bitrate,
    framerate: Math.min(30, Math.max(1, 1000 / Math.min(...durations))),
    latencyMode: "quality",
  };
  const support = await VideoEncoder.isConfigSupported(config).catch(
    () => null,
  );
  if (!support?.supported) return null;
  signal.throwIfAborted();
  const blocks = [];
  let error,
    time = 0;
  const encoder = new VideoEncoder({
    output(chunk) {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      blocks.push(bytes);
    },
    error: (e) => {
      error = e;
    },
  });
  const close = () => {
    if (encoder.state !== "closed") encoder.close();
  };
  signal.addEventListener("abort", close, { once: true });
  const deadline = setTimeout(close, 30000);
  try {
    encoder.configure(config);
    for (let i = 0; i < durations.length; i++) {
      signal.throwIfAborted();
      paint(i);
      const duration = Math.round(durations[i] * 1000);
      const frame = new VideoFrame(canvas, { timestamp: time, duration });
      try {
        encoder.encode(frame, { keyFrame: true });
      } finally {
        frame.close();
      }
      await encoder.flush();
      if (error) throw error;
      time += duration;
    }
    if (blocks.length !== durations.length) return null;
  } catch {
    signal.throwIfAborted();
    return null;
  } finally {
    clearTimeout(deadline);
    signal.removeEventListener("abort", close);
    close();
  }
  signal.throwIfAborted();
  const worker = mediaWorker();
  let timer, cancel;
  return new Promise((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(
      () => reject(Error("The WebM file took too long to finish.")),
      30000,
    );
    worker.onmessage = ({ data }) =>
      data.buffer
        ? resolve(new Blob([data.buffer], { type: "video/webm" }))
        : reject(Error(data.error));
    worker.onerror = worker.onmessageerror = () =>
      reject(Error("Could not save this WebM."));
    worker.postMessage(
      { operation: "slides", blocks, durations, width, height },
      blocks.map((b) => b.buffer),
    );
  }).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    worker.terminate();
  });
}
