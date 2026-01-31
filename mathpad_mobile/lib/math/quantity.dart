class Quantity {
  final num value;
  final String unit;

  const Quantity(this.value, this.unit);

  static const conversions = {
    'm': 1.0,
    'km': 1000.0,
    'cm': 0.01,
    'mm': 0.001,
    'ft': 0.3048,
    'inch': 0.0254,
    'mi': 1609.34,
    'kg': 1.0,
    'g': 0.001,
    'lb': 0.453592,
    's': 1.0,
    'min': 60.0,
    'h': 3600.0,
    'hr': 3600.0,
    'l': 1.0,
    'ml': 0.001,
    'gal': 3.78541,
  };

  Quantity convertTo(String targetUnit) {
    if (unit == targetUnit) return this;
    if (!conversions.containsKey(unit) ||
        !conversions.containsKey(targetUnit)) {
      // Unit mismatch or unknown, return raw? Or throw?
      // For robustness, if unknown, we assume 1:1 if same name, else return this (fail soft)
      return this;
    }
    // Check dimension compat (e.g. length vs weight)?
    // Simplified: assumed correct if user asks, or we rely on implicit group checks (TODO)
    double valBase = value * conversions[unit]!;
    double valTarget = valBase / conversions[targetUnit]!;
    return Quantity(valTarget, targetUnit);
  }

  // Operators
  // Note: These will be called when Left Hand Side is Quantity.
  // The Evaluator must handle when Left Hand Side is Number (Number + Quantity).

  Quantity operator +(dynamic other) {
    if (other is Quantity) {
      if (other.unit == unit) return Quantity(value + other.value, unit);
      return Quantity(
        value + other.convertTo(unit).value,
        unit,
      ); // Auto-convert to LHS
    }
    if (other is num) return Quantity(value + other, unit);
    throw Exception('Invalid Operation: Quantity + ${other.runtimeType}');
  }

  Quantity operator -(dynamic other) {
    if (other is Quantity) {
      if (other.unit == unit) return Quantity(value - other.value, unit);
      return Quantity(value - other.convertTo(unit).value, unit);
    }
    if (other is num) return Quantity(value - other, unit);
    throw Exception('Invalid Operation: Quantity - ${other.runtimeType}');
  }

  Quantity operator *(dynamic other) {
    if (other is num) return Quantity(value * other, unit);
    if (other is Quantity) {
      // m * m = m^2?
      // MVP: Multiply values, concat units string as placeholder
      return Quantity(value * other.value, "$unit*${other.unit}");
    }
    throw Exception('Invalid Operation: Quantity * ${other.runtimeType}');
  }

  Quantity operator /(dynamic other) {
    if (other is num) return Quantity(value / other, unit);
    if (other is Quantity) {
      // m / m = scalar
      if (other.unit == unit) return Quantity(value / other.value, '');
      // m / s = m/s
      return Quantity(value / other.value, "$unit/${other.unit}");
    }
    throw Exception('Invalid Operation: Quantity / ${other.runtimeType}');
  }

  @override
  String toString() {
    if (unit.isEmpty) return value.toStringAsFixed(2);
    return '${value.toStringAsFixed(2)}$unit';
  }
}
