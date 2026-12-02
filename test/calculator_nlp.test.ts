import { describe, it, expect, vi } from "vitest";
import { evaluateExpression } from "../lib/calculator";

describe("Calculator NLP", () => {
  it("should handle percentage calculations", () => {
    expect(evaluateExpression("50% of 200").value).toBe(100);
    expect(evaluateExpression("20% tip on 50").value).toBe(10);
    expect(evaluateExpression("what is 5% of 100").value).toBe(5);
  });

  it("should handle area calculations", () => {
    // Area of circle: pi * r^2
    const r = 10;
    const areaCircle = Math.PI * r * r;
    // We round to 6 decimal places in the validater, so we expect close enough
    const resCircle = evaluateExpression("area of circle radius 10")
      .value as number;
    expect(resCircle).toBeCloseTo(areaCircle, 4);

    // Area of square: s^2
    expect(evaluateExpression("area of square side 5").value).toBe(25);

    // Area of rectangle: a * b
    expect(evaluateExpression("area of rectangle 5 by 10").value).toBe(50);
  });

  it("should handle volume calculations", () => {
    // Volume of cube: s^3
    expect(evaluateExpression("volume of cube side 3").value).toBe(27);

    // Volume of cylinder: pi * r^2 * h
    const volCyl = Math.PI * 4 * 10; // r=2, h=10 -> pi * 2^2 * 10
    const resCyl = evaluateExpression("volume cylinder radius 2 height 10")
      .value as number;
    expect(resCyl).toBeCloseTo(volCyl, 4);
  });

  it("should handle unit conversions", () => {
    // Length
    const resKmToM = evaluateExpression("5 km to m");
    expect(resKmToM.value).toBe(5000);
    expect(resKmToM.unit).toBe("m");

    // Weight
    const resKgToG = evaluateExpression("1 kg to g");
    expect(resKgToG.value).toBe(1000);

    // Temperature (C to F) -> (0 * 9/5) + 32 = 32
    expect(evaluateExpression("0 C to F").value).toBe(32);
    // Temperature (F to C) -> (32 - 32) * 5/9 = 0
    expect(evaluateExpression("32 F to C").value).toBe(0);
  });

  it("counts local calendar days late in the evening and over DST", () => {
    vi.useFakeTimers();
    try {
      for (const [zone, instant, tomorrow] of [
        ["America/Sao_Paulo", "2026-12-02T22:00:00-03:00", "2026-12-03"],
        ["America/New_York", "2026-11-01T00:01:00-04:00", "2026-11-02"],
      ]) {
        vi.stubEnv("TZ", zone);
        vi.setSystemTime(new Date(instant));
        expect(evaluateExpression("days until " + tomorrow).value).toBe(1);
      }
      expect(evaluateExpression("days until 2026-02-30").type).toBe("error");
    } finally {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  });

  it("should handle date calculations", () => {
    const today = new Date();
    // Use close check or specific patterns if strict equality fails due to ms differences
    // For "today", "tomorrow", etc., it returns a Date object.
    const resToday = evaluateExpression("today");
    expect(resToday.type).toBe("date");
    expect((resToday.value as Date).getDate()).toBe(today.getDate());

    // "X days from now" matches regex, returns Date
    const resFuture = evaluateExpression("5 days from now");
    expect(resFuture.type).toBe("date");

    // "days until YYYY-MM-DD" returns number
    // Create a date 10 days in future
    const future = new Date();
    future.setDate(future.getDate() + 10);
    const dateStr = `${future.getFullYear()}-${
      future.getMonth() + 1
    }-${future.getDate()}`;
    const resUntil = evaluateExpression(`days until ${dateStr}`);
    expect(resUntil.type).toBe("number");
    expect(resUntil.value).toBeCloseTo(10, 0); // Allow slight diff if run exactly at midnight boundary
  });
});
