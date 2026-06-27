# Go Starlark WASM size benchmark

Separate from Rust `crates/mathpad-starlark`. Measures how heavy
[`go.starlark.net`](https://pkg.go.dev/go.starlark.net) is as WebAssembly,
with a minimal `EvaluateJSON` surface (same idea as the Rust embed).

## Build & measure

```bash
./build.sh
cat dist/SIZES.txt
```

Requires Go 1.22+ (tested with 1.26). Optional: `wasmtime` for a WASI smoke test.

## Results (2026-06-27, go1.26.4 darwin/arm64, `-ldflags="-s -w" -trimpath`)

| Artifact | Bytes | Size |
|---|---:|---|
| Go `GOOS=js` stripped | 5_450_098 | **5.2 MB** |
| Go `GOOS=js` unstripped | 5_560_477 | 5.3 MB |
| Go `GOOS=wasip1` stripped | 5_419_668 | **5.2 MB** |
| Go `wasm_exec.js` (runtime glue) | 16_992 | 20 KB |
| Rust `starlark-rust` → wasm-pack (reference) | 3_189_406 | **3.0 MB** |

Smoke (`wasmtime` + wasip1): `1 + 2 * 3` → `{"ok":true,"value":7,...}`.

### Takeaways

- **Go Starlark WASM is heavier than Rust here (~5.2 MB vs ~3.0 MB)**, even with
  symbol stripping. Much of that is the **Go runtime** (scheduler, GC, reflection,
  `encoding/json`, maps) plus the interpreter — not our thin wrapper.
- Browser builds also need **`wasm_exec.js`** (~17 KB) alongside the module.
- WASI vs `js/wasm` is almost the same size for this program; switching targets
  does not save much.
- TinyGo was **not** available in this environment; it sometimes shrinks Go WASM
  a lot but support for full `go.starlark.net` is often incomplete — worth a
  follow-up if installed.

Re-run `./build.sh` after Go upgrades; numbers will move.
