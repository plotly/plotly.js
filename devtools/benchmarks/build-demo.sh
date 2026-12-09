#!/bin/bash
# Builds the two plotly.js bundles that demo.html compares, into libs/ (not in git):
#   libs/release-4.3.1.min.js  release 4.3.1 from the plotly CDN, if it is not there yet
#   libs/demo-after.min.js     this branch plus the spike patches of the speed work doc
# The spikes also patch @plotly/regl, regl-scatter2d and regl-line2d. The build takes the patched
# copies from libs/patched/, which is not in git. spikes/README.md names the patch for each.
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

for f in regl-srckey.js scatter2d-columns.js line2d-split.js; do
    if [ ! -f "$here/libs/patched/$f" ]; then
        echo "Missing libs/patched/$f: make it with the regl and scatter2d patches in spikes/" >&2
        exit 1
    fi
done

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
