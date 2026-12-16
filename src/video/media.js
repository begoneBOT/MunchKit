import { webmSlides } from "./slides.js";
import { finalizeRecording } from "./recording.js";
import { drawFrame, bitrate } from "./layout.js";

export function formats(rec = globalThis.MediaRecorder) {
  const types = ["video/webm", "video/mp4"];
  return types.filter((type) => rec?.isTypeSupported?.(type));
}

function waitMedia(video, event, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timeout = setTimeout(
      () => done(Error("Playback timed out. Try another clip.")),
      15000,
    );
    function done(error) {
      clearTimeout(timeout);
      video.removeEventListener(event, ready);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", abort);
      error ? reject(error) : resolve();
    }
    function abort() {
      done(signal.reason);
    }
    function failed() {
      done(
        Error(
          "Could not read this video. Choose a clip this browser can play.",
        ),
      );
    }
    function ready() {
      done();
    }
    video.addEventListener(event, ready);
    video.addEventListener("error", failed);
    signal.addEventListener("abort", abort);
  });
}

export async function seek(video, time, signal) {
  signal.throwIfAborted();
  if (video.currentTime === time && !video.seeking && video.readyState >= 2)
    return;
  const done = waitMedia(video, "seeked", signal);
  video.currentTime = time;
  await done;
}
export function detach(video) {
  video.pause();
  video.removeAttribute("src");
  video.srcObject = null;
  video.load();
}

export async function loadVideo(video, url, signal, requirePicture = true) {
  video.playsInline = true;
  video.preload = "auto";
  const ready = waitMedia(video, "loadeddata", signal);
  video.src = url;
  await ready;
  // Live WebM recordings can lack container duration. Some players discover it on seek.
  if (video.duration === Infinity) {
    await seek(video, 1e9, signal);
    await seek(video, 0, signal);
  }
  if (
    !Number.isFinite(video.duration) ||
    !video.duration ||
    (requirePicture && !video.videoWidth)
  )
    throw Error(
      requirePicture
        ? "Use a video with a readable duration and picture."
        : "Use a recording with a readable duration.",
    );
}

export function stopTracks(stream) {
  stream?.getTracks().forEach((t) => t.stop());
}

// All exports and device recordings share the same byte limit and cleanup path.
export function capture(stream, type, bps, signal, begin) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const recorder = new MediaRecorder(stream, {
      mimeType: type,
      videoBitsPerSecond: bps,
      audioBitsPerSecond: 128000,
    });
    let bytes = 0,
      reason = null;
    const chunks = [];
    const stop = (error) => {
      if (error) reason = error;
      if (recorder.state !== "inactive") recorder.stop();
    };
    const abort = () => {
      reject(signal.reason);
      stop(signal.reason);
    };
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      bytes += e.data.size;
      if (bytes > 120 * 1024 ** 2)
        stop(
          Error(
            "Recording reached 120 MiB. Choose a shorter clip or lower bitrate.",
          ),
        );
      else chunks.push(e.data);
    };
    recorder.onerror = (e) =>
      stop(e.error || Error("Recording failed. Try another format."));
    recorder.onstop = () => {
      signal.removeEventListener("abort", abort);
      if (reason) return reject(reason);
      const mime = (chunks[0]?.type || recorder.mimeType || type).split(";")[0];
      if (!chunks.length)
        return reject(
          Error(
            "No frames were captured. Try a longer clip or a different format.",
          ),
        );
      resolve(finalizeRecording(new Blob(chunks, { type: mime }), signal));
    };
    recorder.start(1000);
    signal.addEventListener("abort", abort, { once: true });
    try {
      begin(stop);
    } catch (error) {
      stop(error);
    }
  });
}

// A canvas capture stream produces frames only when the canvas changes.
// Redraw through the end of each still. Otherwise the last slide can become
// a single 33 ms sample even if its requested hold is several seconds.
export async function captureSlides(
  canvas,
  type,
  bps,
  fps,
  durations,
  paint,
  signal,
) {
  signal.throwIfAborted();
  if (
    type === "video/webm" &&
    globalThis.VideoEncoder?.isConfigSupported &&
    globalThis.VideoFrame
  ) {
    const result = await webmSlides(canvas, bps, durations, paint, signal);
    if (result) return result;
    signal.throwIfAborted();
  }
  paint(0);
  const stream = canvas.captureStream(fps);
  let frame, hidden;
  try {
    return await capture(stream, type, bps, signal, (stop) => {
      let start,
        i = 0,
        end = durations[0];
      const tick = (now) => {
        if (signal.aborted) return;
        start ??= now;
        while (now - start >= end) {
          if (++i === durations.length) return stop();
          end += durations[i];
        }
        try {
          paint(i);
          frame = requestAnimationFrame(tick);
        } catch (e) {
          stop(e);
        }
      };
      hidden = () => {
        if (document.hidden) {
          cancelAnimationFrame(frame);
          stop(Error("Keep this tab visible during export."));
        }
      };
      document.addEventListener("visibilitychange", hidden);
      if (document.hidden) hidden();
      else frame = requestAnimationFrame(tick);
    });
  } finally {
    if (hidden) document.removeEventListener("visibilitychange", hidden);
    cancelAnimationFrame(frame);
    stopTracks(stream);
  }
}

