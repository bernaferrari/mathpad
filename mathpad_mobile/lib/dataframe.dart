import 'dart:math' as math;

class DataFrame {
  final List<Map<String, dynamic>> data;
  final List<String> columns;

  DataFrame(this.data)
    : columns = data.isNotEmpty ? data.first.keys.toList() : [];

  int get length => data.length;

  DataFrame head([int n = 5]) {
    return DataFrame(data.take(n).toList());
  }

  DataFrame tail([int n = 5]) {
    return DataFrame(data.skip(math.max(0, length - n)).toList());
  }

  DataFrame select(List<String> cols) {
    return DataFrame(
      data.map((row) {
        final newRow = <String, dynamic>{};
        for (final col in cols) {
          if (row.containsKey(col)) newRow[col] = row[col];
        }
        return newRow;
      }).toList(),
    );
  }

  DataFrame filter(bool Function(Map<String, dynamic>) predicate) {
    return DataFrame(data.where(predicate).toList());
  }

  DataFrame sort(String col, {bool asc = true}) {
    final sorted = List<Map<String, dynamic>>.from(data);
    sorted.sort((a, b) {
      final va = a[col];
      final vb = b[col];
      if (va == null || vb == null) return 0;
      return asc ? va.compareTo(vb) : vb.compareTo(va);
    });
    return DataFrame(sorted);
  }

  // Basic GroupBy (returns a Map of DataFrames for now, or just a custom object)
  Map<String, DataFrame> groupBy(String col) {
    final groups = <String, List<Map<String, dynamic>>>{};
    for (final row in data) {
      final key = row[col].toString();
      if (!groups.containsKey(key)) groups[key] = [];
      groups[key]!.add(row);
    }
    return groups.map((k, v) => MapEntry(k, DataFrame(v)));
  }

  List<num> col(String name) {
    return data
        .map((r) => r[name])
        .where((v) => v is num)
        .map((v) => v as num)
        .toList();
  }

  @override
  String toString() => 'DataFrame($length rows)';

  dynamic operator [](Object? key) {
    if (key == 'head') return head;
    if (key == 'tail') return tail;
    if (key == 'select') return select;
    if (key == 'filter') return filter;
    if (key == 'sort') return sort;
    if (key == 'groupBy') return groupBy;
    if (key == 'col') return col;
    if (key == 'length') return length;
    // Also support Column access if key is String?
    // In TS Member access is property.
    // But standard `[]` usage usually implies column access.
    // Here we prioritize method access for "dot notation simulation" if using expressions package in a way that maps dot to [].
    // Actually expressions package maps `a.b` to `a['b']` if a is Map/Context? No. 'expressions' usually reflects.
    // IF 'expressions' uses reflection, it works.
    // IF 'expressions' fallback to `[]` operator?
    // Let's assume global functions are safer for now, but adding this doesn't hurt.
    throw UnimplementedError("Unknown property $key");
  }
}
