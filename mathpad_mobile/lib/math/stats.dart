import 'dart:math' as math;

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
