import { matrixDimensions, ExecutionLimitError } from "./math/limits";

export type Vector = number[];
export type Matrix = number[][];

export class LinearAlgebra {
  static isVector(v: any): v is Vector {
    return Array.isArray(v) && v.every((n) => typeof n === "number");
  }

  static isMatrix(m: any): m is Matrix {
    return (
      Array.isArray(m) &&
      Array.isArray(m[0]) &&
      m.every(
        (row) => Array.isArray(row) && row.every((n) => typeof n === "number"),
      )
    );
  }

  static add(a: any, b: any): any {
    if (this.isVector(a) && this.isVector(b)) {
      if (a.length !== b.length) throw new Error("Vector length mismatch");
      return a.map((val, i) => val + b[i]);
    }
    if (this.isMatrix(a) && this.isMatrix(b)) {
      if (a.length !== b.length || a[0].length !== b[0].length)
        throw new Error("Matrix dimension mismatch");
      return a.map((row, i) => row.map((val, j) => val + b[i][j]));
    }
    throw new Error("Invalid types for addition");
  }

  static sub(a: any, b: any): any {
    if (this.isVector(a) && this.isVector(b)) {
      if (a.length !== b.length) throw new Error("Vector length mismatch");
      return a.map((val, i) => val - b[i]);
    }
    if (this.isMatrix(a) && this.isMatrix(b)) {
      if (a.length !== b.length || a[0].length !== b[0].length)
        throw new Error("Matrix dimension mismatch");
      return a.map((row, i) => row.map((val, j) => val - b[i][j]));
    }
    throw new Error("Invalid types for subtraction");
  }

  static dot(a: Vector, b: Vector): number {
    if (a.length !== b.length) throw new Error("Vector length mismatch");
    return a.reduce((sum, val, i) => sum + val * b[i], 0);
  }

  static cross(a: Vector, b: Vector): Vector {
    if (a.length !== 3 || b.length !== 3)
      throw new Error("Cross product requires 3D vectors");
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0],
    ];
  }

  static multiply(a: any, b: any): any {
    for (const matrix of [a, b]) {
      if (this.isMatrix(matrix)) this.validateMatrix(matrix);
    }
    if (this.isMatrix(a) && this.isMatrix(b) && a.length * b[0].length * b.length > 8_000_000)
      throw new ExecutionLimitError("Matrix product too large");
    // Scalar mult
    if (typeof a === "number" && this.isVector(b)) return b.map((n) => a * n);
    if (this.isVector(a) && typeof b === "number") return a.map((n) => n * b);
    if (typeof a === "number" && this.isMatrix(b))
      return b.map((row) => row.map((n) => a * n));
    if (this.isMatrix(a) && typeof b === "number")
      return a.map((row) => row.map((n) => n * b));

    // Matrix mult
    if (this.isMatrix(a) && this.isMatrix(b)) {
      const rowsA = a.length,
        colsA = a[0].length,
        rowsB = b.length,
        colsB = b[0].length;
      if (colsA !== rowsB)
        throw new Error(
          `Incompatible dimensions: ${rowsA}x${colsA} * ${rowsB}x${colsB}`,
        );

      const result = Array(rowsA)
        .fill(0)
        .map(() => Array(colsB).fill(0));
      for (let i = 0; i < rowsA; i++) {
        for (let j = 0; j < colsB; j++) {
          for (let k = 0; k < colsA; k++) {
            result[i][j] += a[i][k] * b[k][j];
          }
        }
      }
      return result;
    }

    // Matrix * Vector
    if (this.isMatrix(a) && this.isVector(b)) {
      // Treat vector as column vector
      const colsA = a[0].length;
      if (colsA !== b.length) throw new Error("Dimension mismatch");
      return a.map((row) => this.dot(row, b));
    }

    throw new Error("Invalid types for multiplication");
  }

  private static validateMatrix(m: Matrix, square = false) {
    if (!this.isMatrix(m) || !m[0].length ||
        !m.every((row) => row.length === m[0].length && row.every(Number.isFinite)))
      throw new Error("Matrix rows must have the same nonzero length and finite values");
    matrixDimensions(m.length, m[0].length);
    if (square && m.length !== m[0].length) throw new Error("Operation requires a square matrix");
  }

  private static pivotRow(m: Matrix, column: number): number {
    let pivot = column;
    for (let row = column + 1; row < m.length; row++) {
      if (Math.abs(m[row][column]) > Math.abs(m[pivot][column])) pivot = row;
    }
    return pivot;
  }

  static det(m: Matrix): number {
    this.validateMatrix(m, true);
    const scale = m.map((row) => Math.max(...row.map(Math.abs)));
    const a = m.map((row) => [...row]);
    let determinant = 1;
    // Elimination with partial pivoting takes O(n³), unlike cofactor expansion.
    for (let col = 0; col < a.length; col++) {
      const pivot = this.pivotRow(a, col);
      if (Math.abs(a[pivot][col]) <= Number.EPSILON * m.length * scale[pivot]) return 0;
      if (pivot !== col) {
        [a[pivot], a[col]] = [a[col], a[pivot]];
        [scale[pivot], scale[col]] = [scale[col], scale[pivot]];
        determinant = -determinant;
      }
      const diagonal = a[col][col];
      determinant *= diagonal;
      for (let row = col + 1; row < a.length; row++) {
        const factor = a[row][col] / diagonal;
        a[row][col] = 0;
        for (let k = col + 1; k < a.length; k++) a[row][k] -= factor * a[col][k];
      }
    }
    return determinant;
  }

  static minor(m: Matrix, row: number, col: number): Matrix {
    return m
      .filter((_, i) => i !== row)
      .map((r) => r.filter((_, j) => j !== col));
  }

  static inv(m: Matrix): Matrix {
    this.validateMatrix(m, true);
    const n = m.length;
    const scale = m.map((row) => Math.max(...row.map(Math.abs)));
    const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => i === j ? 1 : 0)]);
    for (let col = 0; col < n; col++) {
      const pivot = this.pivotRow(a, col);
      const diagonal = a[pivot][col];
      // An absolute determinant threshold incorrectly rejects scaled identities.
      if (Math.abs(diagonal) <= Number.EPSILON * n * scale[pivot]) throw new Error("Matrix is singular (not invertible)");
      [a[pivot], a[col]] = [a[col], a[pivot]];
      [scale[pivot], scale[col]] = [scale[col], scale[pivot]];
      for (let k = 0; k < 2 * n; k++) a[col][k] /= diagonal;
      for (let row = 0; row < n; row++) {
        if (row === col) continue;
        const factor = a[row][col];
        for (let k = 0; k < 2 * n; k++) a[row][k] -= factor * a[col][k];
      }
    }
    return a.map((row) => row.slice(n).map((v) => v === 0 ? 0 : v));
  }
}
