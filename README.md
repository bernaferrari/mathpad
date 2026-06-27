# MathPad

Calca-inspired live math notebook: **TipTap** on the web, **Flutter** on mobile. Write variables and expressions; append `=>` for inline results.

## Quick start (web)

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
pnpm test              # vitest (includes golden native + Starlark WASM)
pnpm build:starlark    # rebuild Rust Starlark → WASM (needs rustc + wasm-pack)
pnpm build             # Next production build
```

Optional server docs (Turso/libSQL): set `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN` (see `lib/db/index.ts`). Without them, documents live in the browser (`lib/documents/local-store.ts`).

## Engines

- **Native (Calca)** — default; full TS math engine.
- **Starlark (WASM)** — optional; see [docs/LANGUAGE.md](./docs/LANGUAGE.md).

## Mobile

```bash
cd mathpad_mobile
flutter pub get
flutter run
flutter test
```

Mobile is a **preview subset** of the web Native engine. See `docs/LANGUAGE.md`.

## Repo map

| Path | Role |
|---|---|
| `components/calca-editor.tsx` | Main web UI |
| `lib/calculator.ts` / `lib/math-engine.ts` | Native evaluation |
| `lib/starlark/` | Starlark WASM glue + pkg |
| `lib/documents/` | Local library + export/import |
| `mathpad_mobile/` | Flutter app |
| `go-starlark-wasm/` | Size benchmark only (not shipped) |
| `test/golden_native.test.ts` | Semantic golden suite |

## License

See repository / upstream templates as applicable.