export async function transcode(
  url,
  canvas,
  area,
  p,
  range,
  signal,
  progress,
  file,
  effects = {},
) {
  const video = document.createElement("video");
  const ctx = canvas.getContext("2d");
  if (!canvas.captureStream)
    throw Error("Canvas recording is unavailable here.");
  if (!p.mute && !globalThis.AudioContext)
    throw Error("Audio processing is unavailable. Choose Mute to continue.");
  let audio, source, dest, stream, timer, paint;
  const cleanup = () => {
    clearTimeout(timer);
    cancelAnimationFrame(paint);
    video.pause();
    stopTracks(stream);
    stopTracks(dest?.stream);
    source?.disconnect();
    if (audio && audio.state !== "closed") audio.close().catch(() => {});
    audio = null;
  };
  signal.addEventListener("abort", cleanup, { once: true });
  try {
    // Some playback engines (notably WebKit for WebM) expose a silent
    // MediaElementSource even when the file contains a valid audio track.
    // Decode a bounded soundtrack independently on these engines.
    const independent =
      !p.mute &&
      (!!effects.soundtrack || typeof video.captureStream !== "function");
    video.muted = p.mute || independent;
    if (!p.mute) {
      audio = new AudioContext();
      await audio.resume();
      signal.throwIfAborted();
      if (!independent) source = audio.createMediaElementSource(video);
      dest = audio.createMediaStreamDestination();
      source?.connect(dest);
    }
    await loadVideo(video, url, signal);
    if (independent && effects.soundtrack) {
      source = audio.createBufferSource();
      source.buffer = effects.soundtrack;
      source.connect(dest);
    } else if (independent && video.audioTracks?.length !== 0) {
      if (video.duration > 180)
        throw Error(
          "To keep sound in this browser, use a source up to 180 seconds or select Mute.",
        );
      const data = await file.arrayBuffer();
      signal.throwIfAborted();
      const buffer = await audio.decodeAudioData(data).catch(() => {
        throw Error(
          "Could not decode this soundtrack. Choose Mute for video only.",
        );
      });
      signal.throwIfAborted();
      source = audio.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = range.speed;
      source.connect(dest);
    }
    await seek(video, range.start, signal);
    video.playbackRate = range.speed;
    const draw = () => {
      if (effects.paint) effects.paint(ctx, video);
      else drawFrame(ctx, video, area, p, video.currentTime);
      progress((video.currentTime - range.start) / (range.end - range.start));
    };
    draw();
    stream = canvas.captureStream(30);
    if (dest) stream.addTrack(dest.stream.getAudioTracks()[0]);
    return await capture(
      stream,
      p.type,
      bitrate(p, range.seconds),
      signal,
      (stop) => {
        let finished = false;
        const finish = (err) => {
          if (finished) return;
          finished = true;
          video.pause();
          cancelAnimationFrame(paint);
          stop(err);
        };
        const tick = () => {
          if (finished || signal.aborted) return;
          if (video.ended || video.currentTime >= range.end) return finish();
          try {
            draw();
            paint = requestAnimationFrame(tick);
          } catch (e) {
            finish(e);
          }
        };
        video.onended = () => finish();
        video.onerror = () =>
          finish(Error("Playback stopped before the export finished."));
        const hidden = () => {
          if (document.hidden)
            finish(Error("Keep this tab visible during export."));
        };
        document.addEventListener("visibilitychange", hidden, { signal });
        timer = setTimeout(
          () => finish(Error("Export stalled. Try a shorter section.")),
          (range.seconds + 15) * 1000,
        );
        video
          .play()
          .then(() => {
            if (finished || signal.aborted) return;
            if (independent && source)
              source.start(0, range.start, range.end - range.start);
            tick();
          })
          .catch(finish);
      },
    );
  } finally {
    signal.removeEventListener("abort", cleanup);
    cleanup();
    video.onerror = null;
    video.onended = null;
    detach(video);
  }
}
