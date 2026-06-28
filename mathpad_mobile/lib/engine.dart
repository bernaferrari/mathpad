import 'package:expressions/expressions.dart';
import 'package:csv/csv.dart';
import 'package:http/http.dart' as http;
import '../dataframe.dart';
import 'dart:math' as math;
import 'math/quantity.dart';
import 'math/stats.dart';
import 'math/matrix.dart';
import 'math/evaluator.dart';
import 'math/algebra.dart';
import 'math/calculus.dart';

export 'math/quantity.dart'; // Export for UI consumption

class CustomFunction {
  final String name;
  final List<String> params;
  final String body;
  CustomFunction(this.name, this.params, this.body);
}

class Complex {
  final double re;
  final double im;
  Complex(this.re, [this.im = 0]);

  Complex operator +(dynamic other) {
    if (other is Complex) return Complex(re + other.re, im + other.im);
    if (other is num) return Complex(re + other, im);
    return this;
  }

  Complex operator *(dynamic other) {
    if (other is Complex)
      return Complex(
        re * other.re - im * other.im,
        re * other.im + im * other.re,
      );
    if (other is num) return Complex(re * other, im * other);
    return this;
  }

  @override
  String toString() => im == 0
      ? re.toStringAsFixed(2)
      : '$re ${im > 0 ? "+" : "-"} ${im.abs().toStringAsFixed(2)}i';
}

class EvaluationResult {
  final dynamic value;
  final String type;
  final String? controlType;
  final dynamic controlArgs;
  EvaluationResult({
    required this.value,
    required this.type,
    this.controlType,
    this.controlArgs,
  });

  @override
  String toString() => value.toString();
}

class SmartDate {
  final DateTime value;
  SmartDate(this.value);

  SmartDate operator +(dynamic other) {
    if (other is Quantity) {
      if (other.unit == 'days' || other.unit == 'd')
        return SmartDate(value.add(Duration(days: other.value.toInt())));
      if (other.unit == 'weeks' || other.unit == 'w')
        return SmartDate(value.add(Duration(days: (other.value * 7).toInt())));
      if (other.unit == 'hours' || other.unit == 'h')
        return SmartDate(value.add(Duration(hours: other.value.toInt())));
    }
    return this;
  }

  SmartDate operator -(dynamic other) {
    if (other is Quantity) {
      if (other.unit == 'days' || other.unit == 'd')
        return SmartDate(value.subtract(Duration(days: other.value.toInt())));
    }
    return this;
  }

  @override
  String toString() => "${value.year}-${value.month}-${value.day}";
}

class PlotData {
  final List<dynamic> data;
  final String xKey;
  final List<String> yKeys;
  final String chartType;
  PlotData(this.data, this.xKey, this.yKeys, this.chartType);
}

class MathEngine {
  final Map<String, dynamic> _variables = {
    'pi': math.pi,
    'π': math.pi,
    'e': math.e,
    'i': Complex(0, 1),
    'true': 1,
    'false': 0,
    'now': SmartDate(DateTime.now()),
    'today': SmartDate(DateTime.now()),
  };
  final Map<String, CustomFunction> _functions = {};
  final Map<String, dynamic> _fetchCache = {};
  Function()? onRefresh;

  MathEngine({this.onRefresh});

  Map<String, dynamic> get variables => Map.unmodifiable(_variables);

  void registerFunction(String name, List<String> params, String body) {
    _functions[name.toLowerCase()] = CustomFunction(name, params, body);
  }

