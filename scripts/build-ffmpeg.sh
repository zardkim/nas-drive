#!/usr/bin/env bash
# 앱에 넣는 FFmpeg를 공식 소스에서 빌드한다. GitHub Actions(.github/workflows/ffmpeg.yml)에서 실행한다.
#   scripts/build-ffmpeg.sh linux-x64 | win32-x64 | darwin-arm64 | darwin-x64
# 결과: out/<대상>/ffmpeg[.exe], LICENSE.txt, README.txt
# 소스는 모두 해시를 고정한다. FFmpeg와 zlib은 개발자의 PGP 서명을 확인한 뒤 해시를 적었다.
# GPL v2 이상(x264 때문). 재배포할 수 없는 라이브러리(fdk-aac 등)는 넣지 않는다.
set -euo pipefail
T=${1:?대상}
FF=8.1.4;   FF_SHA=8155bdaf6640bfcec206d543a152832d1737a225eb64edf7d9e4f912f0f04bac
DAV=1.5.5;  DAV_SHA=ca96b1d0ba3f01f55de7231d775892b64994ba061aaeeaaa4f662a390b3abf9e
ZLIB=1.4;   ZLIB_SHA=02dd159783677a749c04adbdd02b55b8a2bcc7e054f51b76b549199a916ad584
X264=b35605ace3ddf7c1a5d67a2eb553f034aef41d55 # stable 브랜치
ROOT=$PWD; OUT=$ROOT/out/$T; SRC=$ROOT/out/src; W=$ROOT/work/$T; P=$W/prefix
rm -rf "$OUT" "$W"; mkdir -p "$OUT" "$SRC" "$W" "$P"
JOBS=$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu)
sum() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
fetch() { # 해시 주소...: out/src에 받고 해시가 맞는 것만 work에 푼다. 틀리면 지우고 다음 주소로
  local want=$1 f; shift; f=$SRC/${1##*/}
  for url in "$@" "$@"; do
    [ -f "$f" ] || curl -fsSL --retry 3 -o "$f" "$url" || true
    if [ -f "$f" ] && [ "$(sum "$f")" = "$want" ]; then tar -xf "$f" -C "$W"; return; fi
    echo "해시가 다릅니다: $url" >&2; rm -f "$f"; sleep 5
  done
  exit 1
}
fetch $FF_SHA https://ffmpeg.org/releases/ffmpeg-$FF.tar.xz
fetch $DAV_SHA https://downloads.videolan.org/pub/videolan/dav1d/$DAV/dav1d-$DAV.tar.xz https://download.videolan.org/pub/videolan/dav1d/$DAV/dav1d-$DAV.tar.xz
fetch $ZLIB_SHA https://zlib.net/zlib-$ZLIB.tar.gz https://github.com/madler/zlib/releases/download/v$ZLIB/zlib-$ZLIB.tar.gz
if [ ! -f "$SRC/x264-$X264.tar.gz" ]; then
  git clone -q https://code.videolan.org/videolan/x264.git "$W/x264-git"
  git -C "$W/x264-git" -c advice.detachedHead=false checkout -q $X264
  git -C "$W/x264-git" archive --prefix=x264/ -o "$SRC/x264-$X264.tar.gz" $X264
fi
tar -xzf "$SRC/x264-$X264.tar.gz" -C "$W"

# ---- 대상별 컴파일러 ----
FF_ARGS=(); X264_ARGS=(); CROSS=; CC=cc
case $T in
  linux-x64) EXTRA_LD=-static-libgcc ;;
  win32-x64)
    H=x86_64-w64-mingw32; CC=$H-gcc; EXTRA_LD=-static
    X264_ARGS=(--host=$H --cross-prefix=$H-)
    FF_ARGS=(--target-os=mingw32 --arch=x86_64 --cross-prefix=$H- --enable-cross-compile)
    CROSS=$W/dav1d-$DAV/package/crossfiles/x86_64-w64-mingw32.meson ;;
  darwin-arm64|darwin-x64)
    export MACOSX_DEPLOYMENT_TARGET=12.0 # Electron이 지원하는 가장 낮은 macOS
    EXTRA_LD=
    if [ $T = darwin-x64 ] && [ "$(uname -m)" != x86_64 ]; then
      CC="clang -arch x86_64"
      X264_ARGS=(--host=x86_64-apple-darwin --extra-cflags="-arch x86_64" --extra-ldflags="-arch x86_64")
      FF_ARGS=(--enable-cross-compile --arch=x86_64 --target-os=darwin --cc="clang -arch x86_64" --extra-cflags="-arch x86_64")
      EXTRA_LD="-arch x86_64"
      CROSS=$W/darwin-x64.meson
      printf "[binaries]\nc = ['clang', '-arch', 'x86_64']\ncpp = ['clang++', '-arch', 'x86_64']\nar = 'ar'\nstrip = 'strip'\n[host_machine]\nsystem = 'darwin'\ncpu_family = 'x86_64'\ncpu = 'x86_64'\nendian = 'little'\n" > "$CROSS"
    else CC=clang; fi ;;
  *) echo "모르는 대상: $T" >&2; exit 1 ;;
