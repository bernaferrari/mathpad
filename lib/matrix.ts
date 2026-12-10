import { matrixDimensions, ExecutionLimitError } from "./math/limits"
import { compensatedSum } from "./math/statistics"

export type Vector = number[]
export type Matrix = number[][]

export class LinearAlgebra {
  static isVector(v: unknown): v is Vector {
    return Array.isArray(v) && v.every((n) => typeof n === "number")
  }

  static isMatrix(m: unknown): m is Matrix {
    return (
      Array.isArray(m) &&
      Array.isArray(m[0]) &&
      m.every((row) => Array.isArray(row) && row.every((n) => typeof n === "number"))
    )
  }

  static add(a: unknown, b: unknown): unknown {
    if (this.isVector(a) && this.isVector(b)) {
      if (a.length !== b.length) throw new Error("Vector length mismatch")
      return a.map((val, i) => val + b[i])
    }
    if (this.isMatrix(a) && this.isMatrix(b)) {
      if (a.length !== b.length || a[0].length !== b[0].length) throw new Error("Matrix dimension mismatch")
      return a.map((row, i) => row.map((val, j) => val + b[i][j]))
    }
    throw new Error("Invalid types for addition")
  }

  static sub(a: unknown, b: unknown): unknown {
    if (this.isVector(a) && this.isVector(b)) {
      if (a.length !== b.length) throw new Error("Vector length mismatch")
      return a.map((val, i) => val - b[i])
    }
    if (this.isMatrix(a) && this.isMatrix(b)) {
      if (a.length !== b.length || a[0].length !== b[0].length) throw new Error("Matrix dimension mismatch")
      return a.map((row, i) => row.map((val, j) => val - b[i][j]))
    }
    throw new Error("Invalid types for subtraction")
  }

  static dot(a: Vector, b: Vector): number {
    if (a.length !== b.length) throw new Error("Vector length mismatch")
    let sum = 0,
      correction = 0
    for (let i = 0; i < a.length; i++) {
      const term = a[i] * b[i],
        next = sum + term
      if (Number.isFinite(next) && Number.isFinite(sum) && Number.isFinite(term)) {
        // Neumaier summation retains small terms even when the next term is
        // larger than the running sum (unlike basic Kahan summation).
        correction += Math.abs(sum) >= Math.abs(term) ? sum - next + term : term - next + sum
      } else correction = 0
      sum = next
    }
    return sum + correction
  }

  static cross(a: Vector, b: Vector): Vector {
    if (a.length !== 3 || b.length !== 3) throw new Error("Cross product requires 3D vectors")
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  }

  static multiply(a: Matrix, b: Matrix): Matrix
  static multiply(a: Matrix, b: Vector): Vector
  static multiply(a: Matrix, b: Matrix | Vector): Matrix | Vector
  static multiply(a: unknown, b: unknown): Matrix | Vector
  static multiply(a: unknown, b: unknown): Matrix | Vector {
    for (const matrix of [a, b]) {
      if (this.isMatrix(matrix)) this.validateMatrix(matrix)
    }
    if (this.isMatrix(a) && this.isMatrix(b) && a.length * b[0].length * b.length > 8_000_000)
      throw new ExecutionLimitError("Matrix product too large")
    // Scalar mult
    if (typeof a === "number" && this.isVector(b)) return b.map((n) => a * n)
    if (this.isVector(a) && typeof b === "number") return a.map((n) => n * b)
    if (typeof a === "number" && this.isMatrix(b)) return b.map((row) => row.map((n) => a * n))
    if (this.isMatrix(a) && typeof b === "number") return a.map((row) => row.map((n) => n * b))

    // Matrix mult
    if (this.isMatrix(a) && this.isMatrix(b)) {
      const rowsA = a.length,
        colsA = a[0].length,
        rowsB = b.length,
        colsB = b[0].length
      if (colsA !== rowsB) throw new Error(`Incompatible dimensions: ${rowsA}x${colsA} * ${rowsB}x${colsB}`)

      matrixDimensions(rowsA, colsB)

      const columns = Array.from({ length: colsB }, (_, j) => b.map((row) => row[j]))
      return a.map((row) => columns.map((column) => this.dot(row, column)))
    }

    // Matrix * Vector
    if (this.isMatrix(a) && this.isVector(b)) {
      // Treat vector as column vector
      const colsA = a[0].length
      if (colsA !== b.length) throw new Error("Dimension mismatch")
      return a.map((row) => this.dot(row, b))
    }

    throw new Error("Invalid types for multiplication")
  }