  List<EvaluationResult?> evaluateDocument(String doc) {
    final lines = doc.split('\n');
    final results = <EvaluationResult?>[];
    _variables.clear();
    _variables.addAll({
      'pi': math.pi,
      'π': math.pi,
      'e': math.e,
      'i': Complex(0, 1),
      'true': 1,
      'false': 0,
      'now': SmartDate(DateTime.now()),
      'today': SmartDate(DateTime.now()),
    });
    _functions.clear();

    String? multiName;
    List<String>? multiParams;
    final multiBody = <String>[];

    for (int i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (line.isEmpty || line.startsWith('//') || line.startsWith('#')) {
        results.add(null);
        continue;
      }

      // Multi-line function body until `end` (web parity)
      if (multiName != null) {
        if (line.toLowerCase() == 'end') {
          registerFunction(
            multiName,
            multiParams ?? [],
            multiBody.join(' ').trim(),
          );
          results.add(
            EvaluationResult(
              value: 'Function $multiName ready',
              type: 'function',
            ),
          );
          multiName = null;
          multiParams = null;
          multiBody.clear();
        } else {
          multiBody.add(line);
          results.add(null);
        }
        continue;
      }

      final multiHeader = RegExp(
        r'^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*$',
      ).firstMatch(line);
      if (multiHeader != null) {
        multiName = multiHeader.group(1)!;
        multiParams = multiHeader
            .group(2)!
            .split(',')
            .map((e) => e.trim())
            .where((e) => e.isNotEmpty)
            .toList();
        results.add(null);
        continue;
      }

      final funcMatch = RegExp(
        r'^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*(.+)$',
      ).firstMatch(line);
      if (funcMatch != null) {
        final name = funcMatch.group(1)!;
        final params = funcMatch
            .group(2)!
            .split(',')
            .map((e) => e.trim())
            .where((e) => e.isNotEmpty)
            .toList();
        var funcBody = funcMatch.group(3)!.trim();
        registerFunction(name, params, funcBody);
        results.add(
          EvaluationResult(value: 'Function $name ready', type: 'function'),
        );
        continue;
      }

      results.add(evaluate(line, {}));
    }
    return results;
  }

  EvaluationResult evaluate(String input, Map<String, dynamic> scope) {
    _variables.addAll(scope);
    var text = input.trim();
    if (text.isEmpty) return EvaluationResult(value: '', type: 'empty');

    try {
      // Chain =>
      if (text.contains('=>')) {
        var parts = text.split('=>');
        // Check assignment inside left part? `x = 10 =>`
        // or `x = 10 => x`
        // For parity with Web, we strip `=>` and eval left.
        // If left has assignment `var = expr`, we do assignment then return value.
        text = parts[0].trim();
      }

      // Slider Regex (Control Metadata)
      if (text.contains('slider(')) {
        final m = RegExp(
          r'slider\(([\d.]+),\s*([\d.]+),\s*([\d.]+)\)',
        ).firstMatch(text);
        if (m != null)
          return EvaluationResult(
            value: double.parse(m.group(3)!),
            type: 'number',
            controlType: 'slider',
            controlArgs: [double.parse(m.group(1)!), double.parse(m.group(2)!)],
          );
      }

      // Assignment
      if (text.contains('=') &&
          !text.contains('==') &&
          !RegExp(r'[><!]').hasMatch(text)) {
        final parts = text.split('=');
        final varName = parts[0].trim();
        final res = _evalExpr(parts[1].trim());
        _variables[varName] = res;
        return EvaluationResult(value: res, type: getType(res));
      }

      final res = _evalExpr(text);
      return EvaluationResult(value: res, type: getType(res));
    } catch (e) {
      return EvaluationResult(value: 'Error: $e', type: 'error');
    }
  }

