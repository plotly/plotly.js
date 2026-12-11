#!/bin/bash
# Builds the two plotly.js bundles that demo.html compares, into libs/ (not in git):
#   libs/release-4.3.1.min.js  release 4.3.1 from the plotly CDN, if it is not there yet
#   libs/demo-after.min.js     this branch plus the spike patches of the speed work doc
# The spikes also patch @plotly/regl, regl-scatter2d and regl-line2d. The script makes the patched
# copies in libs/patched/ (not in git) if they are missing. spikes/README.md describes each patch.
# src/ must have no changes. The script applies the patches, builds, and puts src/ back.
# EXTRA="patch ..." adds more spike patches, and OUT=libs/name.min.js names another bundle.
# The video uses EXTRA=merged-markers OUT=libs/demo-svg.min.js for its SVG scenes.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
STACK="markers-no-msaa line-decimation line-decimation-fast wasm-split-positions scattergl-direct-colors
gl-drag-snapshot gl-snapshot-cache gl-wheel-snapshot select-indices-in-drag scattergl-gpu-colorscale
wasm-spatial-sort lean-positions chunked-split float32-input columns-split"

mkdir -p "$here/libs"
if [ ! -f "$here/libs/release-4.3.1.min.js" ]; then
    curl -fsSL -o "$here/libs/release-4.3.1.min.js" https://cdn.plot.ly/plotly-4.3.1.min.js
fi

# The patched dependency copies: each is the installed file plus its chain of spike patches
patched="$here/libs/patched"
mkdir -p "$patched"
make_patched() {
    local out="$1" src="$2"
    shift 2
    [ -f "$patched/$out" ] && return
    local tmp
    tmp=$(mktemp)
    cp "$root/node_modules/$src" "$tmp"
    for p in "$@"; do patch -s "$tmp" <"$here/spikes/$p.patch"; done
    mv "$tmp" "$patched/$out"
    echo "made libs/patched/$out"
}
make_patched regl-srckey.js @plotly/regl/dist/regl.unchecked.js regl-source-key
make_patched line2d-split.js regl-line2d/index.js line2d-fast line2d-split
make_patched scatter2d-columns.js regl-scatter2d/bundle.js scatter2d-fast scatter2d-split scatter2d-colors \
    scatter2d-direct-colors scatter2d-spatial-order scatter2d-gpu-colorscale scatter2d-depth-prepass \
    scatter2d-lazy-fract scatter2d-float32 scatter2d-idle-fract scatter2d-columns

cd "$root"
if [ -n "$(git status --porcelain -- src)" ]; then
    echo "src/ has changes. Commit or stash them first." >&2
    exit 1
fi
restore() {
    cd "$root"
    git checkout -- src
    git ls-files --others --exclude-standard -- src | xargs rm -f
}
trap restore EXIT
for p in $STACK ${EXTRA:-}; do git apply "devtools/benchmarks/spikes/$p.patch"; done
cd "$here"
node build-plotly.mjs "${OUT:-libs/demo-after.min.js}" \
    --alias @plotly/regl=libs/patched/regl-srckey.js \
    --alias regl-scatter2d=libs/patched/scatter2d-columns.js \
    --alias regl-line2d=libs/patched/line2d-split.js
