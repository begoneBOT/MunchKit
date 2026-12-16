// This worker reads only user-selected buffers and uses packet sources only.
// No URL or playlist sources, network lookups, or transcoding fallback.
import {
  Input,
  BufferSource,
  MP4,
  QTFF,
  WEBM,
  MATROSKA,
  Output,
  BufferTarget,
  Mp4OutputFormat,
  MovOutputFormat,
  MkvOutputFormat,
  WebMOutputFormat,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
} from "mediabunny";

const MiB = 1024 ** 2;
const limit = 64 * MiB,
  maxOutput = 72 * MiB,
  maxPackets = 250000,
  maxSeconds = 3600;
const names = {
  MP4: Mp4OutputFormat,
  MOV: MovOutputFormat,
  WebM: WebMOutputFormat,
  MKV: MkvOutputFormat,
};
const identity = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const isTransformed = (m) =>
  m.some((v, i) => Math.abs(v - identity[i]) > 0.00001);

function fail(message) {
  throw Error(message);
}

function inputFor(file) {
  return new Input({
    source: new BufferSource(file),
    formats: [QTFF, MP4, WEBM, MATROSKA],
  });
}

async function describe(track) {
  const video = track.isVideoTrack();
  if (!video && !track.isAudioTrack())
    fail("Select a file containing only video and audio tracks.");
  const codec = await track.getCodec();
  if (!codec)
    fail(
      "An unrecognized " +
        (video ? "video" : "audio") +
        " codec prevents a lossless copy.",
    );
  const language = await track.getLanguageCode();
  const name = await track.getName();
  const start = await track.getFirstTimestampOrNull();
  if (start === null || !Number.isFinite(start) || Math.abs(start) > maxSeconds)
    fail("A track is empty or has unsupported timing.");
  const common = { video, codec, language, name: name?.slice(0, 200), start };
  return video
    ? {
        ...common,
        width: await track.getDisplayWidth(),
        height: await track.getDisplayHeight(),
        alpha: await track.canBeTransparent(),
        rotation: await track.getRotation(),
        flip: await track.getFlip(),
        matrix: await track.getTransformationMatrix(),
      }
    : {
        ...common,
        channels: await track.getNumberOfChannels(),
        rate: await track.getSampleRate(),
      };
}

export function compatibility(tracks, destination) {
  if (!Object.hasOwn(names, destination)) return "Choose an output container.";
  const format = new names[destination]();
  for (const track of tracks) {
    if (
      track.video &&
      track.alpha &&
      format.supportsVideoTransformationMetadata
    )
      return "To keep video transparency, choose MKV or WebM.";
    if (
      track.video &&
      isTransformed(track.matrix) &&
      !format.supportsVideoTransformationMetadata
    )
      return (
        destination +
        " cannot preserve this display transform here. Use MP4 or MOV."
      );
    const allowed = track.video
      ? format.getSupportedVideoCodecs()
      : format.getSupportedAudioCodecs();
    if (!allowed.includes(track.codec))
      return (
        destination +
        " cannot carry the " +
        track.codec.toUpperCase() +
        " " +
        (track.video ? "video" : "audio") +
        " track here."
      );
  }
  return "";
}

function recommend(tracks, source) {
  const codec = tracks.find((t) => t.video).codec;
  const choices = ["vp8", "vp9", "av1"].includes(codec)
    ? ["WebM", "MKV", "MP4", "MOV"]
    : codec === "prores"
      ? ["MOV", "MKV", "MP4"]
      : ["MP4", "MKV", "MOV"];
  return (
    choices.find(
      (k) =>
        !compatibility(tracks, k) &&
        names[k] &&
        new names[k]().mimeType !== source,
    ) || choices.find((k) => !compatibility(tracks, k))
  );
}

export async function inspectFile(file, process) {
  const size =
    file instanceof Blob
      ? file.size
      : file instanceof ArrayBuffer
        ? file.byteLength
        : 0;
  if (!size || size > limit) fail("Use a nonempty clip up to 64 MiB.");
  const input = inputFor(
    file instanceof Blob ? await file.arrayBuffer() : file,
  );
  try {
    const format = await input
      .getFormat()
      .catch(() =>
        fail(
          "Choose a readable MKV, MOV, MP4 or WebM file. AVI needs another converter.",
        ),
      );
    const duration = await input.getDurationFromMetadata();
    if (duration !== null && duration > maxSeconds)
      fail("Use a clip up to one hour.");
    const raw = await input.getTracks();
    if (raw.filter((t) => t.isVideoTrack()).length !== 1 || raw.length > 9)
      fail("Use one video track and up to eight audio tracks.");
    const tracks = await Promise.all(raw.map(describe));
    const source = {
      format: format.name,
      duration,
      tracks,
      choices: Object.fromEntries(
        Object.keys(names).map((k) => [k, compatibility(tracks, k)]),
      ),
      target: recommend(tracks, format.mimeType),
    };
    return process ? await process(input, raw, source) : source;
  } finally {
    input.dispose();
  }
}

