#!/usr/bin/env bash
# Trích khung full-res tại các thời điểm (giây) để xem kỹ chữ/layout:  bash frames_at.sh video.mp4 out_dir 1.0 4.5 9.2 ...
set -e; V="${1:?video}"; OUT="${2:?thư mục ra}"; shift 2; mkdir -p "$OUT"
for t in "$@"; do ffmpeg -y -loglevel error -ss "$t" -i "$V" -frames:v 1 "$OUT/t_${t}.png" && echo "$OUT/t_${t}.png"; done