  private static validateMatrix(m: Matrix, square = false) {
    if (
      !this.isMatrix(m) ||
      !m[0].length ||
      !m.every((row) => row.length === m[0].length && row.every(Number.isFinite))
    )
      throw new Error("Matrix rows must have the same nonzero length and finite values")
    matrixDimensions(m.length, m[0].length)
    if (square && m.length !== m[0].length) throw new Error("Operation requires a square matrix")
  }

  private static pivotRow(m: Matrix, column: number): number {
    let pivot = column
    for (let row = column + 1; row < m.length; row++) {
      if (Math.abs(m[row][column]) > Math.abs(m[pivot][column])) pivot = row
    }
    return pivot
  }

  private static determinantFactors(m: Matrix): number[] | null {
    const scale = m.map((row) => Math.max(...row.map(Math.abs)))
    const a = m.map((row) => [...row])
    const factors: number[] = []
    // Elimination with partial pivoting takes O(n³), unlike cofactor expansion.
    for (let col = 0; col < a.length; col++) {
      const pivot = this.pivotRow(a, col)
      if (Math.abs(a[pivot][col]) <= Number.EPSILON * m.length * scale[pivot]) return null
      if (pivot !== col) {
        ;[a[pivot], a[col]] = [a[col], a[pivot]]
        ;[scale[pivot], scale[col]] = [scale[col], scale[pivot]]
        factors.push(-1)
      }
      const diagonal = a[col][col]
      factors.push(diagonal)
      for (let row = col + 1; row < a.length; row++) {
        const factor = a[row][col] / diagonal
        a[row][col] = 0
        for (let k = col + 1; k < a.length; k++) a[row][k] -= factor * a[col][k]
      }
    }
    return factors
  }

  /** Equilibrate rows and columns so differently sized units do not look singular. */
  private static equilibrate(m: Matrix): { matrix: Matrix; rows: number[]; columns: number[] } | null {
    const rows = m.map((row) => Math.max(...row.map(Math.abs)))
    if (rows.some((scale) => scale === 0)) return null
    const scaled = m.map((row, i) => row.map((value) => value / rows[i]))
    const columns = scaled[0].map((_, j) => Math.max(...scaled.map((row) => Math.abs(row[j]))))
    if (columns.some((scale) => scale === 0)) return null
    return { matrix: scaled.map((row) => row.map((value, j) => value / columns[j])), rows, columns }
  }

  private static product(factors: number[]): number {
    let direct = 1
    for (const factor of factors) {
      direct *= factor
      if (!Number.isFinite(direct) || direct === 0) {
        // Accumulate binary exponents separately when an intermediate product
        // overflows or underflows but the final determinant may be finite.
        let sign = 1,
          mantissa = 1,
          exponent = 0
        for (const value of factors) {
          if (value === 0) return 0
          if (value < 0) sign = -sign
          const power = Math.min(1023, Math.floor(Math.log2(Math.abs(value))))
          mantissa *= Math.abs(value) / 2 ** power
          exponent += power
          if (mantissa >= 2) {
            mantissa /= 2
            exponent++
          }
        }
        if (exponent > 1023) return sign * Infinity
        if (exponent < -1074) return 0
        return sign * mantissa * 2 ** exponent
      }
    }
    return direct
  }

  static det(m: Matrix): number {
    this.validateMatrix(m, true)
    if (m.length > 128) throw new ExecutionLimitError("Matrix is too large for det (max 128×128)")
    const direct = this.determinantFactors(m)
    if (direct) return this.product(direct)
    const balanced = this.equilibrate(m)
    if (!balanced) return 0
    const factors = this.determinantFactors(balanced.matrix)
    return factors ? this.product([...factors, ...balanced.rows, ...balanced.columns]) : 0
  }

