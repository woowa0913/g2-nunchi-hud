#!/bin/zsh
set -eu
cd "${0:A:h}"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
say -v 'Yuna (한국어(한국))' -o "$tmp/audio.aiff" '아빠, 지금은 양치 안 할래. 공룡이랑 더 놀고 싶어.'
ffmpeg -y -loglevel error -i "$tmp/audio.aiff" -ar 16000 -ac 1 -f s16le sample.pcm
