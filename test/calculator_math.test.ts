import { describe, it, expect } from "vitest";
import { evaluateExpression } from "../lib/calculator";

describe("Calculator Math & Logic", () => {
  it("should handle basic math functions", () => {
    expect(evaluateExpression("sqrt(16)").value).toBe(4);
    expect(evaluateExpression("abs(-5)").value).toBe(5);
    expect(evaluateExpression("pow(2, 3)").value).toBe(8);
    expect(evaluateExpression("floor(5.9)").value).toBe(5);
    expect(evaluateExpression("ceil(5.1)").value).toBe(6);
    expect(evaluateExpression("round(5.5)").value).toBe(6);
  });

  it("should handle trigonometric functions", () => {
    // sin(0) = 0
    expect(evaluateExpression("sin(0)").value).toBe(0);
    // cos(0) = 1
    expect(evaluateExpression("cos(0)").value).toBe(1);
    // tan(0) = 0
    expect(evaluateExpression("tan(0)").value).toBe(0);
  });

  it("should handle statistical functions", () => {
    // Variance: [1, 2, 3] -> mean=2 -> ((1-2)^2 + (2-2)^2 + (3-2)^2)/3 = (1+0+1)/3 = 2/3
    const resVar = evaluateExpression("variance([1, 2, 3])").value as number;
    expect(resVar).toBeCloseTo(2 / 3, 5);

    // Stddev: sqrt(variance)
    const resStd = evaluateExpression("stddev([1, 2, 3])").value as number;
    expect(resStd).toBeCloseTo(Math.sqrt(2 / 3), 4);

    // Median: [1, 5, 10] -> 5
    expect(evaluateExpression("median([1, 5, 10])").value).toBe(5);
    // Median: [1, 2, 3, 4] -> (2+3)/2 = 2.5
    expect(evaluateExpression("median([1, 2, 3, 4])").value).toBe(2.5);

    // Mode: [1, 2, 2, 3] -> 2
    expect(evaluateExpression("mode([1, 2, 2, 3])").value).toBe(2);
  });

  it("should handle array logic", () => {
    expect(evaluateExpression("first([10, 20, 30])").value).toBe(10);
    expect(evaluateExpression("last([10, 20, 30])").value).toBe(30);

    // len/length
    expect(evaluateExpression("len([1, 2, 3])").value).toBe(3);
    expect(evaluateExpression("length([1, 2])").value).toBe(2);
  });

  it("should handle if conditions", () => {
    expect(evaluateExpression("if(1 > 0, 100, 200)").value).toBe(100);
    expect(evaluateExpression("if(1 == 2, 100, 200)").value).toBe(200);

    // Nested if
    // if(1>0, if(2>1, 5, 6), 0) -> 5
    expect(evaluateExpression("if(1 > 0, if(2 > 1, 5, 6), 0)").value).toBe(5);
  });

  it("should handle lazy evaluation in if", () => {
    // Division by zero generally throws, but if it's in the untaken branch, it should be skipped
    // Note: evaluateExpression throws on "Division by zero"
    const safeExpr = "if(1 > 0, 10, 1/0)";
    expect(evaluateExpression(safeExpr).value).toBe(10);

    // If we took the false branch, it would error
    // expect(() => evaluateExpression("if(0 > 1, 10, 1/0)")).toThrow("Division by zero");
  });

  it("should handle algebra integration", () => {
    // simplify(2x + 3x) -> 5.0x
    expect(evaluateExpression("simplify('2x + 3x')").value).toBe("5.0x");
    // solve(2x - 10 = 0) -> 5 (returns number for single solution)
    expect(evaluateExpression("solve('2x - 10 = 0')").value).toBe(5);
  });

  it("should handle numerical integration", () => {
    const ctx = {
      variables: {},
      customFunctions: {
        square: { name: "square", params: ["x"], body: "x * x" },
      },
    };

    // integrate(x^2, 0, 1) -> 1/3
    const res1 = evaluateExpression("integrate(square, 0, 1)", ctx.variables, false, ctx.customFunctions);
    expect(res1.value).toBeCloseTo(0.3333, 3);

    // integrate(sin, 0, PI) -> 2
    const res2 = evaluateExpression("integrate('sin', 0, 3.1415926)", ctx.variables, false, ctx.customFunctions);
    expect(res2.value).toBeCloseTo(2.0, 3);
  });
});
