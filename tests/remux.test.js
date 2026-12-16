import test from "node:test";
import assert from "node:assert/strict";
import {
  Output,
  BufferTarget,
  Mp4OutputFormat,
  EncodedPacket,
  EncodedVideoPacketSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
} from "mediabunny";
import { inspectFile, remux, compatibility } from "../src/remux/core.js";
import { registerRemux } from "../src/remux/index.js";

// A synthetic 64×48 teal frame encoded offline with WebCodecs, with an
// AAC silence packet. No media files, browser APIs or network required.
const decode = (value) => Uint8Array.from(Buffer.from(value, "base64"));
const avc = decode(
  "AAAANQYFLUdWStxcTEM/lO/FETzRQ6gBAAADAAEDAAADAAECAAFfkAsAAAMAAAMAAA+MDAORPwGAAAAAWyW4IAJ///4IooAAgC+OAAejgACBffffPBeKY7HAN9999999QXV110wX11111111BdXXXTBfXXXXXXXNimOxwDa2trXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXg=",
);
const avcc = decode("AUIAAf/hABAnQgABq0GG8CDDM1AQ0BAgAQAEKM48gA==");
const aac = decode("ISADQGgc");

async function sample(rotation = 0, audio = 1) {
  const target = new BufferTarget(),
    output = new Output({ format: new Mp4OutputFormat(), target });
  const video = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(video, { rotation, languageCode: "eng" });
  const sources = [];
  for (let i = 0; i < audio; i++) {
    const track = new EncodedAudioPacketSource("aac");
    sources.push(track);
    output.addAudioTrack(track, {
      name: "Mic " + i,
      languageCode: i ? "fra" : "eng",
    });
  }
  output.setMetadataTags({ title: "Trail", artist: "Sample Artist" });
  await output.start();
  await Promise.all([
    (async () => {
      await video.add(new EncodedPacket(avc, "key", 0.05, 0.1), {
        decoderConfig: {
          codec: "avc1.42001f",
          codedWidth: 64,
          codedHeight: 48,
          description: avcc,
        },
      });
      video.close();
    })(),
    ...sources.map(async (track) => {
      for (let i = 0; i < 7; i++)
        await track.add(
          new EncodedPacket(aac, "key", (i * 1024) / 44100, 1024 / 44100),
          i
            ? undefined
            : {
                decoderConfig: {
                  codec: "mp4a.40.2",
                  sampleRate: 44100,
                  numberOfChannels: 2,
                  description: new Uint8Array([18, 16]),
                },
              },
        );
      track.close();
    }),
  ]);
  await output.finalize();
  return new Blob([target.buffer], { type: "video/mp4" });
}
const asBlob = (result) => new Blob([result.buffer], { type: result.mime });
async function encoded(file) {
  return inspectFile(file, async (input, tracks, info) => {
    const data = [];
    for (const t of tracks) {
      const packets = [];
      for await (const packet of new EncodedPacketSink(t).packets())
        packets.push(Buffer.from(packet.data).toString("hex"));
      data.push({
        codec: await t.getCodec(),
        language: await t.getLanguageCode(),
        packets,
      });
    }
    return { data, tags: await input.getMetadataTags(), info };
  });
}
test("remux copies encoded video and every audio stream in both directions", async () => {
  const file = await sample(0, 2);
  const original = await encoded(file);
  const matroska = await remux(file, { destination: "MKV" });
  assert.equal(matroska.tracks, 3);
  assert.equal(matroska.count, 15);
  const next = await encoded(asBlob(matroska));
  assert.deepEqual(next.data, original.data);
  assert.equal(next.tags.title, undefined);
  const final = await remux(asBlob(matroska), { destination: "MP4" });
  assert.deepEqual((await encoded(asBlob(final))).data, original.data);
});
test("MOV preserves rotation and selected common tags, while unsupported destinations are rejected", async () => {
  const file = await sample(90);
  const inspection = await inspectFile(file);
  assert.equal(inspection.target, "MOV");
  assert.match(inspection.choices.WebM, /transform/);
  await assert.rejects(remux(file, { destination: "MKV" }), /transform/);
  const mov = await remux(file, { destination: "MOV", tags: true });
  const { info, tags } = await encoded(asBlob(mov));
  assert.equal(info.tracks[0].rotation, 90);
  assert.equal(info.tracks[0].width, 48);
  assert.equal(info.tracks[0].height, 64);
  assert.equal(tags.title, "Trail");
  assert.equal(tags.artist, "Sample Artist");
  assert.equal(info.tracks[1].language, "eng");
});
test("silent video stays silent, invalid requests and unsafe track combinations are rejected", async () => {
  const silent = await sample(0, 0);
  const result = await remux(silent, { destination: "MKV" });
  assert.equal(result.tracks, 1);
  await assert.rejects(remux(silent, { destination: "WebM" }), /AVC/);
  await assert.rejects(remux(silent, { destination: "AVI" }), /container/);
  assert.match(compatibility([{ codec: "aac", video: false }], "WebM"), /AAC/);
  assert.match(
    compatibility([{ codec: "vp8", video: true, alpha: true }], "MP4"),
    /transparency/,
  );
  await assert.rejects(inspectFile(new Blob([])), /nonempty/);
  await assert.rejects(inspectFile(new Blob(["not a video"])), /readable/);
  await assert.rejects(
    inspectFile("https://example.invalid/input.mp4"),
    /nonempty/,
  );
});
test("registration is lazy and does not instantiate the worker before opening a file", () => {
  const cards = [];
  registerRemux({ tool: (...a) => cards.push(a) });
  assert.deepEqual(cards[0].slice(0, 3), ["Remux video", "Video", "film"]);
});

test("worker buffer input retains encoded media and rejects oversized, empty or truncated files", async () => {
  const clip = await sample();
  const bytes = await clip.arrayBuffer();
  const { buffer } = await remux(bytes, { destination: "MOV" });
  assert.deepEqual((await encoded(buffer)).data, (await encoded(clip)).data);
  await assert.rejects(inspectFile(new ArrayBuffer(0)), /nonempty/);
  await assert.rejects(inspectFile(bytes.slice(0, 5)), /readable/);
  const oversized = new Blob(["data"]);
  Object.defineProperty(oversized, "size", { value: 64 * 1024 ** 2 + 1 });
  oversized.arrayBuffer = () =>
    assert.fail("file should be rejected before reading");
  await assert.rejects(inspectFile(oversized), /64 MiB/);
});
