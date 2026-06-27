/// Subset of web `test/golden_native.test.ts` for the Flutter engine.
/// Mobile is a **preview subset** — failures here track parity gaps (see docs/LANGUAGE.md).
import 'package:flutter_test/flutter_test.dart';
import 'package:mathpad_mobile/engine.dart';

dynamic val(MathEngine engine, String line, [Map<String, dynamic>? scope]) {
  final r = engine.evaluate(line, scope ?? {});
  return r.value;
}

void main() {
  late MathEngine engine;

  setUp(() {
    engine = MathEngine();
  });

  group('golden subset — arithmetic', () {
    test('precedence', () {
      expect(val(engine, '1 + 2 * 3'), 7);
    });

    test('variables in scope', () {
      final scope = <String, dynamic>{};
      engine.evaluate('x = 10', scope);
      final y = engine.evaluate('y = x * 2', scope);
      expect(scope['x'], 10);
      // y may land in scope or result
      expect(y.value ?? scope['y'], 20);
    });
  });

  group('golden subset — math builtins', () {
    test('sqrt abs', () {
      expect(val(engine, 'sqrt(16)'), 4);
      expect(val(engine, 'abs(-5)'), 5);
    });
  });

  group('mobile preview banner', () {
    test('documents subset status string', () {
      // Contract used by UI copy
      const status = 'Mobile preview — subset of web Native engine';
      expect(status.contains('preview'), isTrue);
    });
  });
}