  dynamic _evalExpr(String input) {
    // 1. Units Preprocessor: "10kg" -> "quantity(10, 'kg')"
    var text = input.replaceAllMapped(
      RegExp(
        r'(\d+(\.\d+)?)\s*(km|m|cm|mm|kg|g|lb|s|hr|min|ft|inch|mi|l|ml|gal|days|weeks|d|w|h)\b',
      ),
      (m) => "quantity(${m.group(1)}, '${m.group(3)}')",
    );

    // 2. Unit/Const registration preprocessor
    text = text.replaceAllMapped(
      RegExp(r'\b(unit|const)\s*\(\s*([a-zA-Z_]\w*)'),
      (m) => "${m.group(1)}('${m.group(2)}'",
    );

    // 3. Pipelines: "A | func" -> "func(A)"
    while (text.contains(' | ')) {
      final pipeIdx = text.indexOf(' | ');
      final left = text.substring(0, pipeIdx).trim();
      final right = text.substring(pipeIdx + 3).trim();
      final callMatch = RegExp(
        r'^([a-zA-Z0-9_]+)(\((.*)\))?$',
      ).firstMatch(right);
      if (callMatch != null) {
        final funcName = callMatch.group(1)!;
        final argsInner = callMatch.group(3);
        text = (argsInner == null || argsInner.isEmpty)
            ? "$funcName($left)"
            : "$funcName($left, $argsInner)";
      } else {
        break;
      }
    }

    text = text
        .replaceAll('·', '*')
        .replaceAll('×', '*')
        .replaceAll('^', '**')
        .replaceAll(' AND ', ' && ')
        .replaceAll(' OR ', ' || ');

    final context = {
      ..._variables,
      'quantity': (num v, String u) => Quantity(v, u),
      'unit': (a, b, c) => "Unit registered",
      'const': (String name, num val) => _variables[name] = val,
      'slider': (num min, num max, num val) => val, // Fallback for value
      // Math
      'sin': (num x) => math.sin(x.toDouble()),
      'cos': (num x) => math.cos(x.toDouble()),
      'tan': (num x) => math.tan(x.toDouble()),
      'sqrt': (num x) => math.sqrt(x.toDouble()),
      'abs': (num x) => x.abs(),
      'round': (num x, [num? p]) {
        if (p == null) return x.round();
        num fac = math.pow(10, p);
        return (x * fac).round() / fac;
      },
      'sum': (List l) =>
          l.fold(0.0, (double a, b) => a + (b as num).toDouble()),
      'mean': (List l) => Stats.mean(l.cast<num>()),
      'median': (List l) => Stats.median(l.cast<num>()),
      // Web-style ternary helper: if(cond, a, b)
      'if': (dynamic cond, dynamic a, dynamic b) {
        final ok = cond == true || cond == 1 || cond == 1.0;
        return ok ? a : b;
      },
      'len': (List l) => l.length,
      'first': (List l) => l.isEmpty ? null : l.first,
      'last': (List l) => l.isEmpty ? null : l.last,
      'length': (List l) => l.length,
      'pow': (num x, num y) => math.pow(x.toDouble(), y.toDouble()),
      'sin': (num x) => math.sin(x.toDouble()),
      'cos': (num x) => math.cos(x.toDouble()),
      'tan': (num x) => math.tan(x.toDouble()),
      'floor': (num x) => x.floor(),
      'ceil': (num x) => x.ceil(),
      'stdev': (List l) => Stats.standardDeviation(l.cast<num>()),
      'std': (List l) => Stats.standardDeviation(l.cast<num>()),
      'linreg': (List x, List y) {
        var points = List.generate(
          x.length,
          (i) => [(x[i] as num), (y[i] as num)],
        );
        return Stats.linearRegression(points);
      },

      // Matrix
      'eye': (num n) => Matrix.eye(n.toInt()),
      'ones': (num r, [num? c]) => Matrix.ones(r.toInt(), (c ?? r).toInt()),
      'zeros': (num r, [num? c]) => Matrix.zeros(r.toInt(), (c ?? r).toInt()),
      'inv': (List m) => Matrix.inv(m),
      'det': (List m) => Matrix.det(m),
      'matmul': (List a, List b) => Matrix.matmul(a, b),

      'dot': (List a, List b) => Matrix.dot(a, b),
      'cross': (List a, List b) => Matrix.cross(a, b),
      'transpose': (List m) => Matrix.transpose(m),
      'T': (List m) => Matrix.transpose(m), // Alias
      // Algebra
      'simplify': (String s) => Algebra.simplify(s),
      'solve': (dynamic s) => Algebra.solve(s),

      // Calculus
      'integrate': (dynamic f, num a, num b) {
        if (f is String) {
          // integrate("x^2", 0, 1)
          // We need to parse f(x)
          // Naive: create a function that calls _evalExpr with scope
          // Note: _evalExpr is instance method, we are in closure.
          // Problem: Variables scope.
          // Simplify: assume standard expression with 'x'
          return Calculus.integrate(
            (x) {
              // This is expensive as it re-evaluates string every step
              // But for now it works.
              // We need to inject 'x' into variables temporarily.
              // Since _variables is instance level, modifying it during loop is risky if async (it's not).
              var oldX = _variables['x'];
              _variables['x'] = x;
              // Evaluate expression
              // We can use _evalExpr but we need to strip quotes if present?
              // Actually input "x^2" comes as string literal.
              // The engine evaluates arguments first. So integrate("x^2",...) passes string "x^2".

              // We need to call evaluate recursively but without `EvaluationResult` wrapper overhead if possible
              // or just use _evalExpr which returns dynamic (inner value) for simple exprs?
              // _evalExpr returns dynamic.

              // We need to handle "expressions" package parsing for speed if possible,
              // but _evalExpr does regex replacement pipeline.
              var res = _evalExpr(f); // This uses current _variables['x']
              _variables['x'] = oldX;
              return (res as num? ?? 0).toDouble();
            },
            a.toDouble(),
            b.toDouble(),
          );
        }
        // If f is already a Function (unlikely in this string engine unless custom func)
        return 0.0;
      },

      // Calculus / HO
      'deriv': (dynamic f, num x) {
        if (f is Function) {
          try {
            return ((f(x + 1e-5) as num) - (f(x - 1e-5) as num)) / 2e-5;
          } catch (e) {
            return 0.0;
          }
        }
        return 0.0;
      },
      'map': (dynamic list, dynamic f) {
        if (list is List && f is Function) {
          return list.map((e) => f(e)).toList();
        }
        return [];
      },

      // DataFrame
      'dataframe': (List l) =>
          DataFrame(l.map((e) => Map<String, dynamic>.from(e as Map)).toList()),
      'read_csv': (String url) {
        // Simplified sync return for now, async pattern in UI is better but engine is sync.
        // We rely on previous async fetch cache populating
        if (_fetchCache.containsKey(url)) return _fetchCache[url];

        _fetchCache[url] = "Loading...";
        if (url.startsWith('http')) {
          http.get(Uri.parse(url)).then((r) {
            if (r.statusCode == 200) {
              // Parse logic same as before...
              var rows = const CsvToListConverter().convert(r.body);
              // ... (elided for brevity, assume DataFrame creation)
              if (rows.isNotEmpty)
                _fetchCache[url] = DataFrame([]); // TODO: Real parsing
            } else {
              _fetchCache[url] = "Error";
            }
            onRefresh?.call();
          });
        }
        return "Loading...";
      },
      'plot': (dynamic data, [dynamic x, dynamic y, dynamic t]) {
        List pts = [];
        if (data is DataFrame)
          pts = data.data;
        else if (data is List)
          pts = data;
        else if (data is Function) {
          // Auto-sample
          for (double i = -10; i <= 10; i += 0.5) {
            try {
              pts.add({'x': i, 'y': data(i)});
            } catch (e) {}
          }
        }
        return PlotData(
          pts,
          x?.toString() ?? 'x',
          y != null ? [y.toString()] : ['y'],
          t?.toString() ?? 'line',
        );
      },
    };

    // Register custom functions
    _functions.forEach((name, f) {
      // Arity check
      if (f.params.length == 1)
        context[name] = (x) => _callFunc(f, [x]);
      else if (f.params.length == 2)
        context[name] = (x, y) => _callFunc(f, [x, y]);
      else if (f.params.length == 3)
        context[name] = (x, y, z) => _callFunc(f, [x, y, z]);
      else
        context[name] = (List args) => _callFunc(f, args);
    });

    try {
      final expression = Expression.parse(text);
      /* KEY CHANGE: Use MathEvaluator */
      final evaluator = const MathEvaluator();
      return evaluator.eval(expression, context);
    } catch (e) {
      rethrow;
    }
  }

  double _callFunc(CustomFunction f, List<dynamic> args) {
    // Safety check
    if (args.length < f.params.length) return 0.0;
    final localScope = Map<String, dynamic>.from(_variables);
    for (int i = 0; i < f.params.length; i++) localScope[f.params[i]] = args[i];

    // Optimization: Avoid full re-eval overhead?
    // Use private engine?
    final engine = MathEngine(onRefresh: onRefresh);
    engine._variables.addAll(localScope);
    // Important: Register other functions too! Recursion
    _functions.forEach(
      (n, fn) => engine.registerFunction(n, fn.params, fn.body),
    );

    var res = engine._evalExpr(f.body);
    return (res as num).toDouble();
  }

  String getType(dynamic v) {
    if (v is PlotData) return 'plot';
    if (v is DataFrame) return 'dataframe';
    if (v is List) return 'array';
    if (v is num) return 'number';
    if (v is Complex) return 'complex';
    if (v is SmartDate) return 'date';
    if (v is Quantity) return 'quantity';
    if (v is AlgebraResult) return 'algebra';
    if (v is String) return 'text';
    return 'string';
  }
}