esac

# ---- zlib (PNG와 일부 영상 형식에 필요) ----
cd "$W/zlib-$ZLIB"
if [ $T = win32-x64 ]; then
  make -s -f win32/Makefile.gcc PREFIX=$H- -j"$JOBS" libz.a
  make -s -f win32/Makefile.gcc PREFIX=$H- BINARY_PATH="$P/bin" INCLUDE_PATH="$P/include" LIBRARY_PATH="$P/lib" SHARED_MODE=0 install
else
  CC="$CC" ./configure --static --prefix="$P" >/dev/null && make -s -j"$JOBS" install >/dev/null
fi

# ---- x264 (H.264로 바꿀 때) ----
cd "$W/x264"
CC="$CC" ./configure --prefix="$P" --enable-static --disable-cli --enable-pic --disable-lavf --disable-swscale --disable-ffms --disable-gpac --disable-lsmash ${X264_ARGS[@]+"${X264_ARGS[@]}"} >/dev/null
make -s -j"$JOBS" install-lib-static >/dev/null

# ---- dav1d (AV1 영상의 장면 꺼내기) ----
cd "$W/dav1d-$DAV"
meson setup build --prefix="$P" --libdir=lib --default-library=static --buildtype=release -Denable_tools=false -Denable_tests=false -Denable_examples=false ${CROSS:+--cross-file "$CROSS"} >/dev/null
ninja -C build install >/dev/null

# ---- FFmpeg ----
cd "$W/ffmpeg-$FF"
export PKG_CONFIG_LIBDIR="$P/lib/pkgconfig" PKG_CONFIG_PATH=
./configure --prefix="$P" --pkg-config=pkg-config --pkg-config-flags=--static \
  --extra-version=nasdrive --enable-gpl --enable-static --disable-shared --disable-debug --disable-doc \
  --disable-ffplay --disable-ffprobe --disable-autodetect --enable-zlib --enable-libx264 --enable-libdav1d \
  --disable-devices --enable-indev=lavfi \
  --disable-protocols --enable-protocol=file,pipe,http,tcp \
  --disable-muxer=rtp,rtp_mpegts,rtsp,sap --disable-demuxer=rtsp,sdp,sap \
  --extra-cflags="-I$P/include" --extra-ldflags="-L$P/lib ${EXTRA_LD}" \
  ${FF_ARGS[@]+"${FF_ARGS[@]}"} > "$W/configure.log" || { tail -40 ffbuild/config.log; exit 1; }
EXE=ffmpeg; [ $T = win32-x64 ] && EXE=ffmpeg.exe
make -s -j"$JOBS" "$EXE" >/dev/null 2>"$W/make.log" || { tail -40 "$W/make.log"; exit 1; }
cp "$EXE" "$OUT/$EXE"
case $T in win32-x64) $H-strip "$OUT/$EXE" ;; darwin-*) strip -x "$OUT/$EXE" ;; *) strip "$OUT/$EXE" ;; esac

# ---- 라이선스와 출처 ----
{
  echo "FFmpeg $FF, NAS Drive용 빌드. 이 프로그램 전체는 GNU GPL 버전 2 이상을 따른다."
  echo "구성: $(grep -o '^FFMPEG_CONFIGURATION=.*' ffbuild/config.mak | cut -d= -f2- | sed -E "s#--prefix=[^ ]* ##; s#--extra-[a-z]+='[^']*' ?##g; s#--extra-[a-z]+=[^ ]* ?##g")"
  echo; for f in LICENSE.md COPYING.GPLv2 COPYING.LGPLv2.1; do echo "==== FFmpeg $f"; cat "$f"; echo; done
  echo "==== x264 COPYING"; cat "$W/x264/COPYING"; echo
  echo "==== dav1d COPYING"; cat "$W/dav1d-$DAV/COPYING"; echo
  echo "==== zlib LICENSE"; cat "$W/zlib-$ZLIB/LICENSE"
} > "$OUT/LICENSE.txt"
cat > "$OUT/README.txt" <<R
FFmpeg $FF (https://ffmpeg.org) — NAS Drive와 별개의 프로그램이며 LICENSE.txt의 조건(GPL v2 이상)을 따릅니다.
빌드에 쓴 소스(같은 릴리스에 함께 올려 둠):
  ffmpeg-$FF.tar.xz  sha256 $FF_SHA  https://ffmpeg.org/releases/ffmpeg-$FF.tar.xz
  x264-$X264.tar.gz  https://code.videolan.org/videolan/x264/-/commit/$X264
  dav1d-$DAV.tar.xz  sha256 $DAV_SHA  https://downloads.videolan.org/pub/videolan/dav1d/$DAV/
  zlib-$ZLIB.tar.gz  sha256 $ZLIB_SHA  https://zlib.net/
빌드 방법: https://github.com/zardkim/nas-drive/blob/main/scripts/build-ffmpeg.sh
R
echo "완료: $OUT"; ls -l "$OUT"
