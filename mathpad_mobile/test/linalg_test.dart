import 'package:flutter_test/flutter_test.dart';
import '../lib/engine.dart';

void main() {
  final engine = MathEngine();

  group('Linear Algebra Suite', () {
    test('Identity Matrix', () {
      final res = engine.evaluate('eye(2)', {});
      expect(res.value, [[1.0, 0.0], [0.0, 1.0]]);
    });

    test('Determinant 2x2', () {
      final res = engine.evaluate('det([[1, 2], [3, 4]])', {});
      expect(res.value, -2.0);
    });

    test('Matrix Multiplication', () {
      final res = engine.evaluate('matmul([[1, 2]], [[3], [4]])', {});
      expect(res.value, [[11.0]]);
    });

    test('Transpose', () {
      final res = engine.evaluate('transpose([[1, 2], [3, 4]])', {});
      expect(res.value, [[1.0, 3.0], [2.0, 4.0]]);
    });
  });
}
