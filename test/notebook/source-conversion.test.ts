import { expect, it } from "vitest"
import { evaluateExpression } from "../../lib/calculator"
import { delocalize, localizeSource } from "../../lib/notebook/locale"

it.each(['"20% tip on 100"', '"area of circle radius 3"', '"area rectangle 2 by 3"'])(
  "keeps natural language inside strings intact: %s",
  (source) => {
    expect(evaluateExpression(source).value).toBe(JSON.parse(source))
  },
)
it("does not read a quoted answer arrow as an assignment chain", () => {
  expect(evaluateExpression('message = "A => B"').value).toBe("A => B")
})
it("preserves single-quoted and escaped strings during decimal conversion", () => {
  expect(delocalize(String.raw`'1,5;2' + "a\"1,5;2"`, ",")).toBe(String.raw`'1,5;2' + "a\"1,5;2"`)
  expect(localizeSource(String.raw`'1.5, 2' + "a\"1.5, 2"`, ",")).toBe(String.raw`'1.5, 2' + "a\"1.5, 2"`)
})
it("leaves inline comments intact during decimal conversion", () => {
  expect(delocalize("x = 1,5 // 1,5; 2", ",")).toBe("x = 1.5 // 1,5; 2")
  expect(localizeSource("x = 1.5 // 1.5, 2", ",")).toBe("x = 1,5 // 1.5, 2")
})
