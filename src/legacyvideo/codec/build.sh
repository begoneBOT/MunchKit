#!/bin/sh
set -eu
# Start in the unzipped source folder, with WASI SDK 35 in sdk/.
sdk="$PWD/sdk/bin"
test -x "$sdk/clang"
test -d ffmpeg-9.1 || tar -xf ffmpeg-9.1.tar.xz
mkdir wasm
cd wasm
../ffmpeg-9.1/configure \
  --enable-cross-compile --arch=wasm32 --target-os=none \
  --disable-pthreads --disable-w32threads --disable-os2threads \
  --disable-asm --disable-autodetect --disable-debug --disable-doc \
  --disable-everything --disable-programs --disable-network \
  --disable-avdevice --disable-avfilter --disable-swresample --disable-swscale \
  --disable-gpl --disable-version3 --disable-nonfree \
  --enable-small --disable-runtime-cpudetect --disable-iconv \
  --cc="$sdk/clang" --ar="$sdk/llvm-ar" --ranlib="$sdk/llvm-ranlib" \
  --nm="$sdk/llvm-nm" --strip="$sdk/llvm-strip" \
  --extra-cflags="-Oz -ffunction-sections -fdata-sections" \
  --enable-demuxer=avi,asf \
  --enable-decoder=mjpeg,mpeg4,msmpeg4v1,msmpeg4v2,msmpeg4v3,wmv1,wmv2,wmv3,vc1,pcm_s16le,pcm_u8,mp2float,mp3float,wmav1,wmav2 \
  --enable-parser=mjpeg,mpeg4video,vc1,mpegaudio
grep -Fq '#define FFMPEG_LICENSE "LGPL version 2.1 or later"' config.h
grep -Fq '#define CONFIG_NETWORK 0' config.h
make -j4
cd ..
sdk/bin/clang -Oz -mexec-model=reactor -Wl,--strip-all -Wl,-z,stack-size=3145728 \
  -Wl,--max-memory=201326592 -Iwasm -Iffmpeg-9.1 bridge.c \
  wasm/libavformat/libavformat.a wasm/libavcodec/libavcodec.a wasm/libavutil/libavutil.a \
  -lwasi-emulated-process-clocks -o decoder.wasm
