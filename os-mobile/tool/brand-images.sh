#!/usr/bin/env bash
# Renders the app icon and splash images in assets/launcher/ from the CouncilGPT
# mark (assets/brand/councilgpt-*.svg, copies of public/brand/). Needs
# rsvg-convert (brew install librsvg). After running it, regenerate the native
# files:
#   dart run flutter_launcher_icons && dart run flutter_native_splash:create
#
# Colors are the web's tokens (app/globals.css) in sRGB, as in
# lib/app/theme/tokens.dart:
#   ink   #1A1815  --ink / --foreground (light)   icon background
#   paper #FBFAF7  --background (light)           splash, light mode
#   night #131311  --background (dark)            splash, dark mode
set -euo pipefail
cd "$(dirname "$0")/.."
command -v rsvg-convert >/dev/null || { echo "rsvg-convert not found (brew install librsvg)" >&2; exit 1; }

INK='#1A1815'
OUT=assets/launcher
mkdir -p "$OUT"

# The mark's paths, without the outer <svg>. The 512 viewBox already holds
# about 8% padding around the glyph.
mark() { sed -E 's/^.*<\/title>//; s/<\/svg>$//' "assets/brand/councilgpt-$1.svg"; }

# render <out.png> <canvas px> <background or none> <mark px> <white|black>
render() {
  local out=$1 canvas=$2 bg=$3 size=$4 color=$5
  local off=$(( (canvas - size) / 2 ))
  local rect=''
  [ "$bg" = none ] || rect="<rect width=\"$canvas\" height=\"$canvas\" fill=\"$bg\"/>"
  printf '<svg xmlns="http://www.w3.org/2000/svg" width="%s" height="%s" viewBox="0 0 %s %s">%s<svg x="%s" y="%s" width="%s" height="%s" viewBox="0 0 512 512">%s</svg></svg>' \
    "$canvas" "$canvas" "$canvas" "$canvas" "$rect" "$off" "$off" "$size" "$size" "$(mark "$color")" \
    | rsvg-convert -w "$canvas" -h "$canvas" -o "$OUT/$out"
}

# App icon (iOS and legacy Android): white mark on ink, full bleed square.
render icon.png 1024 "$INK" 640 white
# Android adaptive foreground: the launcher masks to as little as the inner
# 66/108 circle, so the mark stays well inside it.
render icon_foreground.png 1024 none 480 white
# Splash (pre-Android 12 and iOS): drawn at 4x, so 768 px is 192 pt.
render splash_light.png 768 none 448 black
render splash_dark.png 768 none 448 white
# Android 12+ splash icon: 1152 px canvas, shown inside a 768 px circle.
render splash_android12_light.png 1152 none 512 black
render splash_android12_dark.png 1152 none 512 white

ls -l "$OUT"
