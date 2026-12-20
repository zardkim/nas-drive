#!/usr/bin/env bash
# 빌드한 FFmpeg가 앱이 쓰는 일을 할 수 있고, 막아 둔 것은 정말 빠졌는지 본다.
#   scripts/check-ffmpeg.sh <ffmpeg 경로>
set -euo pipefail
F=$1; D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
"$F" -hide_banner -version | head -1
# 목록을 먼저 받아 둔다. grep -q가 일찍 끝나면 FFmpeg가 SIGPIPE로 끝나 pipefail에 걸린다
for k in encoders decoders demuxers protocols; do "$F" -hide_banner "-$k" > "$D/$k.txt" 2>&1; done
has() { grep -qw -- "$2" "$D/$1.txt"; }
for x in "encoders libx264" "encoders aac" "encoders mjpeg" "decoders libdav1d" "decoders hevc" "decoders png" "demuxers matroska" "demuxers mov" "protocols http" "protocols tcp" "protocols file"; do has $x || { echo "없음: $x" >&2; exit 1; }; done
for x in "protocols https" "protocols rtmp" "protocols udp" "protocols ftp" "protocols concat" "protocols data" "protocols crypto" "encoders libfdk_aac"; do ! has $x || { echo "있으면 안 됨: $x" >&2; exit 1; }; done
# 시험 영상(H.264+AAC)을 만들고, 장면을 꺼내고, 소리만 바꿔 조각 mp4로 보낸다. 앱이 하는 일과 같다
"$F" -v error -nostdin -f lavfi -i testsrc=s=320x240:d=2 -f lavfi -i sine=d=2 -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -shortest "$D/t.mp4"
"$F" -v error -nostdin -i "$D/t.mp4" -map 0:v:0 -frames:v 1 -c:v mjpeg -f image2pipe pipe:1 > "$D/t.jpg"
"$F" -v error -nostdin -i "$D/t.mp4" -c:v copy -c:a aac -movflags frag_keyframe+empty_moov+default_base_moof -f mp4 pipe:1 > "$D/f.mp4"
"$F" -v error -nostdin -f lavfi -i testsrc=d=1 -frames:v 1 -c:v png "$D/t.png"
"$F" -v error -nostdin -i "$D/t.png" -f null -
for f in t.mp4 t.jpg f.mp4 t.png; do [ -s "$D/$f" ] || { echo "비었음: $f" >&2; exit 1; }; done
echo "확인 끝: $(wc -c < "$F") 바이트"
