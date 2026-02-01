class Calculus {
  /// Numerical Integration using Simpson's Rule
  /// integrate(f, min, max)
  /// f can be a Dart Function (double -> double) or something else handled by the caller.
  /// Here we assume f is a Function(double) -> double.
  static double integrate(
    Function(double) f,
    double a,
    double b, {
    int n = 100,
  }) {
    if (n % 2 != 0) n++; // n must be even for Simpson's 1/3 rule
    double h = (b - a) / n;
    double sum = f(a) + f(b);

    for (int i = 1; i < n; i++) {
      double x = a + i * h;
      sum += (i % 2 == 0 ? 2 : 4) * f(x);
    }

    return sum * h / 3;
  }
}
