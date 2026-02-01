import 'package:flutter_test/flutter_test.dart';
import 'package:mathpad_mobile/math/algebra.dart';

void main() {
  group('Algebra', () {
    test('simplify basic addition', () {
      expect(Algebra.simplify('2x + 3x'), '5.0x');
      expect(Algebra.simplify('x + x'), '2.0x');
      expect(Algebra.simplify('5x - 2x'), '3.0x');
    });

    test('simplify mixed terms', () {
      expect(Algebra.simplify('2x + 5 + 3x'), '5.0x + 5.0');
      expect(Algebra.simplify('10 + x - 5'), '1.0x + 5.0');
    });

    test('simplify with no variables', () {
      expect(Algebra.simplify('10 + 20'), '30.0');
    });

    test('integration with engine', () {
      // Integration tests would go here if we had the engine imported
    });
  });
}
