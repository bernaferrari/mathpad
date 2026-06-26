import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import init, { evaluate } from "../lib/starlark/pkg/mathpad_starlark.js"

describe("starlark wasm engine", () => {
  it("evaluates expressions via wasm-bindgen", async () => {
    const wasmPath = resolve(__dirname, "../public/starlark/mathpad_starlark_bg.wasm")
    const bytes = readFileSync(wasmPath)
    await init(bytes)
    const raw = evaluate("1 + 2 * 3", JSON.stringify({ variables: {} }))
    const out = JSON.parse(raw)
    expect(out.ok).toBe(true)
    expect(out.value).toBe(7)
  })

  it("supports assignments in globals", async () => {
    const wasmPath = resolve(__dirname, "../public/starlark/mathpad_starlark_bg.wasm")
    const bytes = readFileSync(wasmPath)
    await init(bytes)
    const raw = evaluate("x = 10\ny = x * 2", JSON.stringify({ variables: {} }))
    const out = JSON.parse(raw)
    expect(out.ok).toBe(true)
    expect(out.globals.y).toBe(20)
  })
})
