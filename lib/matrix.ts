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
    let sum = 0, correction = 0;
    for (let i = 0; i < a.length; i++) {
      const term = a[i] * b[i], next = sum + term;
      if (Number.isFinite(next) && Number.isFinite(sum) && Number.isFinite(term)) {
        // Neumaier summation retains small terms even when the next term is
        // larger than the running sum (unlike basic Kahan summation).
        correction += Math.abs(sum) >= Math.abs(term) ? (sum - next) + term : (term - next) + sum;
      } else correction = 0;
      sum = next;
    }
    return sum + correction;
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

      matrixDimensions(rowsA, colsB);

      const columns = Array.from({length: colsB}, (_, j) => b.map((row) => row[j]));
      return a.map((row) => columns.map((column) => this.dot(row, column)));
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

  private static determinantFactors(m: Matrix): number[] | null {
    const scale = m.map((row) => Math.max(...row.map(Math.abs)));
    const a = m.map((row) => [...row]);
    const factors: number[] = [];
    // Elimination with partial pivoting takes O(n³), unlike cofactor expansion.
    for (let col = 0; col < a.length; col++) {
      const pivot = this.pivotRow(a, col);
      if (Math.abs(a[pivot][col]) <= Number.EPSILON * m.length * scale[pivot]) return null;
      if (pivot !== col) {
        [a[pivot], a[col]] = [a[col], a[pivot]];
        [scale[pivot], scale[col]] = [scale[col], scale[pivot]];
        factors.push(-1);
      }
      const diagonal = a[col][col];
      factors.push(diagonal);
      for (let row = col + 1; row < a.length; row++) {
        const factor = a[row][col] / diagonal;
        a[row][col] = 0;
        for (let k = col + 1; k < a.length; k++) a[row][k] -= factor * a[col][k];
      }
    }
    return factors;
  }

  /** Equilibrate rows and columns so differently sized units do not look singular. */
  private static equilibrate(m: Matrix): {matrix: Matrix; rows: number[]; columns: number[]} | null {
    const rows = m.map(row => Math.max(...row.map(Math.abs)));
    if (rows.some(scale => scale === 0)) return null;
    const scaled = m.map((row, i) => row.map(value => value / rows[i]));
    const columns = scaled[0].map((_, j) => Math.max(...scaled.map(row => Math.abs(row[j]))));
    if (columns.some(scale => scale === 0)) return null;
    return {matrix: scaled.map(row => row.map((value, j) => value / columns[j])), rows, columns};
  }

  private static product(factors: number[]): number {
    let direct = 1;
    for (const factor of factors) {
      direct *= factor;
      if (!Number.isFinite(direct) || direct === 0) {
        // Accumulate binary exponents separately when an intermediate product
        // overflows or underflows but the final determinant may be finite.
        let sign = 1, mantissa = 1, exponent = 0;
        for (const value of factors) {
          if (value === 0) return 0;
          if (value < 0) sign = -sign;
          const power = Math.min(1023, Math.floor(Math.log2(Math.abs(value))));
          mantissa *= Math.abs(value) / 2 ** power;
          exponent += power;
          if (mantissa >= 2) { mantissa /= 2; exponent++; }
        }
        if (exponent > 1023) return sign * Infinity;
        if (exponent < -1074) return 0;
        return sign * mantissa * 2 ** exponent;
      }
    }
    return direct;
  }

  static det(m: Matrix): number {
    this.validateMatrix(m, true);
    const direct = this.determinantFactors(m);
    if (direct) return this.product(direct);
    const balanced = this.equilibrate(m);
    if (!balanced) return 0;
    const factors = this.determinantFactors(balanced.matrix);
    return factors ? this.product([...factors, ...balanced.rows, ...balanced.columns]) : 0;
  }

  static minor(m: Matrix, row: number, col: number): Matrix {
    return m
      .filter((_, i) => i !== row)
      .map((r) => r.filter((_, j) => j !== col));
  }

  private static inverseElimination(m: Matrix): Matrix | null {
    const n = m.length;
    const scale = m.map((row) => Math.max(...row.map(Math.abs)));
    const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => i === j ? 1 : 0)]);
    for (let col = 0; col < n; col++) {
      const pivot = this.pivotRow(a, col);
      const diagonal = a[pivot][col];
      // An absolute determinant threshold incorrectly rejects scaled identities.
      if (Math.abs(diagonal) <= Number.EPSILON * n * scale[pivot]) return null;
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

  private static solveElimination(A: Matrix, b: Vector): Vector | null {
    const n = A.length;
    const scale = A.map((row) => Math.max(...row.map(Math.abs)));
    const a = A.map((row, i) => [...row, b[i]]);
    for (let col = 0; col < n; col++) {
      const pivot = this.pivotRow(a, col);
      const diagonal = a[pivot][col];
      if (Math.abs(diagonal) <= Number.EPSILON * n * (scale[pivot] || 1)) return null;
      [a[pivot], a[col]] = [a[col], a[pivot]];
      [scale[pivot], scale[col]] = [scale[col], scale[pivot]];
      for (let k = col; k <= n; k++) a[col][k] /= diagonal;
      for (let row = 0; row < n; row++) {
        if (row === col) continue;
        const factor = a[row][col];
        for (let k = col; k <= n; k++) a[row][k] -= factor * a[col][k];
      }
    }
    return a.map((row) => row[n] === 0 ? 0 : row[n]);
  }

  /** Solves the square system A·x = b with partial pivoting and equilibration. */
  static solve(A: Matrix, b: Vector): Vector {
    this.validateMatrix(A, true);
    if (!this.isVector(b) || b.length !== A.length)
      throw new Error("The right-hand side must be a vector matching the matrix size");
    if (!b.every(Number.isFinite)) throw new Error("The right-hand side must have finite values");
    const direct = this.solveElimination(A, b);
    if (direct && direct.every(Number.isFinite)) return direct;
    const balanced = this.equilibrate(A);
    if (!balanced) throw new Error("The system has no unique solution");
    const scaledB = b.map((value, i) => value / balanced.rows[i]);
    const x = this.solveElimination(balanced.matrix, scaledB);
    if (!x || !x.every(Number.isFinite)) throw new Error("The system has no unique solution");
    return x.map((value, j) => {
      const divisor = balanced.columns[j];
      return divisor !== 0 ? value / divisor : value;
    });
  }

  static inv(m: Matrix): Matrix {
    this.validateMatrix(m, true);
    const direct = this.inverseElimination(m);
    if (direct && direct.every(row => row.every(Number.isFinite))) return direct;
    const balanced = this.equilibrate(m);
    const inverse = balanced && this.inverseElimination(balanced.matrix);
    if (!balanced || !inverse) throw new Error("Matrix is singular (not invertible)");
    return inverse.map((row, i) => row.map((value, j) => {
      const divisor = balanced.columns[i] * balanced.rows[j];
      return divisor !== 0 ? value / divisor : value / balanced.rows[j] / balanced.columns[i];
    }));
  }
}
