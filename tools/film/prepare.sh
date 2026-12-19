#!/usr/bin/env bash
# Prepares the home page's film for ScrollFilm (src/components/motion/ScrollFilm.tsx).
#
#   tools/film/prepare.sh                      every clip in tools/film/raw/ (scene-1.mp4, scene-2.mp4, …)
#   tools/film/prepare.sh path/to/scene-1.mov  only the clips named
#
# A clip's name (without its extension) is its id: tools/film/raw/scene-1.mp4 becomes the clip "scene-1", which a
# ScrollFilm scene plays with { clip: "scene-1" }. For each clip it writes, under public/film/<id>/:
#   wide.mp4        1600x900 (WIDE), for landscape screens
#   tall.mp4        720x1280 (TALL), the middle of the frame, for portrait screens (phones)
#   first-wide.webp / .avif, first-tall.webp / .avif   the first frame (the scene's poster; the first scene's is the LCP)
#   last-wide.webp / .avif,  last-tall.webp / .avif    the last frame (what the scene dissolves to while its clip loads)
# and lists them in src/data/film.json (which the page reads when it is built).
#
# The videos are H.264 with every frame a keyframe (so any frame can be shown at once while scrolling), no sound,
# fast start. All-keyframe video is large: the defaults keep four 5-second clips at about 15.5 MB wide and 9.5 MB tall.
# Settings can be changed: WIDE=1920x1080 CRF_WIDE=28 TALL=720x1280 CRF_TALL=26 FPS=24 tools/film/prepare.sh
# The clips' prompts and sources are recorded in tools/film/manifest.json (by hand), not here.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
RAW="$ROOT/tools/film/raw"
OUT="$ROOT/public/film"
FPS="${FPS:-24}"
WIDE="${WIDE:-1600x900}"
TALL="${TALL:-720x1280}"
CRF_WIDE="${CRF_WIDE:-27}"
CRF_TALL="${CRF_TALL:-26}"
PRESET="${PRESET:-slow}"
WW="${WIDE%x*}"; WH="${WIDE#*x}"; TW="${TALL%x*}"; TH="${TALL#*x}"

command -v ffmpeg >/dev/null && command -v ffprobe >/dev/null || { echo "ffmpeg and ffprobe are needed" >&2; exit 1; }

if [ "$#" -gt 0 ]; then
  inputs=("$@")
