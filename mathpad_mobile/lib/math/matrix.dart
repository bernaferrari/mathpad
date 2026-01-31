class Matrix {
  // Utility class for Matrix operations on List<List<dynamic>>
  // We strictly use List<List<dynamic>> as the data type for interoperability with `expressions` lists.

  static List<List<dynamic>> matmul(List<dynamic> A, List<dynamic> B) {
    // A and B might be 1D (vectors) or 2D (matrices)
    // Normalize to 2D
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

  static double det(List<dynamic> M) {
    var mat = _to2D(M);
    if (mat.length != mat[0].length) return 0;
    var n = mat.length;
    if (n == 2) return (mat[0][0] * mat[1][1]) - (mat[0][1] * mat[1][0]);
    if (n == 3) {
      return mat[0][0] * (mat[1][1] * mat[2][2] - mat[1][2] * mat[2][1]) -
          mat[0][1] * (mat[1][0] * mat[2][2] - mat[1][2] * mat[2][0]) +
          mat[0][2] * (mat[1][0] * mat[2][1] - mat[1][1] * mat[2][0]);
    }
    // TODO: LU decomp for N>3
    return 0;
  }

  static List<List<dynamic>> inv(List<dynamic> M) {
    var mat = _to2D(M);
    if (mat.length != mat[0].length) return mat;
    if (mat.length == 2) {
      var d = det(mat);
      if (d == 0) return mat;
      return [
        [mat[1][1] / d, -mat[0][1] / d],
        [-mat[1][0] / d, mat[0][0] / d],
      ];
    }
    return mat;
  }

  static List<List<dynamic>> eye(int n) =>
      List.generate(n, (i) => List.generate(n, (j) => i == j ? 1 : 0));

  static List<List<dynamic>> ones(int r, int c) =>
      List.generate(r, (_) => List.filled(c, 1));

  static List<List<dynamic>> zeros(int r, int c) =>
      List.generate(r, (_) => List.filled(c, 0));

  // Helper: cast dynamic list to strict 2D
  static List<List<dynamic>> _to2D(List<dynamic> list) {
    if (list.isEmpty) return [];
    if (list.first is List) {
      return list.map((e) => (e as List).cast<dynamic>()).toList();
    }
    // 1D Vector -> Row Vector [1, 2, 3] -> [[1, 2, 3]]?
    // Or Column? [[1], [2], [3]]?
    // Standard Math convention vs Programming.
    // Let's assume Row Vector for simplicity of input `[1,2,3]` being a "List".
    return [list];
  }
}
