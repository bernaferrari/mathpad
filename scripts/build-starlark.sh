#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CRATE="$ROOT/crates/mathpad-starlark"
OUT="$ROOT/lib/starlark/pkg"
PUBLIC="$ROOT/public/starlark"

export RUSTFLAGS='--cfg getrandom_backend="wasm_js"'
cd "$CRATE"
wasm-pack build --target web --out-dir "$OUT" --release
mkdir -p "$PUBLIC"
cp "$OUT/mathpad_starlark_bg.wasm" "$PUBLIC/"
echo "Starlark WASM ready at $OUT and $PUBLIC"
