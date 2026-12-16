// Provide a single-use WASI instance with no host files, sockets or environment.
export const maxInput = 32 * 1024 ** 2,
  maxOutput = 48 * 1024 ** 2;
export function checkFile(file) {
  if (!file || file.size < 8 || file.size > maxInput)
    throw Error("Choose an AVI or WMV clip up to 32 MiB.");
}
export function decodeError(code) {
  const messages = {
    "-4": "Choose a readable AVI or Windows Media (WMV/ASF) video.",
    "-6": "Use a clip up to five minutes with one video and at most one audio track.",
    "-7": "Only one video and one optional audio track are supported.",
    "-11": "The file does not contain a usable video track.",
    "-12": "Use even dimensions between 16 × 16 and 1920 × 1080.",
    "-13": "Choose mono or stereo audio at 8–48 kHz.",
    "-15": "This clip uses non-square pixels, which could distort the picture.",
    "-20":
      "This video codec is unsupported. Try MJPEG, MPEG-4 Part 2 or Windows Media Video.",
    "-21": "Unsupported audio. Try WMA 1 or 2, MP3, MP2 or PCM.",
    "-30": "Video dimensions changed during the clip.",
    "-31": "This pixel format is unsupported. Use 8-bit YUV 4:2:0 or 4:2:2.",
    "-32": "The audio layout changed or a block was too large.",
    "-34":
      "Choose a progressive clip. Interlaced video needs deinterlacing first.",
  };
  return Error(
    messages[code] ||
      "The clip is damaged, encrypted or uses unsupported encoding.",
  );
}
export async function decode(binary, input) {
  checkFile({ size: input.byteLength });
  let m;
  const mem = () => new DataView(m.memory.buffer),
    deny = () => 8;
  const { instance } = await WebAssembly.instantiate(binary, {
    wasi_snapshot_preview1: {
      environ_get: () => 0,
      environ_sizes_get: (a, b) => {
        mem().setUint32(a, 0, true);
        mem().setUint32(b, 0, true);
        return 0;
      },
      clock_time_get: (id, precision, target) => {
        mem().setBigUint64(
          target,
          BigInt(Math.floor(performance.now() * 1000000)),
          true,
        );
        return 0;
      },
      fd_prestat_get: deny,
      fd_prestat_dir_name: deny,
      fd_read: deny,
      fd_seek: deny,
      fd_write: deny,
      fd_close: deny,
      fd_fdstat_get: deny,
      fd_fdstat_set_flags: deny,
      path_open: deny,
      poll_oneoff: deny,
      proc_exit: () => {
        throw Error("The decoder stopped unexpectedly.");
      },
    },
  });
  m = instance.exports;
  m._initialize();
  const pointer = m.reserve(input.byteLength);
  if (!pointer) throw Error("Insufficient memory for this clip.");
  new Uint8Array(m.memory.buffer, pointer, input.byteLength).set(input);
  const status = m.open_input();
  if (status < 0) throw decodeError(status);
  return m;
}
// Low sample rates are common in camera AVI files. Upsample when the
// native AAC encoder expects 44.1 or 48 kHz. Track the phase across blocks.
export function audioAdapter(sampleRate, channels) {
  const rate = [44100, 48000].includes(sampleRate) ? sampleRate : 48000;
  let frames = 0,
    written = 0,
    last;
  return {
    rate,
    adapt(input) {
      if (rate === sampleRate) return input;
      const next = frames + input.length / channels;
      const end = Math.ceil((next * rate) / sampleRate);
      const data = new Float32Array((end - written) * channels);
      for (let i = written; i < end; i++) {
        const position = Math.max(-1, (i * sampleRate) / rate - frames - 1);
        const left = Math.floor(position),
          fraction = position - left;
        for (let c = 0; c < channels; c++) {
          const a =
            left < 0 ? (last?.[c] ?? input[c]) : input[left * channels + c];
          const b = input[(left + 1) * channels + c] ?? a;
          data[(i - written) * channels + c] = a + (b - a) * fraction;
        }
      }
      last = input.slice(-channels);
      frames = next;
      written = end;
      return data;
    },
  };
}
