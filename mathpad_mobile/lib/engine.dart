import 'package:expressions/expressions.dart';
import 'package:csv/csv.dart';
import 'package:http/http.dart' as http;
import 'dataframe.dart';
import 'dart:math' as math;

// Simple Statistics implementation for Dart (Parity with simple-statistics)
class Stats {
  static double mean(List<num> data) =>
      data.isEmpty ? 0 : data.reduce((a, b) => a + b) / data.length;
  static double median(List<num> data) {
    if (data.isEmpty) return 0;
    var sorted = List<num>.from(data)..sort();
    var mid = sorted.length ~/ 2;
    if (sorted.length % 2 == 1) return sorted[mid].toDouble();
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }

  static double variance(List<num> data) {
    if (data.length < 2) return 0;
    var m = mean(data);
    return data.map((x) => math.pow(x - m, 2)).reduce((a, b) => a + b) /
        (data.length - 1);
  }

  static double standardDeviation(List<num> data) => math.sqrt(variance(data));
  static double covariance(List<num> x, List<num> y) {
    if (x.length != y.length || x.length < 2) return 0;
    var mx = mean(x);
    var my = mean(y);
    var cov = 0.0;
    for (var i = 0; i < x.length; i++) cov += (x[i] - mx) * (y[i] - my);
    return cov / (x.length - 1);
  }

  static double correlation(List<num> x, List<num> y) {
    var stdX = standardDeviation(x);
    var stdY = standardDeviation(y);
    if (stdX == 0 || stdY == 0) return 0;
    return covariance(x, y) / (stdX * stdY);
  }

