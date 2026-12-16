// Verify the distributed pack locally by default. Rebuild on Apple silicon with
// --fetch or --source flite-src.tgz --compiler zig.tar.xz. Only the explicit
// --fetch option uses the network. Both source archives are pinned before use.
//
// festvox/flite COPYING covers the bundled CMU US SLT data as well as the
// runtime. Its build-only GPL tools are not used. Keep the full notices
// including voice, CMU/Edinburgh lexicon, NAIST, NITECH, Cepstral, Zig and
// WASI dependencies in the distributed pack. No upstream code is modified.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFile,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { zipSync } from "fflate";
import { PACK_NAME, PACK_SIZE, PACK_HASH } from "../src/narration/pin.js";

const revision = "6c9f20dc915b17f5619340069889db0aa007fcdc";
const compiler = "zig-aarch64-macos-0.14.1";
const fliteURL = "https://codeload.github.com/festvox/flite/tar.gz/" + revision;
const zigURL = "https://ziglang.org/download/0.14.1/" + compiler + ".tar.xz";
const digest = (data) => createHash("sha256").update(data).digest("hex");

function check(pack) {
  if (pack.length !== PACK_SIZE || digest(pack) !== PACK_HASH)
    throw Error(
      "Review the narration build and licenses before changing src/narration/pin.js. Got " +
        pack.length +
        " bytes and SHA-256 " +
        digest(pack),
    );
}
export async function verifyNarration(path = "docs/" + PACK_NAME) {
  check(await readFile(path));
}

async function unpack(dir, local, url, hash, name) {
  let data;
  if (local) data = await readFile(local);
  else {
    const response = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw Error("Failed to download " + name);
    data = Buffer.from(await response.arrayBuffer());
  }
  if (digest(data) !== hash) throw Error("Unexpected SHA-256 for " + name);
  const archive = join(dir, name);
  await writeFile(archive, data);
  execFileSync("tar", ["-xf", archive], { cwd: dir });
}

async function inputs(source) {
  const files = ["../bridge.c"];
  for (const dir of ["hrg", "lexicon", "regex", "stats"])
    await add("src/" + dir);
  async function add(dir) {
    const names = await readdir(join(source, dir));
    for (const name of names.filter((f) => f.endsWith(".c")).sort())
      files.push(dir + "/" + name);
  }
  function list(prefix, names) {
    for (const name of names.split(" ")) files.push(prefix + name + ".c");
  }
  list("src/cg/cst_", "cg mlsa mlpg spamf0 vc");
  await add("src/wavesynth");
  files.push("src/audio/au_streaming.c");
  list("src/speech/cst_", "wave track lpcres");
  list(
    "src/synth/",
    "cst_synth cst_utt_utils cst_voice cst_phoneset cst_ffeatures flite",
  );
  list(
    "src/utils/cst_",
    "alloc error string wchar tokenstream val features endian val_const val_user file_stdio mmap_none",
  );
  await add("lang/cmu_us_slt");
  list(
    "lang/cmulex/cmu_",
    "lts_rules lts_model lex lex_entries lex_data postlex",
  );
  await add("lang/usenglish");
  return files;
}

async function notices(flite, zig, sources) {
  const wasi = join(zig, "lib/libc/wasi");
  const result = {
    "Flite-COPYING.txt": await readFile(join(flite, "COPYING")),
    "Zig-LICENSE.txt": await readFile(join(zig, "LICENSE")),
    "musl-COPYRIGHT.txt": await readFile(
      join(wasi, "libc-top-half/musl/COPYRIGHT"),
    ),
    "cloudlibc-LICENSE.txt": await readFile(
      join(wasi, "libc-bottom-half/cloudlibc/LICENSE"),
    ),
    "emmalloc-notice.txt": Buffer.concat([
      Buffer.from(
        "Copyright 2018 The Emscripten Authors. All rights reserved.\n",
      ),
      await readFile(join(wasi, "LICENSE-MIT")),
    ]),
  };
  for (const name of [
    "LICENSE",
    "LICENSE-APACHE",
    "LICENSE-APACHE-LLVM",
    "LICENSE-MIT",
  ])
    result["WASI-" + name + ".txt"] = await readFile(join(wasi, name));
  // Preserve named authors and additional copyright notices on translation
  // units and headers alongside the complete upstream distribution license.
  const headers = [
    "include",
    "src/cg",
    "src/regex",
    "lang/cmu_us_slt",
    "lang/cmulex",
    "lang/usenglish",
  ];
  const files = sources.slice(1);
  for (const dir of headers) {
    for (const file of (await readdir(join(flite, dir))).sort())
      if (file.endsWith(".h")) files.push(dir + "/" + file);
  }
  const sections = [];
  for (const path of files) {
    const raw = (await readFile(join(flite, path), "utf8")).slice(0, 24000);
    const prefix = raw.match(/^(?:\s*(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*))+/)?.[0];
    if (prefix && /copyright|permission|author/i.test(prefix))
      sections.push(path + "\n" + prefix);
  }
  result["Flite-authors.txt"] = Buffer.from(sections.join("\n\n"));
  if (!result["Flite-authors.txt"].includes("lang/cmu_us_slt/cmu_us_slt.c"))
    throw Error("Missing voice notice.");
  return result;
}

