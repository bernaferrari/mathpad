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
      const rowsA = a.length,
        colsA = a[0].length;
      if (colsA !== b.length) throw new Error("Dimension mismatch");
      return a.map((row) => this.dot(row, b));
    }

    throw new Error("Invalid types for multiplication");
  }

  static det(m: Matrix): number {
    if (m.length !== m[0].length)
      throw new Error("Determinant requires square matrix");
    const n = m.length;
    if (n === 1) return m[0][0];
    if (n === 2) return m[0][0] * m[1][1] - m[0][1] * m[1][0];
    if (n === 3) {
      return (
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) -
        m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) +
        m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
      );
    }
    // Simple recursive expansion for generic n (slow but fine for < 10x10)
    let d = 0;
    for (let c = 0; c < n; c++) {
      d += (c % 2 === 0 ? 1 : -1) * m[0][c] * this.det(this.minor(m, 0, c));
    }
    return d;
  }

  static minor(m: Matrix, row: number, col: number): Matrix {
    return m
      .filter((_, i) => i !== row)
      .map((r) => r.filter((_, j) => j !== col));
  }

  static inv(m: Matrix): Matrix {
    const d = this.det(m);
    if (Math.abs(d) < 1e-9)
      throw new Error("Matrix is singular (not invertible)");

    const n = m.length;
    if (n === 1) return [[1 / m[0][0]]];
    if (n === 2) {
      return [
        [m[1][1] / d, -m[0][1] / d],
        [-m[1][0] / d, m[0][0] / d],
      ];
    }

    // Adjugate matrix / determinant
    const cofactor = Array(n)
      .fill(0)
      .map(() => Array(n).fill(0));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        cofactor[i][j] =
          ((i + j) % 2 === 0 ? 1 : -1) * this.det(this.minor(m, i, j));
      }
    }

    // Transpose cofactor to get adjugate
    const adj = cofactor[0].map((_, c) => cofactor.map((r) => r[c]));

    // Multiply by 1/d
    return this.multiply(adj, 1 / d);
  }
}