else
  shopt -s nullglob nocaseglob
  inputs=("$RAW"/*.mp4 "$RAW"/*.mov "$RAW"/*.webm "$RAW"/*.mkv)
  shopt -u nocaseglob
fi
[ "${#inputs[@]}" -gt 0 ] || { echo "No clips: put them in tools/film/raw/ (scene-1.mp4, scene-2.mp4, …)" >&2; exit 1; }
mkdir -p "$OUT"

# Every frame a keyframe (-g 1); aq-mode 3 spends more bits on dark gradients (the night sky), where blocks would show.
X264=(-c:v libx264 -preset "$PRESET" -profile:v high -pix_fmt yuv420p -g 1 -keyint_min 1 -sc_threshold 0 -bf 0 -x264-params aq-mode=3 -an -movflags +faststart)

frames() { ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=nb_read_frames -of csv=p=0 "$1"; }

poster() { # poster <video> <frame number> <out without extension>
  ffmpeg -v error -y -i "$1" -vf "select=eq(n\,$2)" -frames:v 1 -c:v libwebp -quality 82 "$3.webp"
  ffmpeg -v error -y -i "$1" -vf "select=eq(n\,$2),format=yuv420p" -frames:v 1 -c:v libaom-av1 -still-picture 1 -crf 30 -b:v 0 -cpu-used 4 "$3.avif" \
    || rm -f "$3.avif"
}

for src in "${inputs[@]}"; do
  base="$(basename "$src")"
  id="${base%.*}"
  [[ "$id" =~ ^[a-z0-9][a-z0-9-]*$ ]] || { echo "Skipped $base: name it like scene-1.mp4 (lower case, digits, hyphens)" >&2; continue; }
  dir="$OUT/$id"
  mkdir -p "$dir"
  echo "== $id"
  # Wide: fill the wide frame. Tall: the middle of the frame (the compositions are centred), cropped to the tall shape.
  ffmpeg -v error -y -i "$src" -vf "fps=$FPS,scale=$WW:$WH:force_original_aspect_ratio=increase:flags=lanczos,crop=$WW:$WH,setsar=1" \
    "${X264[@]}" -crf "$CRF_WIDE" "$dir/wide.mp4"
  ffmpeg -v error -y -i "$src" -vf "fps=$FPS,crop='min(iw,ih*$TW/$TH)':'min(ih,iw*$TH/$TW)',scale=$TW:$TH:flags=lanczos,setsar=1" \
    "${X264[@]}" -crf "$CRF_TALL" "$dir/tall.mp4"
  n="$(frames "$dir/wide.mp4")"
  nt="$(frames "$dir/tall.mp4")"
  [ "$n" = "$nt" ] || echo "  warning: $n wide frames, $nt tall frames" >&2
  for v in wide tall; do
    poster "$dir/$v.mp4" 0 "$dir/first-$v"
    poster "$dir/$v.mp4" "$((n - 1))" "$dir/last-$v"
  done
  echo "  $n frames at $FPS fps; wide $(du -h "$dir/wide.mp4" | cut -f1), tall $(du -h "$dir/tall.mp4" | cut -f1)"
done

# The list ScrollFilm reads (every clip under public/film/, not only those prepared now).
node - "$OUT" "$FPS" "$ROOT/src/data/film.json" <<'NODE'
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const [out, fpsArg, list] = process.argv.slice(2);
const probe = (f) => {
  const j = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-count_frames", "-show_entries", "stream=width,height,nb_read_frames,avg_frame_rate", "-of", "json", f]));
  return j.streams[0];
};
const img = (dir, id, name) => {
  const r = { webp: `/film/${id}/${name}.webp` };
  if (fs.existsSync(path.join(dir, `${name}.avif`))) r.avif = `/film/${id}/${name}.avif`;
  return r;
};
const clips = {};
for (const id of fs.readdirSync(out).sort()) {
  const dir = path.join(out, id);
  const wide = path.join(dir, "wide.mp4");
  const tall = path.join(dir, "tall.mp4");
  if (!fs.statSync(dir).isDirectory() || !fs.existsSync(wide) || !fs.existsSync(tall)) continue;
  const w = probe(wide);
  const t = probe(tall);
  const [a, b] = w.avg_frame_rate.split("/").map(Number);
  const fps = b ? a / b : Number(fpsArg);
  const frames = Math.min(Number(w.nb_read_frames), Number(t.nb_read_frames));
  const variant = (file, s, name) => ({
    video: `/film/${id}/${path.basename(file)}`,
    width: s.width,
    height: s.height,
    bytes: fs.statSync(file).size,
    first: img(dir, id, `first-${name}`),
    last: img(dir, id, `last-${name}`),
  });
  clips[id] = { fps, frames, duration: +(frames / fps).toFixed(3), wide: variant(wide, w, "wide"), tall: variant(tall, t, "tall") };
}
fs.writeFileSync(list, JSON.stringify({ version: 1, clips }, null, 2) + "\n");
const mb = (k) => (Object.values(clips).reduce((s, c) => s + c[k].bytes, 0) / 1e6).toFixed(1);
console.log(`src/data/film.json: ${Object.keys(clips).join(", ") || "no clips"} (wide ${mb("wide")} MB, tall ${mb("tall")} MB in all)`);
NODE

# How seamless the cuts are: the last frame of each clip against the first of the next (1 is identical).
ids=($(ls -d "$OUT"/*/ 2>/dev/null | xargs -n1 basename | sort))
for ((i = 0; i + 1 < ${#ids[@]}; i++)); do
  a="$OUT/${ids[$i]}/last-wide.webp"
  b="$OUT/${ids[$((i + 1))]}/first-wide.webp"
  [ -f "$a" ] && [ -f "$b" ] || continue
  ssim="$(ffmpeg -v info -i "$a" -i "$b" -lavfi ssim -f null - 2>&1 | sed -n 's/.*All:\([0-9.]*\).*/\1/p' | tail -1)"
  echo "cut ${ids[$i]} -> ${ids[$((i + 1))]}: SSIM ${ssim:-?} (1 = the same frame)"
done