async function prepare(dir, args) {
  if (process.platform !== "darwin" || process.arch !== "arm64")
    throw Error(
      "The pinned narration compiler requires macOS on Apple silicon.",
    );
  await unpack(
    dir,
    args.source,
    fliteURL,
    "5d23a2c6248568708aff4996015baed49f02ccc2ec4de17de3b9e13b95491ce6",
    "flite-src.tgz",
  );
  await unpack(
    dir,
    args.compiler,
    zigURL,
    "39f3dc5e79c22088ce878edc821dedb4ca5a1cd9f5ef915e9b3cc3053e8faefa",
    "zig.tar.xz",
  );
  const source = join(dir, "flite-" + revision),
    zig = join(dir, compiler);
  await copyFile("src/narration/bridge.c", join(dir, "bridge.c"));
  const files = await inputs(source);
  const flags = [
    "-target wasm32-wasi -mexec-model=reactor -Oz -fno-ident -ffunction-sections -fdata-sections",
    "-Wl,--strip-all -Wl,--gc-sections -Wl,--max-memory=67108864 -Wl,--export=input -Wl,--export=render -Wl,--export=samples",
    "-Wl,-z,stack-size=1048576 -Wno-deprecated-non-prototype",
    "-DDIE_ON_ERROR -DWASM32_WASI -DCST_NO_SOCKETS -DCST_NO_MMAP -DCST_AUDIO_NONE",
    "-Iinclude -Ilang/usenglish -Ilang/cmulex -Ilang/cmu_us_slt",
  ]
    .join(" ")
    .split(" ");
  execFileSync(
    join(zig, "zig"),
    ["cc", ...flags, ...files, "-o", "../voice.wasm"],
    {
      cwd: source,
      stdio: "inherit",
      timeout: 300000,
      env: {
        ...process.env,
        LC_ALL: "C",
        ZIG_GLOBAL_CACHE_DIR: join(dir, "cache"),
        ZIG_LOCAL_CACHE_DIR: join(dir, "cache-local"),
      },
    },
  );
  const voice = await readFile(join(dir, "voice.wasm"));
  if (
    digest(voice) !==
    "346a608066fc3ad064b2fdbd613a01e77108116264f096805b3b225a73b569af"
  )
    throw Error("Unexpected Flite build " + digest(voice));
  const notes = [
    "MunchKit offline English narration",
    "This build links the unmodified Flite library, US English lexicon and bundled CMU US SLT voice to a custom in-memory text and PCM adapter. The adapter limits input and speech duration.",
    "Flite, Carnegie Mellon University and contributors",
    "https://github.com/festvox/flite/tree/" + revision,
    "Zig 0.14.1 and WASI libc. Compiler source and downloads at https://ziglang.org/download/.",
    "The accompanying files contain the upstream licenses, author credits and disclaimers.",
  ];
  return zipSync(
    {
      "README.txt": Buffer.from(notes.join("\n\n")),
      "voice.wasm": voice,
      ...(await notices(source, zig, files)),
    },
    { level: 9, mtime: new Date(2000, 0, 1) },
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { values: args } = parseArgs({
    options: {
      source: { type: "string" },
      compiler: { type: "string" },
      fetch: { type: "boolean" },
      out: { type: "string", default: "docs/" + PACK_NAME },
    },
  });
  if (
    (args.fetch && (args.source || args.compiler)) ||
    !!args.source !== !!args.compiler
  )
    throw Error("Choose --fetch or supply both --source and --compiler.");
  if (args.fetch || args.source) {
    const dir = await mkdtemp(join(tmpdir(), "munch-narration-"));
    try {
      const pack = await prepare(dir, args);
      check(pack);
      await writeFile(args.out, pack);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  await verifyNarration(args.out);
  console.log(PACK_NAME, PACK_SIZE, "bytes", PACK_HASH);
}
