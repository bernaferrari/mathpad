/// VM goldens aligned with web `test/golden_native*.test.ts`.
/// Run: `dart run tool/run_goldens.dart` from mathpad_mobile/
// ignore_for_file: avoid_print
import 'package:mathpad_mobile/engine.dart';
import 'package:mathpad_mobile/math/algebra.dart';

int failures = 0;

void expectEq(Object? actual, Object? expected, String label) {
  final numericClose = actual is num &&
      expected is num &&
      (actual - expected).abs() < 1e-9;
  final ok =
      numericClose || actual == expected || '$actual' == '$expected';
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
  expectEq(ev(engine, 'floor(5.9)'), 5, 'floor');
  expectEq(ev(engine, 'ceil(5.1)'), 6, 'ceil');

  expectEq(ev(engine, 'mean([1, 2, 3, 4, 5])'), 3, 'mean');
  expectEq(ev(engine, 'median([1, 5, 10])'), 5, 'median');
  expectEq(ev(engine, 'len([1, 2, 3])'), 3, 'len');
  expectEq(ev(engine, 'first([9, 8, 7])'), 9, 'first');
  expectEq(ev(engine, 'last([9, 8, 7])'), 7, 'last');

  expectEq(ev(engine, 'if(1 > 0, 100, 200)'), 100, 'if true');
  expectEq(ev(engine, 'if(1, 100, 200)'), 100, 'if truthy');

  final docEngine = MathEngine();
  final results = docEngine.evaluateDocument('''
f(x) = x * 2
y = f(10)
''');
  final yLine = results.lastWhere((r) => r != null && r!.type != 'function');
  expectEq(yLine?.value, 20, 'single-line function');

  final multi = MathEngine();
  multi.evaluateDocument('''
g(x) =
  x + 10
end
res = g(5)
''');
  expectEq(
    multi.variables['res'] ?? multi.evaluate('res', {}).value,
    15,
    'multi-line function',
  );

  expectEq(ev(engine, 'det([[1, 2], [3, 4]])'), -2, 'det');

  final simp = Algebra.simplify('2x + 3x');
  print('info simplify => $simp');
  final sol = Algebra.solve('2x - 10 = 0');
  print('info solve => $sol');

  print(failures == 0 ? '\nAll goldens passed.' : '\n$failures failure(s).');
  if (failures != 0) {
    throw StateError('$failures golden failure(s)');
  }
}
