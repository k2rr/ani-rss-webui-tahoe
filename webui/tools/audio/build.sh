#!/usr/bin/env bash
# 从源码构建单线程音频解码器。需事先激活 emsdk 5.0.7。
# bash tools/audio/build.sh [发行包解压后的 archives 目录]
# 修改源码后用 bash tools/audio/build.sh --rebuild <已有的工作目录> 重编译并重新链接。
set -euo pipefail
export LC_ALL=C
root="$(cd "$(dirname "$0")/../.." && pwd -P)"
target="$root/dist-rc/audio"
jobs="${JOBS:-6}"
mkdir -p "$target"
emcc -v 2>&1 | grep '5\.0\.7 ' >/dev/null || { echo '请先激活 Emscripten 5.0.7' >&2; exit 1; }

source_tree() {
    local repo="$1" commit="$2" digest="$3" dest="$4"
    local name="${repo/\//-}-$commit.tar.gz" archive
    if [[ -n "$archives" ]]; then
        archive="$archives/$name"
    else
        archive="$work/$name"
        curl -fLsS --retry 3 --proto '=https' --proto-redir '=https' \
            "https://codeload.github.com/$repo/tar.gz/$commit" -o "$archive"
    fi
    node -e 'const fs=require("node:fs"),c=require("node:crypto");
        if (c.createHash("sha256").update(fs.readFileSync(process.argv[1])).digest("hex")!==process.argv[2])
        throw Error("源码摘要与清单不一致 "+process.argv[1])' "$archive" "$digest"
    mkdir "$work/$dest"
    tar -xzf "$archive" --strip-components=1 -C "$work/$dest"
}

if [[ "${1:-}" == --rebuild ]]; then
    work="$(cd "${2:?需要已有的工作目录}" && pwd -P)"
    test -e "$work/ffmpeg/configure" && test -e "$work/ffwasm/src/bind/ffmpeg/bind.js" || exit 1
else
    archives="${1:-}"
    work="$(mktemp -d "$root/dist-rc/audio-src.XXXXXXXX")"
    source_tree FFmpeg/FFmpeg 9192bfdba576103c4e248da58c23be15bfa6ce2e \
        e6d3b4d6f2053876717cf8d6c9544228dd151dadabbcf7adda3748f270d5cbcb ffmpeg
    source_tree ffmpegwasm/ffmpeg.wasm 71aa99d37c02a7b4c435275ca9ef50e612f6efa1 \
        53c5842f160cece0e39345876f9483b56aa84b966637ff6f624353a0fa884219 ffwasm
fi
echo "可修改和重新构建的工作目录 $work"
cd "$work/ffmpeg"
export CFLAGS="-O3 -Wno-deprecated-declarations"
emconfigure ./configure \
    --target-os=none --arch=x86_32 --enable-cross-compile --disable-asm --disable-stripping \
    --disable-programs --disable-doc --disable-debug --disable-runtime-cpudetect --disable-autodetect \
    --nm=emnm --ar=emar --ranlib=emranlib --cc=emcc --cxx=em++ --objcc=emcc --dep-cc=emcc \
    --extra-cflags="$CFLAGS" --disable-pthreads --disable-w32threads --disable-os2threads \
    --disable-gpl --disable-nonfree --disable-everything --disable-network --disable-postproc \
    --disable-avdevice --disable-hwaccels --disable-iconv --disable-sdl2 \
    --enable-decoder=ac3,eac3,dca,truehd,mlp,mp1,mp2,mp3float --enable-parser=ac3,dca,mlp,mpegaudio \
    --enable-demuxer=ac3,eac3,dts,truehd,mlp,mp3 --enable-encoder=pcm_f32le --enable-muxer=pcm_f32le \
    --enable-protocol=file --enable-filter=aresample,aformat,atrim,anull,volume
grep -q '^#define CONFIG_GPL 0$' config.h
grep -q '^#define CONFIG_NONFREE 0$' config.h
emmake make -j"$jobs"
src=../ffwasm/src
mkdir -p ../out
emcc -I. -I"$src/fftools" $CFLAGS \
    "$src"/fftools/{cmdutils,ffmpeg,ffmpeg_filter,ffmpeg_hw,ffmpeg_mux,ffmpeg_opt,opt_common,ffprobe}.c \
    libavfilter/libavfilter.a libavformat/libavformat.a libavcodec/libavcodec.a \
    libswresample/libswresample.a libswscale/libswscale.a libavutil/libavutil.a \
    -sENVIRONMENT=worker -sMODULARIZE -sWASM_BIGINT -sINITIAL_MEMORY=32MB -sALLOW_MEMORY_GROWTH \
    -sEXPORT_NAME=createFFmpegCore -sEXPORT_ES6 -sSTACK_SIZE=5MB \
    -sEXPORTED_FUNCTIONS="$(node "$src/bind/ffmpeg/export.js")" \
    -sEXPORTED_RUNTIME_METHODS="$(node "$src/bind/ffmpeg/export-runtime.js")" \
    -lworkerfs.js --pre-js "$src/bind/ffmpeg/bind.js" -o ../out/ffmpeg-core.js
cp ../out/ffmpeg-core.{js,wasm} "$target/"
echo "已生成音频核心 $target"
