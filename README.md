# MathPad

**Live math on paper** — Calca-inspired notebook built with TipTap on the web.

Type variables and expressions; end a line with `=>` for an inline result. Drag highlighted numbers to scrub.

> **Product surface for demos and awards: the web app.**  
> `mathpad_mobile/` is a **preview companion** (subset of the Native engine), not full feature parity. Prefer `pnpm test` for CI; use `pnpm test:mobile-goldens` when changing Dart math.

## Award demo

See [DEMO.md](./DEMO.md) for a 45s silent screen-recording script. Use **Advanced** only if you need engine/sync; default UI is paper-first.

## Quick start (web)

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

### 30-second wow

1. Open the welcome notebook (first visit seeds it automatically).
2. Change `qty` or drag a scrubbable number.
3. Add a line: `mean([1, 2, 3, 4]) =>`
4. Type `/` for inserts; optional **Starlark** code block for script cells.
5. Export **.mathpad** or sync with the cloud icon if Turso is configured.

```bash
pnpm test                 # vitest (native goldens + Starlark WASM + export)
pnpm test:mobile-goldens  # Dart VM goldens (no Flutter UI)
pnpm build:starlark       # rebuild Starlark WASM (rustc + wasm-pack)
pnpm build
```

### Persistence

| Mode | Store |
|------|--------|
| Default | Browser library (`lib/documents/local-store.ts`) |
| Optional remote | Turso/libSQL via `app/actions/documents.ts` — requires auth session (`lib/auth/session.ts`). Set `MATHPAD_ALLOW_ANON=1` for **local dev only**. See `.env.example`. |

Hosted multi-user **must not** rely on anon alone — documents are scoped by `user_id`.

## Engines

- **Native (Calca)** — default; `lib/calculator.ts` (façade also `@/lib/math` re-exports).
- **Starlark (WASM)** — optional toolbar mode + fenced `starlark` code blocks. See [docs/LANGUAGE.md](./docs/LANGUAGE.md).

## Mobile preview

```bash
cd mathpad_mobile
flutter pub get && flutter run   # UI (SDK must match project)
dart run tool/run_goldens.dart   # engine goldens (recommended)
```

## Repo map

| Path | Role |
|------|------|
| `components/calca-editor.tsx` | Web shell |
| `lib/calculator.ts` / `lib/math-engine.ts` | Native evaluation |
| `lib/starlark/` | Starlark WASM |
| `lib/documents/` | Local library + export/import + sync |
| `plans/` | Advisor implementation plans |
| `mathpad_mobile/` | Flutter preview |
| `go-starlark-wasm/` | Size benchmark only (not shipped) |

## License

See repository / upstream templates as applicable.