  static minor(m: Matrix, row: number, col: number): Matrix {
    return m.filter((_, i) => i !== row).map((r) => r.filter((_, j) => j !== col))
  }

  private static inverseElimination(m: Matrix): Matrix | null {
    const n = m.length
    const scale = m.map((row) => Math.max(...row.map(Math.abs)))
    const a = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))])
    for (let col = 0; col < n; col++) {
      const pivot = this.pivotRow(a, col)
      const diagonal = a[pivot][col]
      // An absolute determinant threshold incorrectly rejects scaled identities.
      if (Math.abs(diagonal) <= Number.EPSILON * n * scale[pivot]) return null
      ;[a[pivot], a[col]] = [a[col], a[pivot]]
      ;[scale[pivot], scale[col]] = [scale[col], scale[pivot]]
      for (let k = 0; k < 2 * n; k++) a[col][k] /= diagonal
      for (let row = 0; row < n; row++) {
        if (row === col) continue
        const factor = a[row][col]
        for (let k = 0; k < 2 * n; k++) a[row][k] -= factor * a[col][k]
      }
    }
    return a.map((row) => row.slice(n).map((v) => (v === 0 ? 0 : v)))
  }

  private static solveElimination(A: Matrix, b: Vector): Vector | null {
    const n = A.length
    const scale = A.map((row) => Math.max(...row.map(Math.abs)))
    const a = A.map((row, i) => [...row, b[i]])
    for (let col = 0; col < n; col++) {
      const pivot = this.pivotRow(a, col)
      const diagonal = a[pivot][col]
      if (Math.abs(diagonal) <= Number.EPSILON * n * (scale[pivot] || 1)) return null
      ;[a[pivot], a[col]] = [a[col], a[pivot]]
      ;[scale[pivot], scale[col]] = [scale[col], scale[pivot]]
      for (let k = col; k <= n; k++) a[col][k] /= diagonal
      for (let row = 0; row < n; row++) {
        if (row === col) continue
        const factor = a[row][col]
        for (let k = col; k <= n; k++) a[row][k] -= factor * a[col][k]
      }
    }
    return a.map((row) => (row[n] === 0 ? 0 : row[n]))
  }

  /** Solves the square system A·x = b with partial pivoting and equilibration. */
  static solve(A: Matrix, b: Vector): Vector {
    this.validateMatrix(A, true)
    if (A.length > 128) throw new ExecutionLimitError("Matrix is too large for solve (max 128×128)")
    if (!this.isVector(b) || b.length !== A.length)
      throw new Error("The right-hand side must be a vector matching the matrix size")
    if (!b.every(Number.isFinite)) throw new Error("The right-hand side must have finite values")
    const direct = this.solveElimination(A, b)
    if (direct && direct.every(Number.isFinite)) return direct
    const balanced = this.equilibrate(A)
    if (!balanced) throw new Error("The system has no unique solution")
    const scaledB = b.map((value, i) => value / balanced.rows[i])
    const x = this.solveElimination(balanced.matrix, scaledB)
    if (!x || !x.every(Number.isFinite)) throw new Error("The system has no unique solution")
    return x.map((value, j) => {
      const divisor = balanced.columns[j]
      return divisor !== 0 ? value / divisor : value
    })
  }

  static trace(m: Matrix): number {
    this.validateMatrix(m, true)
    return compensatedSum(m.map((row, i) => row[i]))
  }

  static rref(m: Matrix): Matrix {
    this.validateMatrix(m, false)
    const rows = m.length,
      cols = m[0].length
    if (rows > 128 || cols > 128) throw new ExecutionLimitError("Matrix is too large for rref (max 128×128)")
    // Scaling an individual row preserves its span. A small independent row
    // should get the same pivot tolerance as a large one.
    const a = m.map((row) => {
      const scale = row.reduce((max, value) => Math.max(max, Math.abs(value)), 0)
      return scale === 0 ? row.slice() : row.map((value) => value / scale)
    })
    const eps = 64 * Number.EPSILON * Math.max(rows, cols)
    let lead = 0
    for (let r = 0; r < rows && lead < cols; r++) {
      let col = lead
      // find the first column with a nonzero pivot at or below row r
      let pivotRow = -1
      while (col < cols) {
        pivotRow = -1
        let best = eps
        for (let i = r; i < rows; i++) {
          if (Math.abs(a[i][col]) > best) {
            best = Math.abs(a[i][col])
            pivotRow = i
          }
        }
        if (pivotRow >= 0) break
        col++
      }
      if (col >= cols || pivotRow < 0) break
      ;[a[r], a[pivotRow]] = [a[pivotRow], a[r]]
      const pivot = a[r][col]
      for (let j = 0; j < cols; j++) a[r][j] /= pivot
      for (let i = 0; i < rows; i++) {
        if (i === r) continue
        const factor = a[i][col]
        if (factor === 0) continue
        for (let j = 0; j < cols; j++) a[i][j] -= factor * a[r][j]
      }
      lead = col + 1
    }
    return a.map((row) =>
      row.map((v) => {
        if (v === 0 || Math.abs(v) <= eps) return 0
        return v
      }),
    )
  }

  static rank(m: Matrix): number {
    const reduced = this.rref(m)
    let rank = 0
    for (const row of reduced) {
      if (row.some((v) => v !== 0)) rank++
    }
    return rank
  }

  static norm(v: Vector | Matrix, p?: number | "inf" | "fro"): number {
    if (this.isVector(v) && v.every(Number.isFinite)) {
      const vp = p ?? 2
      if (vp === Infinity || vp === "inf") return v.reduce((best, x) => Math.max(best, Math.abs(x)), 0)
      if (vp === 1) return v.reduce((acc, x) => acc + Math.abs(x), 0)
      if (typeof vp === "number" && Number.isFinite(vp) && vp > 0) {
        // Scale before powering: naive powers overflow/underflow the
        // intermediate terms long before the norm itself leaves range.
        const scale = v.reduce((best, x) => Math.max(best, Math.abs(x)), 0)
        if (scale === 0) return 0
        const sum = v.reduce((acc, x) => acc + (Math.abs(x) / scale) ** vp, 0)
        const multiplier = sum ** (1 / vp)
        return Number.isFinite(multiplier) ? scale * multiplier : Math.exp(Math.log(scale) + Math.log(sum) / vp)
      }
      throw new Error("Vector norm needs p = 1, 2, inf, or a positive number")
    }
    if (this.isMatrix(v)) {
      this.validateMatrix(v, false)
      if (p === 1) {
        // max column absolute sum
        let best = 0
        for (let j = 0; j < v[0].length; j++) {
          let colSum = 0
          for (let i = 0; i < v.length; i++) colSum += Math.abs(v[i][j])
          best = Math.max(best, colSum)
        }
        return best
      }
      if (p === Infinity || p === "inf") {
        // max row absolute sum
        let best = 0
        for (const row of v)
          best = Math.max(
            best,
            row.reduce((acc, x) => acc + Math.abs(x), 0),
          )
        return best
      }
      if (p === undefined || p === "fro") return this.norm(v.flat(), 2)
      if (p === 2) return this.spectralNorm(v)
      throw new Error('Matrix norm needs p = 1, 2, "fro", or inf')
    }
    throw new Error("norm needs a vector or matrix")
  }

  /** Spectral 2-norm = largest singular value = sqrt(max eigenvalue of A^T A). */
  private static spectralNorm(m: Matrix): number {
    const rows = m.length,
      cols = m[0].length
    if (rows > 128 || cols > 128) throw new ExecutionLimitError("Matrix is too large for spectral norm (max 128×128)")
    const fro = this.norm(m.flat(), 2)
    if (fro === 0) return 0
    // Scale by Frobenius norm to avoid overflow/underflow in A^T A.
    const scaled = m.map((r) => r.map((x) => x / fro))
    // Form the smaller Gram matrix (A^T A or A A^T) and compute its largest eigenvalue via cyclic Jacobi sweeps.
    const gram: Matrix =
      rows >= cols
        ? Array.from({ length: cols }, (_, i) =>
            Array.from({ length: cols }, (_, j) => {
              let s = 0
              for (let k = 0; k < rows; k++) s += scaled[k][i] * scaled[k][j]
              return s
            }),
          )
        : Array.from({ length: rows }, (_, i) =>
            Array.from({ length: rows }, (_, j) => {
              let s = 0
              for (let k = 0; k < cols; k++) s += scaled[i][k] * scaled[j][k]
              return s
            }),
          )
    const n = gram.length
    if (n === 1) return fro * Math.sqrt(Math.max(0, gram[0][0]))
    // Cyclic Jacobi sweeps on the PSD Gram matrix: each sweep visits every
    // off-diagonal pair (p, q) so convergence is quadratic for any n <= 128.
    const a = gram.map((r) => r.slice())
    for (let sweep = 0; sweep < 50; sweep++) {
      let maxOff = 0
      for (let p = 0; p < n; p++) {
        for (let q = p + 1; q < n; q++) {
          const apq = a[p][q]
          const absApq = Math.abs(apq)
          if (absApq > maxOff) maxOff = absApq
          if (absApq <= 1e-15) continue
          const app = a[p][p],
            aqq = a[q][q]
          const tau = (aqq - app) / (2 * apq)
          const t = tau >= 0 ? 1 / (tau + Math.sqrt(1 + tau * tau)) : -1 / (-tau + Math.sqrt(1 + tau * tau))
          const c = 1 / Math.sqrt(1 + t * t),
            s = t * c
          for (let i = 0; i < n; i++) {
            if (i === p || i === q) continue
            const aip = a[i][p],
              aiq = a[i][q]
            a[i][p] = a[p][i] = c * aip - s * aiq
            a[i][q] = a[q][i] = s * aip + c * aiq
          }
          a[p][p] = app - t * apq
          a[q][q] = aqq + t * apq
          a[p][q] = a[q][p] = 0
        }
      }
      if (maxOff <= 1e-15) break
    }
    let maxEig = 0
    for (let i = 0; i < n; i++) if (a[i][i] > maxEig) maxEig = a[i][i]
    return fro * Math.sqrt(maxEig)
  }

  /** Characteristic-polynomial solve for a 2x2 block; returns real or complex eigenvalues.
   *  Every quantity is scaled by a common magnitude, so no discriminant tolerance
   *  mixes dimensions and no nearly equal roots are subtracted. */
  private static eigen2(
    a: number,
    b: number,
    c: number,
    d: number,
  ): (number | { re: number; im: number; __custom_type: "complex" })[] {
    if (b === 0 || c === 0) return [a, d].sort((x, y) => y - x)
    const half = (x: number, y: number) => (Number.isFinite(x + y) ? (x + y) / 2 : x / 2 + y / 2)
    const mid = half(a, d),
      delta = Math.abs(half(a, -d))
    const cross = Math.abs(b) === Math.abs(c) ? Math.abs(b) : Math.sqrt(Math.abs(b)) * Math.sqrt(Math.abs(c))
    const s = Math.max(delta, cross)
    const u = delta / s,
      v = cross / s
    const opposite = b < 0 !== c < 0
    const discr = opposite ? ((delta - cross) / s) * (u + v) : u * u + v * v
    if (discr < 0) {
      const im = s * Math.sqrt(-discr)
      return [
        { re: mid, im, __custom_type: "complex" as const },
        { re: mid, im: -im, __custom_type: "complex" as const },
      ]
    }
    const shift = (opposite ? -1 : 1) * (v / (u + Math.sqrt(discr))) * cross
    const roots = [Math.max(a, d) + shift, Math.min(a, d) - shift]
    if (!roots.every(Number.isFinite)) throw new Error("eigenvalues overflow the representable range for this matrix")
    return roots
  }

  static eigenvalues(m: Matrix): (number | { re: number; im: number; __custom_type: "complex" })[] {
    this.validateMatrix(m, true)
    const n = m.length
    if (n > 32) throw new Error("eigenvalues support matrices up to 32 x 32")
    if (n === 1) return [m[0][0]]
    if (n === 2) return this.eigen2(m[0][0], m[0][1], m[1][0], m[1][1])

    // Triangular matrices carry their eigenvalues exactly on the diagonal.
    const upper = m.every((row, i) => row.every((value, j) => j >= i || value === 0))
    const lower = m.every((row, i) => row.every((value, j) => j <= i || value === 0))
    if (upper || lower) return m.map((row, i) => row[i]).sort((x, y) => y - x)

    // Normalize by a power of two — exact in binary floating point — so the
    // iteration thresholds are independent of the matrix's magnitude.
    const magnitude = Math.max(...m.flat().map(Math.abs))
    const scale = 2 ** Math.min(1023, Math.floor(Math.log2(magnitude)))
    const H = m.map((row) =>
      row.map((value) => {
        const scaled = value / scale
        if (value !== 0 && scaled === 0)
          throw new Error("eigenvalues span too much numeric precision to resolve safely")
        return scaled
      }),
    )
    for (let k = 0; k < n - 2; k++) {
      let normx = 0
      for (let i = k + 1; i < n; i++) normx = Math.max(normx, Math.abs(H[i][k]))
      if (normx === 0) continue
      const x = H.slice(k + 1).map((row) => row[k] / normx)
      const sigma = x.reduce((acc, v) => acc + v * v, 0)
      if (sigma === 0) continue
      const sign = x[0] >= 0 ? 1 : -1
      x[0] += sign * Math.sqrt(sigma)
      const normV = Math.sqrt(x.reduce((acc, v) => acc + v * v, 0))
      const v = x.map((val) => val / normV)
      // H = (I - 2vv^T) H (I - 2vv^T)
      for (let j = 0; j < n; j++) {
        let dot = 0
        for (let i = 0; i < v.length; i++) dot += v[i] * H[k + 1 + i][j]
        for (let i = 0; i < v.length; i++) H[k + 1 + i][j] -= 2 * v[i] * dot
      }
      for (let i = 0; i < n; i++) {
        let dot = 0
        for (let j = 0; j < v.length; j++) dot += H[i][k + 1 + j] * v[j]
        for (let j = 0; j < v.length; j++) H[i][k + 1 + j] -= 2 * dot * v[j]
      }
    }

    // Shifted QR iteration with deflation on the Hessenberg matrix
    const out: (number | { re: number; im: number; __custom_type: "complex" })[] = []
    let size = n
    let iterations = 0
    let stagnate = 0
    const maxIterations = 60 * n
    const small = (i: number) =>
      Math.abs(H[i][i - 1]) <= 1e-12 * (Math.abs(H[i - 1][i - 1]) + Math.abs(H[i][i]) + 1e-300)
    while (size > 2 && iterations < maxIterations) {
      // locate the active unreduced block [lo, size)
      let lo = 0
      for (let i = size - 1; i >= 1; i--) {
        if (small(i)) {
          H[i][i - 1] = 0
          lo = i
          break
        }
      }
      if (lo === size - 1) {
        out.push(H[size - 1][size - 1])
        size--
        stagnate = 0
        continue
      }
      if (lo === size - 2) {
        const i = size - 2
        out.push(...this.eigen2(H[i][i], H[i][i + 1], H[i + 1][i], H[i + 1][i + 1]))
        size -= 2
        stagnate = 0
        continue
      }
      iterations++
      stagnate++
      // Francis double shift from the trailing 2x2 block
      const a = H[size - 2][size - 2],
        b = H[size - 2][size - 1]
      const c = H[size - 1][size - 2],
        d = H[size - 1][size - 1]
      let tr = a + d,
        det = a * d - b * c
      if (stagnate >= 10) {
        // exceptional shift: break symmetry on orthogonal/cyclic structures
        const s2 = Math.abs(H[size - 1][size - 2]) + Math.abs(H[size - 2][size - 3 < 0 ? 0 : size - 3]) || 1
        tr = 1.5 * s2
        det = s2 * s2
        stagnate = 0
      }
      // first column of (H - \u03bb1 I)(H - \u03bb2 I) at lo
      let x = H[lo][lo] * H[lo][lo] + H[lo][lo + 1] * H[lo + 1][lo] - tr * H[lo][lo] + det
      let y = H[lo + 1][lo] * (H[lo][lo] + H[lo + 1][lo + 1] - tr)
      let z = H[lo + 1][lo] * H[lo + 2][lo + 1]
      for (let k = lo; k <= size - 2; k++) {
        // Householder reflector for [x, y] or [x, y, z]
        const last = k === size - 2
        const width = last ? 2 : 3
        const xs = last ? [x, y] : [x, y, z]
        const sigma = xs.reduce((acc, v) => acc + v * v, 0)
        if (sigma === 0) {
          if (k < size - 2) {
            x = H[k + 1][k]
            y = H[k + 2][k]
            z = k + 3 <= size - 1 ? H[k + 3][k] : 0
          }
          continue
        }
        const sign = xs[0] >= 0 ? 1 : -1
        const v = xs.slice()
        v[0] += sign * Math.sqrt(sigma)
        const vnorm = Math.sqrt(v.reduce((acc, val) => acc + val * val, 0))
        for (let i = 0; i < width; i++) v[i] /= vnorm
        // apply from the left: rows k..k+width-1, columns max(lo, k-1)..size-1
        const colStart = Math.max(lo, k - 1)
        for (let j = colStart; j < size; j++) {
          let dot = 0
          for (let i = 0; i < width; i++) dot += v[i] * H[k + i][j]
          for (let i = 0; i < width; i++) H[k + i][j] -= 2 * v[i] * dot
        }
        // apply from the right: columns k..k+width-1, rows 0..min(k+width, size-1)
        const rowEnd = Math.min(size - 1, k + width)
        for (let i = 0; i <= rowEnd; i++) {
          let dot = 0
          for (let j = 0; j < width; j++) dot += H[i][k + j] * v[j]
          for (let j = 0; j < width; j++) H[i][k + j] -= 2 * dot * v[j]
        }
        if (k < size - 2) {
          x = H[k + 1][k]
          y = H[k + 2][k]
          z = k + 3 <= size - 1 ? H[k + 3][k] : 0
        }
      }
      // clean drift below the first subdiagonal
      for (let i = 0; i < size; i++) for (let j = 0; j < i - 1; j++) if (Math.abs(H[i][j]) < 1e-14) H[i][j] = 0
    }
    if (size > 2) throw new Error("eigenvalues didn't converge")
    if (size === 1) out.push(H[0][0])
    else if (size === 2) out.push(...this.eigen2(H[0][0], H[0][1], H[1][0], H[1][1]))

    // Restore the original units on every component. A finite eigenvalue of a
    // finite matrix is representable unless the matrix itself was extreme; an
    // unrepresentable component is rejected instead of returned as NaN/Infinity,
    // and a finite imaginary part is never erased by a threshold.
    const restore = (value: number): number => {
      const restored = value * scale
      if (!Number.isFinite(restored))
        throw new Error("eigenvalues overflow the representable range at this matrix's scale")
      return restored === 0 ? 0 : restored
    }
    const cleaned = out.map((v) =>
      typeof v === "number" ? restore(v) : { re: restore(v.re), im: restore(v.im), __custom_type: "complex" as const },
    )
    return cleaned.sort((a2, b2) => {
      const ra = typeof a2 === "number" ? a2 : a2.re
      const rb = typeof b2 === "number" ? b2 : b2.re
      return rb - ra
    })
  }

  static inv(m: Matrix): Matrix {
    this.validateMatrix(m, true)
    if (m.length > 128) throw new ExecutionLimitError("Matrix is too large for inv (max 128×128)")
    const direct = this.inverseElimination(m)
    if (direct && direct.every((row) => row.every(Number.isFinite))) return direct
    const balanced = this.equilibrate(m)
    const inverse = balanced && this.inverseElimination(balanced.matrix)
    if (!balanced || !inverse) throw new Error("Matrix is singular (not invertible)")
    return inverse.map((row, i) =>
      row.map((value, j) => {
        const divisor = balanced.columns[i] * balanced.rows[j]
        return divisor !== 0 ? value / divisor : value / balanced.rows[j] / balanced.columns[i]
      }),
    )
  }
}