  static Map<String, dynamic> linearRegression(List<List<num>> points) {
    var n = points.length;
    var x = points.map((p) => p[0]).toList();
    var y = points.map((p) => p[1]).toList();
    var mx = mean(x);
    var my = mean(y);
    var num = 0.0, den = 0.0;
    for (var i = 0; i < n; i++) {
      num += (x[i] - mx) * (y[i] - my);
      den += math.pow(x[i] - mx, 2);
    }
    var slope = den == 0 ? 0.0 : num / den;
    var intercept = my - slope * mx;

    // R2
    var sst = y.map((yi) => math.pow(yi - my, 2)).reduce((a, b) => a + b);
    var ssr = points
        .map((p) {
          var pred = slope * p[0] + intercept;
          return math.pow(p[1] - pred, 2);
        })
        .reduce((a, b) => a + b);
    var r2 = 1 - (ssr / sst);

    return {'slope': slope, 'intercept': intercept, 'r2': r2};
  }
}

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
  };
  final Map<String, CustomFunction> _functions = {};
  final Map<String, dynamic> _fetchCache = {};
  Function()? onRefresh;

  MathEngine({this.onRefresh});

  void registerFunction(String name, List<String> params, String body) {
    _functions[name.toLowerCase()] = CustomFunction(name, params, body);
  }

  // Parse and evaluate a full document, handling multiline definitions
  List<EvaluationResult?> evaluateDocument(String doc) {
    final lines = doc.split('\n');
    final results = <EvaluationResult?>[];
    _variables.clear(); // Reset scope for full re-eval
    _variables.addAll({
      'pi': math.pi,
      'π': math.pi,
      'e': math.e,
      'i': Complex(0, 1),
      'true': 1,
      'false': 0,
    });
    _functions.clear();

    for (int i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (line.isEmpty || line.startsWith('//')) {
        results.add(null);
        continue;
      }

      // Check for function def start: f(...) = ...
      final funcMatch = RegExp(
        r'^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*(.*)$',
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

        // Look ahead for multiline body
        int j = i + 1;
        while (j < lines.length) {
          final nextL = lines[j].trim();
          // Stop if new definition or assignment or 'end'
          if (nextL.isNotEmpty &&
              !nextL.startsWith('//') &&
              (RegExp(
                    r'^([a-zA-Z_]\w*)\s*\(([^)]*)\)\s*=\s*',
                  ).hasMatch(nextL) ||
                  RegExp(r'^([a-zA-Z_]\w*)\s*=\s*').hasMatch(nextL) ||
                  nextL == 'end')) {
            break;
          }
          if (nextL.isNotEmpty && !nextL.startsWith('//')) {
            if (funcBody.isNotEmpty) funcBody += '\n';
            funcBody += nextL;
          }
          results.add(null); // Mark continued lines as null result
          j++;
        }
        registerFunction(name, params, funcBody);
        results.add(
          EvaluationResult(
            value: 'Function $name registered',
            type: 'function',
          ),
        );
        i = j - 1;
        continue;
      }

      // Check for variable assignment: var = ...
      // Evaluate everything using evaluate method to handle single-line logic
      results.add(evaluate(line, {}));
    }
    return results;
  }

  EvaluationResult evaluate(String input, Map<String, dynamic> scope) {
    _variables.addAll(scope);
    var text = input.trim();
    if (text.isEmpty) return EvaluationResult(value: '', type: 'empty');

    try {
      // 1. NLP Date Parsing
      // "5 days from now"
      final dateMatch = RegExp(
        r'^(\d+)\s+days?\s+(from\s+now|ago)$',
        caseSensitive: false,
      ).firstMatch(text);
      if (dateMatch != null) {
        final days = int.parse(dateMatch.group(1)!);
        final isAgo = dateMatch.group(2)!.toLowerCase() == 'ago';
        final d = DateTime.now().add(Duration(days: isAgo ? -days : days));
        return EvaluationResult(
          value: d.toString().split(' ')[0],
          type: 'date',
        );
      }
      // "days until YYYY-MM-DD"
      final untilMatch = RegExp(
        r'^days\s+until\s+(.+)$',
        caseSensitive: false,
      ).firstMatch(text);
      if (untilMatch != null) {
        final tDate = DateTime.tryParse(untilMatch.group(1)!);
        if (tDate != null) {
          final diff = tDate.difference(DateTime.now()).inDays + 1;
          return EvaluationResult(value: diff, type: 'number');
        }
      }

      // 2. Chain Operator =>
      // Regex needed to capture assignment: var = expr => result
      final chainMatch = RegExp(
        r'^([a-zA-Z_]\w*)\s*=\s*(.+?)\s*=>\s*(.+)$',
      ).firstMatch(text);
      if (chainMatch != null) {
        final varName = chainMatch.group(1)!;
        final lhsExpr = chainMatch.group(2)!;
        final rhsExpr = chainMatch.group(3)!;

        final lhsRes = _evalExpr(lhsExpr);
        _variables[varName] = lhsRes;
        final rhsRes = _evalExpr(rhsExpr);
        return EvaluationResult(value: rhsRes, type: _getType(rhsRes));
      }

      // Simple => split if no assignment
      if (text.contains('=>') && !text.contains('=')) {
        final parts = text.split('=>');
        // Basic pipe support: eval left, then eval right?
        // Can't easily pipe withoutAST support in expressions package.
        // Fallback: just eval the input (maybe it's not a pipe but operator?)
        // expressions package doesn't support => operator.
        // Let's ignore it or split if simple 2 parts.
        text = parts[0].trim();
      }

      // Controls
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
      if (text.contains('checkbox(')) {
        final val = text.contains('true');
        return EvaluationResult(
          value: val ? 1 : 0,
          type: 'number',
          controlType: 'checkbox',
        );
      }

      // Equation Solving
      // robustness fix: exclude calls like solve(...)
      final isCall = RegExp(r'^[a-zA-Z_]\w*\s*\(').hasMatch(text);
      if (text.contains('=') &&
          !text.contains('==') &&
          !text.contains('=>') &&
          !RegExp(r'[><!]').hasMatch(text) &&
          !RegExp(r'^[a-zA-Z_]\w*\s*=').hasMatch(text) &&
          !isCall) {
        final solved = _solveEquation(text);
        if (solved != null) {
          _variables[solved['name']] = solved['value'];
          return EvaluationResult(value: solved['value'], type: 'number');
        }
      }

      // Assignment
      if (text.contains('=') &&
          !text.contains('==') &&
          !RegExp(r'[><!]').hasMatch(text)) {
        final parts = text.split('=');
        final res = _evalExpr(parts[1].trim());
        _variables[parts[0].trim()] = res;
        return EvaluationResult(value: res, type: _getType(res));
      }

      final res = _evalExpr(text);
      return EvaluationResult(value: res, type: _getType(res));
    } catch (e) {
      return EvaluationResult(value: 'Error: $e', type: 'error');
    }
  }

  Map<String, dynamic>? _solveEquation(String eqn) {
    final parts = eqn.split('=');
    if (parts.length != 2) return null;

    final words = RegExp(
      r'\b[a-zA-Z_]\w*\b',
    ).allMatches(eqn).map((m) => m.group(0)!).toSet();
    final unknown = words.firstWhere(
      (w) =>
          !_variables.containsKey(w) &&
          w != 'true' &&
          w != 'false' &&
          w != 'solve',
      orElse: () => '',
    );
    if (unknown.isEmpty) return null;

    double f(double x) {
      final scope = Map<String, dynamic>.from(_variables);
      scope[unknown] = x;
      return (_evalWithScope(parts[0], scope) as num).toDouble() -
          (_evalWithScope(parts[1], scope) as num).toDouble();
    }

    double x0 = 0, x1 = 1;
    for (int i = 0; i < 50; i++) {
      // Increased iter
      double f0 = f(x0), f1 = f(x1);
      if (f1.abs() < 1e-7) return {'name': unknown, 'value': x1};
      if ((f1 - f0).abs() < 1e-9) break;
      double xNext = x1 - f1 * (x1 - x0) / (f1 - f0);
      x0 = x1;
      x1 = xNext;
    }
    return {'name': unknown, 'value': x1};
  }

  dynamic _evalWithScope(String text, Map<String, dynamic> scope) {
    final engine = MathEngine(onRefresh: onRefresh);
    engine._variables.addAll(scope); // Use internal map
    _functions.forEach(
      (k, v) => engine.registerFunction(v.name, v.params, v.body),
    );
    // Important: _evalExpr uses _variables.
    return engine._evalExpr(text);
  }

  dynamic _evalExpr(String input) {
    var text = input
        .replaceAll('·', '*')
        .replaceAll('×', '*')
        .replaceAll('^', '**');
    text = text
        .replaceAll(' AND ', ' && ')
        .replaceAll(' OR ', ' || ')
        .replaceAll(' XOR ', ' ^ ')
        .replaceAll(' NOT ', ' ! ');
    text = text
        .replaceAll(' and ', ' && ')
        .replaceAll(' or ', ' || ')
        .replaceAll(' xor ', ' ^ ')
        .replaceAll(' not ', ' ! ');

    final context = {
      ..._variables,
      'sin': (num x) => math.sin(x.toDouble()),
      'cos': (num x) => math.cos(x.toDouble()),
      'tan': (num x) => math.tan(x.toDouble()),
      'sqrt': (num x) => math.sqrt(x.toDouble()),
      'abs': (num x) => x.abs(),
      'sum': (List l) =>
          l.fold(0.0, (double a, b) => a + (b as num).toDouble()),
      'xor': (num a, num b) => ((a != 0) ^ (b != 0)) ? 1 : 0,
      'mean': (List l) => Stats.mean(l.cast<num>()),
      'median': (List l) => Stats.median(l.cast<num>()),
      'stdev': (List l) => Stats.standardDeviation(l.cast<num>()),
      'correl': (List a, List b) =>
          Stats.correlation(a.cast<num>(), b.cast<num>()),
      'linreg': (List x, List y) {
        if (x.length != y.length) return "Length Mismatch";
        var points = List.generate(
          x.length,
          (i) => [(x[i] as num), (y[i] as num)],
        );
        return Stats.linearRegression(points);
      },
      'read_csv': (String url) {
        if (_fetchCache.containsKey(url)) return _fetchCache[url];

        _fetchCache[url] = "Loading...";
        if (url.startsWith('http')) {
          http
              .get(Uri.parse(url))
              .then((response) {
                if (response.statusCode == 200) {
                  var rows = const CsvToListConverter().convert(response.body);
                  if (rows.isNotEmpty && rows.first.every((e) => e is String)) {
                    var headers = rows.first.map((e) => e.toString()).toList();
                    var data = rows.skip(1).map((row) {
                      var map = <String, dynamic>{};
                      for (
                        var i = 0;
                        i < headers.length && i < row.length;
                        i++
                      ) {
                        map[headers[i]] = row[i];
                      }
                      return map;
                    }).toList();
                    _fetchCache[url] = DataFrame(data);
                  } else {
                    var data = rows.map((row) {
                      var map = <String, dynamic>{};
                      for (var i = 0; i < row.length; i++)
                        map['col_$i'] = row[i];
                      return map;
                    }).toList();
                    _fetchCache[url] = DataFrame(data);
                  }
                } else {
                  _fetchCache[url] = "Error: ${response.statusCode}";
                }
                onRefresh?.call();
              })
              .catchError((e) {
                _fetchCache[url] = "Error: $e";
                onRefresh?.call();
              });
        }
        return _fetchCache[url];
      },
      'dataframe': (List l) {
        if (l.isEmpty) return DataFrame([]);
        if (l.first is Map) {
          return DataFrame(
            l.map((e) => Map<String, dynamic>.from(e as Map)).toList(),
          );
        }
        return DataFrame([]);
      },
      'plot': (dynamic data, [dynamic xKey, dynamic yKeys, dynamic type]) {
        List<dynamic> points = [];
        if (data is DataFrame)
          points = data.data;
        else if (data is List)
          points = data;

        String x = xKey?.toString() ?? 'x';
        List<String> y = [];
        if (yKeys is List)
          y = yKeys.map((e) => e.toString()).toList();
        else if (yKeys != null)
          y = [yKeys.toString()];
        else
          y = ['y'];

        String t = type?.toString() ?? 'line';
        return PlotData(points, x, y, t);
      },
    };
    _functions.forEach(
      (name, f) =>
          context[name] = (args) => _callFunc(f, args is List ? args : [args]),
    );

    try {
      final expression = Expression.parse(text);
      final evaluator = const ExpressionEvaluator();
      return evaluator.eval(expression, context);
    } catch (e) {
      rethrow;
    }
  }

  double _callFunc(CustomFunction f, List<dynamic> args) {
    final localScope = Map<String, dynamic>.from(_variables);
    for (int i = 0; i < f.params.length; i++) localScope[f.params[i]] = args[i];
    return (_evalWithScope(f.body, localScope) as num).toDouble();
  }

  String _getType(dynamic v) {
    if (v is PlotData) return 'plot';
    if (v is DataFrame) return 'dataframe';
    if (v is List) return 'array';
    if (v is num) return 'number';
    if (v is Complex) return 'complex';
    return 'string';
  }
}
