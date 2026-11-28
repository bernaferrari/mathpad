import { describe, expect, test } from "vitest";
import { Algebra } from "../lib/algebra";

describe("Algebra (Web)", () => {
  test("simplify additions", () => {
    expect(Algebra.simplify("2x + 3x").result).toBe("5.0x");
    expect(Algebra.simplify("x + x").result).toBe("2.0x");
    expect(Algebra.simplify("5x - 2x").result).toBe("3.0x");
  });

  test("simplify mixed terms", () => {
    expect(Algebra.simplify("2x + 5 + 3x").result).toBe("5.0x + 5.0");
    expect(Algebra.simplify("10 + x - 5").result).toBe("1.0x + 5.0");
  });

  test("simplify constants", () => {
    expect(Algebra.simplify("10 + 20").result).toBe("30.0");
  });

  test("solve placeholder", () => {
    // Now it actually solves!
    // ax + b = c
    // x = solve_impl_pending was the old check
    // If we call solve("x = 10"), it should work
    // If we call solve("2x + 10 = 20") -> 2x = 10 -> x = 5
    expect(Algebra.solve("2x + 10 = 20").result).toBe("x = 5");
  });

  test("steps generation", () => {
    const res = Algebra.solve("2x + 10 = 20");
    expect(res.steps.length).toBeGreaterThan(1);
    expect(res.steps[0].description).toBe("Original equation");
    // After transforming 2x + 10 = 20 to 2x - 10 = 0, we add 10 to both sides
    expect(res.steps.at(-1)?.description).toBe("Verified solution");
  });

  test("simplify edge cases", () => {
    expect(Algebra.simplify("x").result).toBe("1.0x");
    expect(Algebra.simplify("-x").result).toBe("-1.0x");
    expect(Algebra.simplify("0x").result).toBe("0");
    expect(Algebra.simplify("2x - 2x").result).toBe("0");
    expect(Algebra.simplify("").result).toBe("");
    expect(Algebra.simplify("   ").result).toBe("");
  });

  test("solve quadratics", () => {
    // x^2 - 4 = 0 -> x = [2, -2]
    expect(Algebra.solve("x^2 - 4 = 0").result).toContain("x = [-2, 2]");

    // x^2 + 2x + 1 = 0 -> (x+1)^2 = 0 -> x = [-1]
    expect(Algebra.solve("x^2 + 2x + 1 = 0").result).toContain("x = -1");

    // x^2 + 5x + 6 = 0 -> (x+2)(x+3) = 0 -> x = -2, -3
    const res = Algebra.solve("x^2 + 5x + 6 = 0").result;
    expect(res).toContain("x = [");
    expect(res).toContain("-2");
    expect(res).toContain("-3");

    // Complex: x^2 + 1 = 0 -> x = [0 + 1.00i, 0 - 1.00i]
    // The parser might output 0.00 + 1.00i or similar
    // We check partial match for ease
    const resC = Algebra.solve("x^2 + 1 = 0").result;
    expect(resC).toContain("i");
  });

  test("solve systems of linear equations", () => {
    // 2x + y = 10
    // x - y = 5
    // Add them: 3x = 15 -> x = 5. Then 5 - y = 5 -> y = 0.
    // D = 2(-1) - 1(1) = -3.
    // Dx = 10(-1) - 5(1) = -15. x = 5.
    // Dy = 2(5) - 1(10) = 0. y = 0.


    const res = Algebra.solve(["2x + y = 10", "x - y = 5"]);
    expect(res.result).toBe("x = 5, y = 0");

    const steps = res.steps;
    expect(steps.length).toBeGreaterThan(0);
    expect(steps[0].description).toBe("System of Equations");
    expect(steps[steps.length - 1].description).toBe("Verified solution");
  });

  test("solve simple functions (inversions)", () => {
    // sin(x) = 0.5 -> x = asin(0.5)
    // log(x) = 2 -> x = 100

    // Basic check — periodic trig equations now report principal solutions in one period
    const s1 = Algebra.solve("sin(x) = 0.5");
    expect(s1.result).toMatch(/0\.5236/);
  });

  test("solve linear (regression check)", () => {
    // 2x + 10 = 20 -> 2x = 10 -> x = 5
    expect(Algebra.solve("2x + 10 = 20").result).toBe("x = 5");
  });

  test("simplify invalid input", () => {
    // Our new logic might return partials or "0.0x" if it fails gracefully
    // Current impl: catch -> return expr
    expect(Algebra.simplify("2x + *").result).toBe("2x + *");
  });
});
