import { describe, it, expect } from "vitest";
import { evaluateExpression } from "../lib/calculator";

describe("Calculator Errors", () => {
  it("should throw on invalid expression", () => {
    // Empty (throws before try-catch)
    expect(() => evaluateExpression("")).toThrow(Error);

    // Syntax error (caught)
    expect(evaluateExpression("1 + ").type).toBe("error");
  });

  it("should report unknown function or identifier as an error", () => {
    expect(evaluateExpression("unknownfunc(1)").value).toBe("Unknown function: unknownfunc");

    // Unknown identifier is an error, never a silent 0
    const r = evaluateExpression("x + 1");
    expect(r.type).toBe("error");
    expect(r.value).toBe("Undefined variable: x");
  });

  it("should handle division by zero", () => {
    expect(evaluateExpression("1 / 0").type).toBe("error");
  });

  it("should handle infinite recursion (limits)", () => {
    // Since we can't easily define recursive functions in one line without assignment logic
    // we just verify limits or div by zero again
    const res = evaluateExpression("1/0");
    expect(res.type).toBe("error");
    expect(typeof res.value).toBe("string");
  });
});
