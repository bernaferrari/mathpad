#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p dist

echo "go mod tidy..."
go mod tidy

LDFLAGS='-s -w'

echo "Building GOOS=js GOARCH=wasm (browser)..."
GOOS=js GOARCH=wasm go build -trimpath -ldflags="$LDFLAGS" -o dist/starlark_js.wasm .

echo "Building GOOS=wasip1 GOARCH=wasm (WASI)..."
GOOS=wasip1 GOARCH=wasm go build -trimpath -ldflags="$LDFLAGS" -o dist/starlark_wasip1.wasm .

# Also unstripped for reference
echo "Building unstripped js wasm..."
GOOS=js GOARCH=wasm go build -trimpath -o dist/starlark_js_unstripped.wasm .

# Copy wasm_exec.js from Go toolchain for completeness
GOROOT="$(go env GOROOT)"
cp "$GOROOT/lib/wasm/wasm_exec.js" dist/wasm_exec.js 2>/dev/null || \
  cp "$GOROOT/misc/wasm/wasm_exec.js" dist/wasm_exec.js 2>/dev/null || true

# Optional: wasm-opt if present
if command -v wasm-opt >/dev/null 2>&1; then
  echo "Running wasm-opt -Oz on js wasm..."
  wasm-opt -Oz dist/starlark_js.wasm -o dist/starlark_js_opt.wasm
  wasm-opt -Oz dist/starlark_wasip1.wasm -o dist/starlark_wasip1_opt.wasm
else
  echo "wasm-opt not found; skipping extra optimize pass"
fi

# Compare with Rust artifact if present
RUST_WASM="../../lib/starlark/pkg/mathpad_starlark_bg.wasm"
if [[ ! -f "$RUST_WASM" ]]; then
  RUST_WASM="../lib/starlark/pkg/mathpad_starlark_bg.wasm"
fi

{
  echo "Go Starlark WASM size benchmark"
  echo "generated: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "go: $(go version)"
  echo "module: $(grep 'go.starlark.net' go.sum | head -1 || true)"
  echo
  echo "FILE                                              BYTES     HUMAN"
  for f in dist/*.wasm dist/wasm_exec.js; do
    [[ -f "$f" ]] || continue
    bytes=$(wc -c < "$f" | tr -d ' ')
    human=$(du -h "$f" | awk '{print $1}')
    printf "%-48s %10s  %s\n" "$f" "$bytes" "$human"
  done
  if [[ -f "$RUST_WASM" ]]; then
    bytes=$(wc -c < "$RUST_WASM" | tr -d ' ')
    human=$(du -h "$RUST_WASM" | awk '{print $1}')
    printf "%-48s %10s  %s\n" "$RUST_WASM (rust starlark-rust)" "$bytes" "$human"
  fi
  echo
  echo "Smoke (wasip1 via wasmtime or wazero if available):"
} | tee dist/SIZES.txt

# Smoke test wasip1 if wasmtime exists
if command -v wasmtime >/dev/null 2>&1; then
  echo -n "wasmtime 1+2*3 => " | tee -a dist/SIZES.txt
  wasmtime run -- dist/starlark_wasip1.wasm '1 + 2 * 3' '{}' | tee -a dist/SIZES.txt
elif command -v wasmer >/dev/null 2>&1; then
  echo -n "wasmer 1+2*3 => " | tee -a dist/SIZES.txt
  wasmer run dist/starlark_wasip1.wasm -- '1 + 2 * 3' '{}' | tee -a dist/SIZES.txt
else
  # Go can't run wasip1 host easily; try with node + wasi if available is complex
  echo "No wasmtime/wasmer; skip runtime smoke (build sizes still valid)." | tee -a dist/SIZES.txt
fi

cat dist/SIZES.txt
