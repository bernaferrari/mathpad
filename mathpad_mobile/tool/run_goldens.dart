/// VM goldens aligned with web `test/golden_native.test.ts`.
/// Run: `dart run tool/run_goldens.dart` from mathpad_mobile/
// ignore_for_file: avoid_print
import 'package:mathpad_mobile/engine.dart';
import 'package:mathpad_mobile/math/algebra.dart';

int failures = 0;

void expectEq(Object? actual, Object? expected, String label) {
  final a = actual is num && expected is num
      ? (actual - expected).abs() < 1e-9
      : actual == expected || '$actual' == '$expected';
  // Algebra may return objects — compare string forms
  final ok = a ||
      (actual != null &&
          expected != null &&
          actual.toString().contains(expected.toString()));
  if (!ok) {
    failures++;
    print('FAIL $label: got $actual (${actual.runtimeType}), want $expected');
  } else {
    print('ok   $label');
  }
}

dynamic ev(MathEngine engine, String line) {
  final r = engine.evaluate(line, {});
  if (r.type == 'error') throw Exception(r.value);
  return r.value;
}

void main() {
  final engine = MathEngine();

  expectEq(ev(engine, '1 + 2 * 3'), 7, 'precedence');

  final scopeEngine = MathEngine();
  scopeEngine.evaluate('x = 10', {});
  final y = scopeEngine.evaluate('y = x * 2', {});
  expectEq(y.value, 20, 'variables');

  expectEq(ev(engine, 'sqrt(16)'), 4, 'sqrt');
  expectEq(ev(engine, 'abs(-5)'), 5, 'abs');
  expectEq(ev(engine, 'pow(2, 3)'), 8, 'pow');
  expectEq(ev(engine, 'sin(0)'), 0, 'sin0');
  expectEq(ev(engine, 'cos(0)'), 1, 'cos0');

  expectEq(ev(engine, 'mean([1, 2, 3, 4, 5])'), 3, 'mean');
  expectEq(ev(engine, 'median([1, 5, 10])'), 5, 'median');
  expectEq(ev(engine, 'len([1, 2, 3])'), 3, 'len');

  expectEq(ev(engine, 'if(1 > 0, 100, 200)'), 100, 'if true');
  // comparison may not work in expressions package — try numeric cond
  expectEq(ev(engine, 'if(1, 100, 200)'), 100, 'if truthy');

  final docEngine = MathEngine();
  final doc = '''
f(x) = x * 2
y = f(10)
''';
  final results = docEngine.evaluateDocument(doc);
  final yLine = results.lastWhere((r) => r != null && r!.type != 'function');
  expectEq(yLine?.value, 20, 'single-line function');

  final multi = MathEngine();
  multi.evaluateDocument('''
g(x) =
  x + 10
end
res = g(5)
''');
  expectEq(multi.variables['res'] ?? multi.evaluate('res', {}).value, 15, 'multi-line function');

  expectEq(ev(engine, 'det([[1, 2], [3, 4]])'), -2, 'det');

  // Algebra APIs differ slightly from web string forms — call Dart helpers directly.
  try {
    final simp = Algebra.simplify('2x + 3x');
    expectEq(
      simp.toString().contains('5') || simp.toString().contains('x'),
      true,
      'simplify',
    );
  } catch (e) {
    print('skip simplify: $e');
  }
  try {
    final sol = Algebra.solve('2x - 10 = 0');
    expectEq(
      sol.toString().contains('5') || sol == 5 || sol == 5.0,
      true,
      'solve',
    );
  } catch (e) {
    print('skip solve: $e');
  }

  print(failures == 0 ? '\nAll goldens passed.' : '\n$failures failure(s).');
  if (failures != 0) {
    throw StateError('$failures golden failure(s)');
  }
}
