import { afterEach, expect, it, vi } from "vitest"
import type { NotebookEvaluation, NotebookRequest } from "../../lib/math/notebook.worker"
import { ScopeReader } from "../../lib/math/scope-history"
import { evaluateExpression } from "../../lib/calculator"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

it("transfers a compact display contract while diagrams and graphs retain full historical worker scopes", async () => {
  const responses: unknown[] = []
  const worker = {
    postMessage: (response: unknown) => responses.push(structuredClone(response)),
    onmessage: undefined as ((event: { data: unknown }) => void) | undefined,
  }
  vi.stubGlobal("self", worker)
  await import("../../lib/math/notebook.worker")
  const send = (rawLines: string[]) => {
    let pos = 0
    const request: NotebookRequest = {
      kind: "notebook",
      rawLines,
      lines: rawLines.map((text) => {
        const line = { text, pos }
        pos += text.length + 2
        return line
      }),
    }
    worker.onmessage!({ data: request })
    return responses.at(-1) as NotebookEvaluation
  }
  const source = [
    "a = 2",
    "f(x) = x + a",
    "data = [3, 7]",
    "```diagram",
    "pie",
    '  "Total" : ${sum(data)}',
    '  "Function" : ${f(2)}',
    "```",
    "a = 9",
    "f(2) =>",
  ]
  const response = send(source)
  expect(Object.keys(response).sort()).toEqual(["diagrams", "doc", "scopes", "sparklines"])
  expect(response.diagrams?.[3].source).toContain('"Total" : 10')
  expect(response.diagrams?.[3].source).toContain('"Function" : 4')
  expect(response.diagrams?.[3].problems).toEqual([])
  expect(response.sparklines[7]).toBeDefined()
  expect([...response.doc.results.values()][0].value).toBe(11)
  expect(response.doc.variables.data).toEqual([3, 7])
  const reader = new ScopeReader(response.scopes)
  expect(reader.at(7)?.variables.data).toBeUndefined()
  expect(reader.at(7)?.variables.a).toBe(2)
  expect(reader.at(8)?.variables.a).toBe(9)
  const edited = send([...source.slice(0, 8), "a = missing", "f(2) =>"])
  expect(new ScopeReader(edited.scopes).at(9)?.variables.a).toBeUndefined()
  expect([...edited.doc.results.values()][0].type).toBe("error")
  worker.onmessage!({
    data: {
      kind: "graph",
      source: source.join("\n"),
      variables: response.doc.variables,
      functions: response.doc.functions,
      functionNames: ["f"],
      min: 0,
      max: 2,
      samples: 2,
    },
  })
  expect(responses.at(-1)).toEqual([{ name: "f", points: [9, 10, 11] }])
  worker.onmessage!({
    data: {
      kind: "graph",
      variables: response.doc.variables,
      functions: response.doc.functions,
      functionNames: ["f"],
      min: 0,
      max: 10,
      samples: 1000,
    },
  })
  const [{ points }] = responses.at(-1) as { points: number[] }[]
  expect(points).toHaveLength(501)
  expect(points[0]).toBe(9)
  expect(points.at(-1)).toBe(19)
})

it("evaluates frozen null-prototype scopes without mutating their bindings", () => {
  const variables = Object.freeze(Object.assign(Object.create(null), { a: 2, values: Object.freeze([1, 3]) }))
  const functions = Object.freeze(
    Object.assign(Object.create(null), { f: Object.freeze({ name: "f", params: ["a"], body: "a + 1" }) }),
  )
  expect(evaluateExpression("f(a) + sum(values)", variables, false, functions).value).toBe(7)
  expect(evaluateExpression("map(values, it + a)", variables, false, functions).value).toEqual([3, 5])
  expect(variables.a).toBe(2)
  expect(variables.values).toEqual([1, 3])
  expect(functions.f.body).toBe("a + 1")
})
