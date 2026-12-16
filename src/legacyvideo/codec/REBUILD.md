# Rebuild the optional legacy video decoder

The matching source ZIP accompanies the binary pack on the same host at
[the MunchKit download site](https://begonebot.github.io/MunchKit/munchkit-legacy-video-v1-source.zip).
It includes the exact unmodified FFmpeg 9.1 source archive, detached
signature, release key, the WASI libc archive, notices, bridge and build
script. FFmpeg changes are empty. The C bridge and the resulting decoder
are available under LGPL-2.1-or-later. Individual upstream files retain their
respective licenses. You may modify these files, relink a replacement, and
reverse engineer to debug those changes.

## Recompile and relink

1. Extract the source ZIP into a new directory. Check the upstream file
   hashes against sources.json. For the original FFmpeg signature run
   `node verify.mjs` in that directory. Compare the pinned release key
   fingerprint with [FFmpeg's verification instructions](https://ffmpeg.org/download.html).
2. Use make, a POSIX shell, a native C toolchain and WASI SDK 35.0.
   The reference build used macOS arm64 with Xcode command line tools.
   Download the SDK archive in sources.json or the same release for your
   host. Extract the archive into `sdk/` with the first path component
   removed. Compiler-rt and the matching WASI C runtime ship with that SDK.
3. Run `sh build.sh` from the extracted directory. The script builds just
   the FFmpeg libraries and links them to bridge.c. Its last command produces
   one standalone decoder.wasm. A fresh build creates a new wasm/ directory.
   To change FFmpeg, first extract the FFmpeg archive into ffmpeg-9.1/ and
   make the desired edits. To relink only the bridge or already-built
   libraries, rerun the final compiler command. The application expects
   the same exported functions and WASI imports.
4. Preserve the licenses, notices and corresponding modified sources with
   any redistribution. The public build uses only AVI and ASF demuxers.
   No network or filesystem service is supplied by the browser host.
   The 192 MiB WebAssembly memory ceiling is set at link time.

## Use a replacement locally

Keep an original offline copy. Extract the binary pack into a separate
folder, replace decoder.wasm, update the notices for any changes, then ZIP
that folder's contents with the decoder at the root. Do not add a wrapper
directory. Run `node replace.mjs path/to/index.html path/to/custom.zip`
from the source directory. This writes `index-custom.html` beside the
original and only changes the expected ZIP length and SHA-256 for the local
copy. Open the new HTML and select your custom ZIP. No signing key or
network service is needed. Only use code you trust.

## Reproduce the published ZIP files

The MunchKit repository uses Node and the versions locked by npm. From a
checkout at this release, run `npm ci`, then
`node scripts/build-legacyvideo.mjs --assets /path/to/source-directory --out /path/to/output-directory`
after compiling the unmodified decoder above. Both the binary ZIP and the
source ZIP are checked against the release hashes. The normal app build
reads the checked-in ZIP files and requires no compiler or downloads.
