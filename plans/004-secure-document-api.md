# Plan 004: Secure document server actions before any public multi-user deploy

> **Drift check**: `git diff --stat 0d372c9..HEAD -- app/actions/documents.ts lib/db/ lib/documents/remote-sync.ts`

## Status

- **Priority**: P1 (launch blocker for hosted multi-user)
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `0d372c9`, 2026-06-27

## Why this matters

`app/actions/documents.ts` exposes `saveDocument`, `getDocuments`, `getDocument`, `deleteDocument` as `"use server"` **with no authentication or ownership checks**. Anyone who can invoke server actions against a deployed instance with Turso configured can read/write **all** documents (IDOR / missing access control). Local-only `localStorage` is fine for single-user demos; **award-winning hosted product cannot ship this**.

## Current state

```9:52:app/actions/documents.ts
export async function saveDocument(...) { await db.update/insert ... }
export async function getDocuments() { return await db.select()... }
export async function deleteDocument(id: string) { await db.delete... }
```

Schema `lib/db/schema.ts`: `documents` has `id`, `title`, `content`, `lastModified` — **no `user_id`**.

Client sync: `lib/documents/remote-sync.ts` pulls/pushes optimistically.

## In scope

- `lib/db/schema.ts` — add `user_id` (text, not null for new rows)
- `app/actions/documents.ts` — auth gate + ownership filters
- Migration notes in README (drizzle push)
- `.env.example` with `TURSO_*` and chosen auth env vars **names only**
- Tests: optional vitest for pure helpers (ownership filter functions)

## Out of scope

- Full OAuth UI redesign
- E2E Playwright (optional later)
- Encrypting localStorage

## Auth approach (prescriptive for executor)

Pick **one** minimal approach (do not invent a second):

**Recommended**: NextAuth/Auth.js **or** Clerk **or** a signed httpOnly session cookie you already know — if none installed, implement **passwordless dev bypass**:

1. If `process.env.MATHPAD_ALLOW_ANON === "1"` **and** `NODE_ENV !== "production"`, use fixed dev user id `dev-local`.
2. Else require `MATHPAD_SESSION_SECRET` and a minimal session: cookie `mathpad_uid` set by a tiny `app/api/auth/dev-login/route.ts` **only when** `MATHPAD_ALLOW_ANON=1`.
3. In production without real auth provider configured, **server actions must throw** `Unauthorized` and remote-sync must treat errors as “offline only” (already partially true).

Add `user_id` column; all queries `.where(and(eq(documents.id, id), eq(documents.user_id, uid)))`.

## Steps

### 1. Schema

Add `user_id: text().notNull()` to documents. Document `pnpm db:push` for Turso.

### 2. `requireUserId()` helper in `app/actions/documents.ts` or `lib/auth/session.ts`

Returns user id string or throws.

### 3. Scope all CRUD

- `getDocuments`: filter by user_id
- `getDocument` / `delete` / `update`: ownership check; not found if wrong user (no oracle)

### 4. Client

`remote-sync.ts`: on 401/error, set a user-visible flag; do not wipe local library.

### 5. README security note

“Hosted multi-user requires auth; default is local-first single browser.”

## Done criteria

- [ ] Unauthenticated production-like env cannot list others’ docs (manual or test with two user ids)
- [ ] Schema has user_id
- [ ] `pnpm test` still passes (mock auth in tests if actions imported — prefer not importing actions from unit tests)

## STOP conditions

- Do not commit real secrets. Never print env values.
- Do not leave `MATHPAD_ALLOW_ANON=1` documented as OK for production.

## Maintenance note

Any new server action touching documents must call `requireUserId()` first.

