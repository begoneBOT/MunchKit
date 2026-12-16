// The only input is a bounded array of local PCM samples. Native AAC-LC
// encoders supply raw packets and their decoder config for the audio-only MP4.
import {
  BufferTarget,
  Output,
  Mp4OutputFormat,
  EncodedPacket,
  EncodedAudioPacketSource,
} from "mediabunny";
import { rate } from "./engine.js";

async function encode(clip) {
  const channels = clip.length,
    frames = clip[0]?.length;
  if (
    channels < 1 ||
    channels > 2 ||
    !frames ||
    frames > rate * 29.8 ||
    clip.some((c) => c.length !== frames)
  )
    throw Error("Use a mono or stereo selection of up to 29.8 seconds.");
  const config = {
    codec: "mp4a.40.2",
    numberOfChannels: channels,
    sampleRate: rate,
    bitrate: channels === 1 ? 96000 : 160000,
  };
  if (
    !self.AudioEncoder ||
    !(await AudioEncoder.isConfigSupported(config)).supported
  )
    throw Error(
      "AAC encoding is unavailable in this browser. Choose WAV or MP3.",
    );
  let failed;
  const packets = [];
  const encoder = new AudioEncoder({
    error: (e) => (failed = e),
    output: (chunk, metadata) => {
      try {
        packets.push([EncodedPacket.fromEncodedChunk(chunk), metadata]);
      } catch (e) {
        failed = e;
      }
    },
  });
  try {
    encoder.configure(config);
    for (let start = 0; start < frames; start += 4096) {
      const count = Math.min(4096, frames - start);
      const data = new Float32Array(channels * count);
      for (let c = 0; c < channels; c++)
        data.set(clip[c].subarray(start, start + count), c * count);
      const block = new AudioData({
        data,
        format: "f32-planar",
        numberOfFrames: count,
        numberOfChannels: channels,
        sampleRate: rate,
        timestamp: Math.round((start * 1e6) / rate),
      });
      try {
        encoder.encode(block);
      } finally {
        block.close();
      }
      while (!failed && encoder.encodeQueueSize > 10)
        await new Promise((r) => setTimeout(r, 3));
      if (failed) throw failed;
    }
    await encoder.flush();
    if (failed) throw failed;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  if (!packets.length) throw Error("No AAC packets returned.");
  const target = new BufferTarget(),
    out = new Output({ target, format: new Mp4OutputFormat() });
  const source = new EncodedAudioPacketSource("aac");
  out.addAudioTrack(source);
  await out.start();
  for (const [packet, meta] of packets) await source.add(packet, meta);
  source.close();
  await out.finalize();
  if (!target.buffer?.byteLength) throw Error("No audio output.");
  return target.buffer;
}
export async function runRingtone(data) {
  try {
    const buffer = await encode(data);
    postMessage({ buffer }, [buffer]);
  } catch (e) {
    postMessage({ error: e.message?.slice(0, 250) || "Could not encode AAC." });
  }
}
