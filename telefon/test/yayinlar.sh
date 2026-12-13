#!/usr/bin/env bash
# Sanal telefondaki deneme için kısa yayınlar üretir (renk çubukları + ses). Gerçek kanal içermez.
set -euo pipefail
OUT="$1"; mkdir -p "$OUT"; cd "$OUT"
FF="ffmpeg -hide_banner -loglevel error -y"
V="-c:v libx264 -preset veryfast -profile:v main -pix_fmt yuv420p -g 50 -b:v 900k"
src() { echo "-f lavfi -i $1=size=960x540:rate=25 -f lavfi -i sine=frequency=$2:sample_rate=48000 -t $3"; }
# 1: MPEG-TS + MP2 ses (uydu/kablo kanallarında yaygın; çoğu telefon kendi başına çalamaz)
$FF $(src testsrc2 440 120) $V -c:a mp2 -b:a 192k -f mpegts k1.ts
# 2: MPEG-TS + AC-3 ses
$FF $(src smptehdbars 550 120) $V -c:a ac3 -b:a 192k -f mpegts k2.ts
# 3: HLS + AAC
$FF $(src testsrc 660 120) $V -c:a aac -f hls -hls_time 4 -hls_list_size 0 k3.m3u8
# Film: MP4
$FF $(src testsrc2 330 300) $V -c:a aac -movflags +faststart film.mp4
ls -la
