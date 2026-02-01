import { evaluate, getFunctionNames } from "./lib/calculator";

console.log("Verifying Matrix Algebra and Stats Integration...");

const tests = [
  { expr: "dot([1, 2, 3], [4, 5, 6])", expected: 32 },
  { expr: "det([[1, 2], [3, 4]])", expected: -2 },
  { expr: "inv([[4, 7], [2, 6]])", expected: "[[0.6, -0.7], [-0.2, 0.4]]" }, // approx
  { expr: "mean([1, 2, 3, 4, 5])", expected: 3 },
  { expr: "linreg([1, 2, 3], [2, 4, 6]).slope", expected: 2 },
];

tests.forEach((t) => {
  try {
    const res = evaluate(t.expr);
    console.log(`Expr: ${t.expr} => ${JSON.stringify(res)}`);
  } catch (e) {
    console.error(`Error verifying ${t.expr}:`, e);
  }
});

console.log(
  "Functions available:",
  getFunctionNames().filter((f) =>
    ["dot", "det", "inv", "linreg", "dataframe"].includes(f),
  ),
);
