import { decode, decodeError, audioAdapter, maxOutput } from "./codec.js";
import {
  Output,
  Mp4OutputFormat,
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedVideoPacketSource,
  EncodedPacket,
} from "mediabunny";

async function mux(video, audio) {
  const target = new BufferTarget(),
    output = new Output({ format: new Mp4OutputFormat(), target });
  const picture = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(picture);
  let sound;
  if (audio.length) {
    sound = new EncodedAudioPacketSource("aac");
    output.addAudioTrack(sound);
  }
  await output.start();
  async function drain(source, frames) {
    if (!source) return;
    for (const pair of frames) await source.add(...pair);
    source.close();
  }
  await Promise.all([drain(picture, video), drain(sound, audio)]);
  await output.finalize();
  if (!target.buffer?.byteLength || target.buffer.byteLength > maxOutput)
    throw Error("The output was empty or exceeded 48 MiB. Try a shorter clip.");
  return target.buffer;
}

async function run(binary, input) {
  const m = await decode(binary, input);
  const [width, height, sampleRate, channels, duration, framerate] = [
    0, 1, 2, 3, 4, 5,
  ].map(m.meta);
  if (!Number.isFinite(framerate) || framerate < 1 || framerate > 60)
    throw Error("Use a clip with a known frame rate between 1 and 60 fps.");
  const adapter = audioAdapter(sampleRate, channels);
  const vc = {
    width,
    height,
    codec:
      width * height * framerate > 1920 * 1080 * 30
        ? "avc1.42002a"
        : "avc1.420028",
    bitrate: Math.min(
      5000000,
      Math.max(900000, Math.round(width * height * framerate * 0.18)),
    ),
    framerate,
    latencyMode: "quality",
    avc: { format: "avc" },
  };
  const ac = {
    sampleRate: adapter.rate,
    numberOfChannels: channels,
    codec: "mp4a.40.2",
    bitrate: channels === 1 ? 64000 : 128000,
  };
  if (
    !self.VideoEncoder ||
    !(await VideoEncoder.isConfigSupported(vc)).supported
  )
    throw Error(
      "This browser cannot encode this picture as H.264. Try a current desktop Chrome or Safari.",
    );
  if (
    channels &&
    (!self.AudioEncoder ||
      !(await AudioEncoder.isConfigSupported(ac)).supported)
  )
    throw Error(
      "This browser cannot encode this audio as AAC. Try a desktop browser with AAC encoding.",
    );
  const video = [],
    audio = [];
  let problem,
    bytes = 0;
  const writer = (dest) => ({
    error: (e) => (problem = e),
    output: (chunk, meta) => {
      if (problem) return;
      try {
        bytes += chunk.byteLength;
        if (bytes > maxOutput || video.length + audio.length > 40000)
          throw Error("Use a shorter clip. The MP4 output limit is 48 MiB.");
        dest.push([EncodedPacket.fromEncodedChunk(chunk), meta]);
      } catch (e) {
        problem = e;
      }
    },
  });
  const ve = new VideoEncoder(writer(video));
  let ae;
  try {
    ve.configure(vc);
    if (channels) {
      ae = new AudioEncoder(writer(audio));
      ae.configure(ac);
    }
    let status,
      frames = 0,
      samples = 0,
      encoded = 0,
      lastVideo = -1,
      firstAudio;
    const interval = Math.round(1e6 / framerate);
    while ((status = m.step()) > 0) {
      let ts = m.meta(7);
      if (status === 1) {
        if (!Number.isFinite(ts)) ts = frames ? lastVideo + interval : 0;
        if (ts <= lastVideo || ts > 300e6 || frames >= 18000)
          throw Error(
            "Use a clip up to five minutes with steadily increasing frame times.",
          );
        const frame = new VideoFrame(
          new Uint8Array(m.memory.buffer, m.meta(8), width * height * 1.5),
          {
            format: "I420",
            codedWidth: width,
            codedHeight: height,
            timestamp: ts,
            duration: interval,
            colorSpace: { fullRange: !!m.meta(10) },
          },
        );
        try {
          ve.encode(frame, {
            keyFrame: frames % Math.round(framerate * 2) === 0,
          });
        } finally {
          frame.close();
        }
        lastVideo = ts;
        frames++;
        if (frames % 12 === 1)
          postMessage({
            frames,
            progress:
              duration > 0 ? Math.min(0.98, lastVideo / duration) : null,
          });
      } else {
        if (firstAudio === undefined) firstAudio = Number.isFinite(ts) ? ts : 0;
        const n = m.meta(6);
        const expected = firstAudio + Math.round((samples * 1e6) / sampleRate);
        if (
          firstAudio < 0 ||
          firstAudio > 300e6 ||
          samples + n > sampleRate * 301 ||
          (Number.isFinite(ts) && Math.abs(ts - expected) > 100000)
        )
          throw Error("The audio track is too long or has gaps in its timing.");
        const data = adapter.adapt(
          new Float32Array(m.memory.buffer, m.meta(9), n * channels),
        );
        const frame = new AudioData({
          format: "f32",
          sampleRate: adapter.rate,
          numberOfChannels: channels,
          numberOfFrames: data.length / channels,
          timestamp: firstAudio + Math.round((encoded * 1e6) / adapter.rate),
          data,
        });
        try {
          ae.encode(frame);
        } finally {
          frame.close();
        }
        samples += n;
        encoded += data.length / channels;
      }
      while (!problem && (ve.encodeQueueSize > 10 || ae?.encodeQueueSize > 18))
        await new Promise((r) => setTimeout(r, 2));
      if (problem) throw problem;
    }
    if (status < 0) throw decodeError(status);
    await Promise.all([ve.flush(), ae?.flush()]);
    if (problem) throw problem;
    if (
      frames !== video.length ||
      !frames ||
      (ae && (!samples || !audio.length))
    )
      throw Error("Video or audio packets were lost during conversion.");
    if (duration > 0 && lastVideo + interval + 500000 < duration)
      throw Error(
        "The video ended earlier than expected. Check for a truncated file.",
      );
    postMessage({ frames, progress: 0.99 });
    const buffer = await mux(video, audio);
    return {
      buffer,
      info: {
        width,
        height,
        frames,
        channels,
        rate: channels ? adapter.rate : 0,
      },
    };
  } finally {
    if (ve.state !== "closed") ve.close();
    if (ae && ae.state !== "closed") ae.close();
  }
}
export async function runLegacy({ binary, input }) {
  try {
    const result = await run(binary, new Uint8Array(input));
    postMessage(result, [result.buffer]);
  } catch (e) {
    const error =
      e instanceof WebAssembly.RuntimeError
        ? "The decoder stopped. Try a shorter or different clip."
        : e.message;
    postMessage({
      error: error?.slice(0, 250) || "This clip could not be converted.",
    });
  }
}
