import {
  Output,
  BufferTarget,
  WebMOutputFormat,
  EncodedVideoPacketSource,
  EncodedPacket,
} from "mediabunny";

export async function webmFile({ width, height, durations, blocks }) {
  const target = new BufferTarget();
  const output = new Output({ format: new WebMOutputFormat(), target });
  const video = new EncodedVideoPacketSource("vp8");
  output.addVideoTrack(video);
  await output.start();
  let time = 0;
  for (let i = 0; i < blocks.length; i++) {
    const duration = durations[i] / 1000;
    await video.add(
      new EncodedPacket(blocks[i], "key", time, duration),
      i
        ? undefined
        : {
            decoderConfig: {
              codec: "vp8",
              codedWidth: width,
              codedHeight: height,
            },
          },
    );
    time += duration;
  }
  video.close();
  await output.finalize();
  if (!target.buffer?.byteLength || target.buffer.byteLength > 120 * 1024 ** 2)
    throw Error("Choose a shorter animation or smaller frame size.");
  return target.buffer;
}

export async function runSlides(data) {
  try {
    const buffer = await webmFile(data);
    postMessage({ buffer }, [buffer]);
  } catch (e) {
    postMessage({ error: e.message?.slice(0, 200) || "Could not write WebM." });
  }
}
