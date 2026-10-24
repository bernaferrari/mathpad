import { describe, it, expect } from "vitest";
import { parseDocument, evaluateExpression } from "../lib/calculator";

describe("Calculator Parser", () => {
  it("should parse single line function", () => {
    const doc = `
      f(x) = x * 2
      y = f(10)
    `;
    const { variables, functions } = parseDocument(doc);
    expect(functions["f"].body).toBe("x * 2");
    expect(variables["y"]).toBe(20);
  });

  it("should parse multiline function", () => {
    const doc = `
      g(x) =
        x + 10
      end
      res = g(5)
    `;
    const { variables, functions } = parseDocument(doc);
    expect(functions["g"].body).toBe("x + 10");
    expect(variables["res"]).toBe(15);
  });

  it("should parse multiline function with blanks and comments", () => {
    const doc = `
      h(a, b) =
        // calculate sum
        
        a + b
        
      end
      
      val = h(10, 20)
    `;
    const { variables, functions } = parseDocument(doc);
    expect(functions["h"].body).toBe("a + b");
    expect(variables["val"]).toBe(30);
  });

  it("should handle recursion (factorial)", () => {
    const doc = `
      fact(n) = if(n <= 1, 1, n * fact(n - 1))
      res = fact(5)
    `;
    const { variables } = parseDocument(doc);
    expect(variables["res"]).toBe(120);
  });

  it("should handle arrays and statistics", () => {
    const doc = `
      data = [1, 2, 3, 4, 5]
      meanVal = avg(data)
    `;
    const { variables } = parseDocument(doc);
    expect(variables["meanVal"]).toBe(3);
  });

  it("should handle percent extraction", () => {
    const res1 = evaluateExpression("10% of 50");
    expect(res1.value).toBe(5);

    // Soulver semantics: "50 + 10%" means 50 plus 10% of 50
    const res2 = evaluateExpression("50 + 10%");
    expect(res2.value).toBe(55);
  });
});
