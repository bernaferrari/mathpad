class Matrix {
  // Utility class for Matrix operations on List<List<dynamic>>

  static List<List<dynamic>> matmul(List<dynamic> A, List<dynamic> B) {
    var matA = _to2D(A);
    var matB = _to2D(B);

    if (matA.isEmpty || matB.isEmpty) return [];
    var r1 = matA.length;
    var c1 = matA[0].length;
    var r2 = matB.length;
    var c2 = matB[0].length;

    if (c1 != r2)
      throw Exception("Dimension Mismatch: ($r1 x $c1) * ($r2 x $c2)");

    var res = List.generate(r1, (_) => List.filled(c2, 0.0));
    for (var i = 0; i < r1; i++) {
      for (var j = 0; j < c2; j++) {
        for (var k = 0; k < c1; k++) {
          res[i][j] += (matA[i][k] as num) * (matB[k][j] as num);
        }
      }
    }
    return res;
  }

  static double dot(List<dynamic> a, List<dynamic> b) {
    if (a.length != b.length) throw Exception("Vector length mismatch");
    double sum = 0;
    for (int i = 0; i < a.length; i++) sum += (a[i] as num) * (b[i] as num);
    return sum;
  }

  static List<dynamic> cross(List<dynamic> a, List<dynamic> b) {
    if (a.length != 3 || b.length != 3)
      throw Exception("Cross product requires 3D vectors");
    double ax = (a[0] as num).toDouble();
    double ay = (a[1] as num).toDouble();
    double az = (a[2] as num).toDouble();
    double bx = (b[0] as num).toDouble();
    double by = (b[1] as num).toDouble();
    double bz = (b[2] as num).toDouble();

    return [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
  }

  static List<List<dynamic>> transpose(List<dynamic> m) {
    var mat = _to2D(m);
    if (mat.isEmpty) return [];
    int r = mat.length;
    int c = mat[0].length;
    var res = List.generate(c, (_) => List.filled(r, 0.0));
    for (int i = 0; i < r; i++) {
      for (int j = 0; j < c; j++) {
        res[j][i] = mat[i][j];
      }
    }
    return res;
  }

  static double _n(dynamic v) => (v as num).toDouble();

  static double det(List<dynamic> M) {
    var mat = _to2D(M);
    if (mat.isEmpty) return 0;
    if (mat.length != mat[0].length)
      throw Exception("Determinant requires square matrix");
    var n = mat.length;
    if (n == 2) {
      return _n(mat[0][0]) * _n(mat[1][1]) - _n(mat[0][1]) * _n(mat[1][0]);
    }
    if (n == 3) {
      return _n(mat[0][0]) *
              (_n(mat[1][1]) * _n(mat[2][2]) - _n(mat[1][2]) * _n(mat[2][1])) -
          _n(mat[0][1]) *
              (_n(mat[1][0]) * _n(mat[2][2]) - _n(mat[1][2]) * _n(mat[2][0])) +
          _n(mat[0][2]) *
              (_n(mat[1][0]) * _n(mat[2][1]) - _n(mat[1][1]) * _n(mat[2][0]));
    }

    // Recursive expansion
    double d = 0;
    for (int c = 0; c < n; c++) {
      d += ((c % 2 == 0 ? 1.0 : -1.0) * _n(mat[0][c]) * det(minor(mat, 0, c)));
    }
    return d;
  }

  static List<List<dynamic>> minor(List<List<dynamic>> m, int row, int col) {
    return m
        .asMap()
        .entries
        .where((e) => e.key != row)
        .map(
          (e) => e.value
              .asMap()
              .entries
              .where((e2) => e2.key != col)
              .map((e2) => e2.value)
              .toList(),
        )
        .toList();
  }

  static List<List<dynamic>> inv(List<dynamic> M) {
    var mat = _to2D(M);
    if (mat.length != mat[0].length) throw Exception("Square matrix required");
    var n = mat.length;
    double d = det(mat);
    if (d.abs() < 1e-9) throw Exception("Singular matrix");

    if (n == 2) {
      return [
        [mat[1][1] / d, -mat[0][1] / d],
        [-mat[1][0] / d, mat[0][0] / d],
      ];
    }

    // Cofactor matrix
    var cofactor = List.generate(n, (_) => List.filled(n, 0.0));
    for (int i = 0; i < n; i++) {
      for (int j = 0; j < n; j++) {
        cofactor[i][j] = ((i + j) % 2 == 0 ? 1 : -1) * det(minor(mat, i, j));
      }
    }

    // Transpose (Adjugate) and divide by determinant
    var res = List.generate(n, (_) => List.filled(n, 0.0));
    for (int i = 0; i < n; i++) {
      for (int j = 0; j < n; j++) {
        res[j][i] = cofactor[i][j] / d;
      }
    }
    return res;
  }

  static List<List<dynamic>> eye(int n) =>
      List.generate(n, (i) => List.generate(n, (j) => i == j ? 1 : 0));

  static List<List<dynamic>> ones(int r, int c) =>
      List.generate(r, (_) => List.filled(c, 1));

  static List<List<dynamic>> zeros(int r, int c) =>
      List.generate(r, (_) => List.filled(c, 0));

  static List<List<dynamic>> _to2D(List<dynamic> list) {
    if (list.isEmpty) return [];
    if (list.first is List) {
      return list.map((e) => (e as List).cast<dynamic>()).toList();
    }
    return [list]; // Row vector assumption
  }
}