function commonTags(tags) {
  const result = {};
  for (const key of [
    "title",
    "artist",
    "album",
    "albumArtist",
    "description",
    "genre",
    "comment",
  ]) {
    if (typeof tags[key] === "string" && tags[key].length <= 8192)
      result[key] = tags[key];
  }
  return result;
}

function validatePacket(packet) {
  if (
    !Number.isFinite(packet.timestamp) ||
    !Number.isFinite(packet.duration) ||
    packet.duration < 0 ||
    packet.timestamp < -maxSeconds ||
    packet.timestamp + packet.duration > maxSeconds + 1
  )
    fail("A track has unsupported timing or exceeds one hour.");
  if (packet.byteLength > 16 * MiB)
    fail("This recording contains a packet over 16 MiB.");
}

// Reopen our output to ensure every recognized stream survived with the
// expected geometry, channel layout and relative starting time.
async function validateOutput(buffer, inputTracks, shift) {
  const check = inputFor(buffer);
  try {
    const copies = await Promise.all((await check.getTracks()).map(describe));
    if (copies.length !== inputTracks.length)
      fail("The output track count changed.");
    const unused = [...copies];
    for (const track of inputTracks) {
      const index = unused.findIndex(
        (other) =>
          track.video === other.video &&
          track.codec === other.codec &&
          Math.abs(track.start + shift - other.start) < 0.05 &&
          (track.video
            ? track.width === other.width &&
              track.height === other.height &&
              track.rotation === other.rotation &&
              track.flip === other.flip
            : track.channels === other.channels && track.rate === other.rate),
      );
      if (index < 0)
        fail(
          "This container changed a track or its timing. Choose another output format.",
        );
      unused.splice(index, 1);
    }
  } finally {
    check.dispose();
  }
}

export async function remux(
  file,
  { destination, tags = false },
  progress = () => {},
) {
  return inspectFile(file, async (input, raw, info) => {
    const reason = compatibility(info.tracks, destination);
    if (reason) fail(reason);
    const format = new names[destination]();
    const target = new BufferTarget();
    target.on("write", ({ end }) => {
      if (end > maxOutput) fail("The output exceeds 72 MiB.");
    });
    const output = new Output({ format, target });
    const streams = [];
    // Shift the timeline as a whole where negative first timestamps are unsafe.
    const shift =
      format.negativeTimestampSupport === "full"
        ? 0
        : -Math.min(0, ...info.tracks.map((t) => t.start));
    for (const [i, track] of raw.entries()) {
      const t = info.tracks[i];
      const config = await track.getDecoderConfig();
      if (!config) fail("Missing codec details for " + t.codec + ".");
      const metadata = {
        languageCode: /^[a-z]{3}$/.test(t.language) ? t.language : undefined,
        name: tags ? t.name : undefined,
        disposition: await track.getDisposition(),
      };
      let source;
      if (t.video) {
        source = new EncodedVideoPacketSource(t.codec);
        if (format.supportsVideoTransformationMetadata)
          metadata.transformationMatrix = t.matrix;
        else metadata.canBeTransparent = await track.canBeTransparent();
        output.addVideoTrack(source, metadata);
      } else {
        source = new EncodedAudioPacketSource(t.codec);
        output.addAudioTrack(source, metadata);
      }
      streams.push({ track, source, config });
    }
    if (tags) output.setMetadataTags(commonTags(await input.getMetadataTags()));
    let count = 0,
      total = 0;
    await output.start();
    // Interleave producers. Await writer backpressure and close each finished
    // source promptly so shorter tracks cannot block the others.
    await Promise.all(
      streams.map(async ({ track, source, config }) => {
        let first = true;
        for await (const packet of new EncodedPacketSink(track).packets()) {
          validatePacket(packet);
          if (
            packet.sideData.alpha &&
            format.supportsVideoTransformationMetadata
          )
            fail(
              "This video carries a separate alpha channel. Try MKV or WebM.",
            );
          total += packet.byteLength + (packet.sideData.alpha?.byteLength ?? 0);
          if (++count > maxPackets || total > maxOutput)
            fail("Use a shorter clip with fewer packets.");
          const out = shift
            ? packet.clone({ timestamp: packet.timestamp + shift })
            : packet;
          await source.add(out, first ? { decoderConfig: config } : undefined);
          first = false;
          if (count % 1000 === 0)
            progress(Math.min(0.99, total / (file.size ?? file.byteLength)));
        }
        if (first) fail("A track contained no packets.");
        source.close();
      }),
    );
    await output.finalize();
    const buffer = target.buffer;
    if (!buffer?.byteLength || buffer.byteLength > maxOutput)
      fail("Output was empty or exceeded 72 MiB.");
    await validateOutput(buffer, info.tracks, shift);
    return {
      buffer,
      mime: format.mimeType,
      extension: format.fileExtension,
      count,
      tracks: streams.length,
    };
  });
}
