import 'package:flutter/material.dart';
import 'package:fl_chart/fl_chart.dart';
import 'engine.dart';

class ChartSheet extends StatelessWidget {
  final PlotData plot;
  const ChartSheet({super.key, required this.plot});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          'Chart (${plot.chartType})',
          style: Theme.of(context).textTheme.titleLarge,
          textAlign: TextAlign.center,
        ),
        const SizedBox(height: 20),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(right: 16, bottom: 16),
            child: _buildChart(context),
          ),
        ),
      ],
    );
  }

  Widget _buildChart(BuildContext context) {
    switch (plot.chartType) {
      case 'bar':
        return BarChart(_buildBarData(context));
      case 'scatter':
        return ScatterChart(_buildScatterData(context));
      case 'line':
      default:
        return LineChart(_buildLineData(context));
    }
  }

  double _getDouble(dynamic v) {
    if (v is num) return v.toDouble();
    if (v is String) return double.tryParse(v) ?? 0;
    return 0;
  }

  LineChartData _buildLineData(BuildContext context) {
    final colors = [
      Colors.blue,
      Colors.red,
      Colors.green,
      Colors.orange,
      Colors.purple,
    ];

    List<LineChartBarData> lines = [];
    for (int i = 0; i < plot.yKeys.length; i++) {
      final key = plot.yKeys[i];
      final spots = plot.data.map((row) {
        final x = _getDouble(row[plot.xKey]);
        final y = _getDouble(row[key]);
        return FlSpot(x, y);
      }).toList();

      // Sort spots via x for proper line rendering
      spots.sort((a, b) => a.x.compareTo(b.x));

      lines.add(
        LineChartBarData(
          spots: spots,
          isCurved: true,
          color: colors[i % colors.length],
          barWidth: 3,
          dotData: const FlDotData(show: false),
        ),
      );
    }

    return LineChartData(
      lineBarsData: lines,
      titlesData: const FlTitlesData(
        bottomTitles: AxisTitles(
          sideTitles: SideTitles(showTitles: true, reservedSize: 30),
        ),
        leftTitles: AxisTitles(
          sideTitles: SideTitles(showTitles: true, reservedSize: 40),
        ),
        topTitles: AxisTitles(sideTitles: SideTitles(showTitles: false)),
        rightTitles: AxisTitles(sideTitles: SideTitles(showTitles: false)),
      ),
      lineTouchData: LineTouchData(
        handleBuiltInTouches: true,
        touchTooltipData: LineTouchTooltipData(
          getTooltipColor: (spot) =>
              Theme.of(context).colorScheme.surfaceContainerHighest,
          getTooltipItems: (spots) {
            return spots.map((spot) {
              return LineTooltipItem(
                '${spot.y.toStringAsFixed(2)}',
                TextStyle(
                  color: Theme.of(context).colorScheme.onSurface,
                  fontWeight: FontWeight.bold,
                ),
              );
            }).toList();
          },
        ),
      ),
      gridData: const FlGridData(show: true),
      borderData: FlBorderData(show: true),
    );
  }

  BarChartData _buildBarData(BuildContext context) {
    final colors = [
      Colors.blue,
      Colors.red,
      Colors.green,
      Colors.orange,
      Colors.purple,
    ];

    // For Bar chart, we group by X. simple assumption: X is index or category.
    // If X is number, we use it as x.

    List<BarChartGroupData> groups = [];

    // Limit to 20 bars for performance/readability if needed, or let it scroll.
    // FLChart works best with limited bars or inside SingleChildScrollView (horizontal).
    // Here we'll take top 50.
    final data = plot.data.take(50).toList();

    for (int i = 0; i < data.length; i++) {
      final row = data[i];
      // final x = _getDouble(row[plot.xKey]); // If X is valid number
      // If X is not number (category), we might need to use index i and show custom titles.
      final xVal = i;

      List<BarChartRodData> rods = [];
      for (int j = 0; j < plot.yKeys.length; j++) {
        final key = plot.yKeys[j];
        final y = _getDouble(row[key]);
        rods.add(
          BarChartRodData(toY: y, color: colors[j % colors.length], width: 12),
        );
      }
      groups.add(BarChartGroupData(x: xVal, barRods: rods));
    }

    return BarChartData(
      barGroups: groups,
      titlesData: const FlTitlesData(
        bottomTitles: AxisTitles(
          sideTitles: SideTitles(showTitles: true, reservedSize: 30),
        ), // TODO: Custom mapping for category labels
        leftTitles: AxisTitles(
          sideTitles: SideTitles(showTitles: true, reservedSize: 40),
        ),
        topTitles: AxisTitles(sideTitles: SideTitles(showTitles: false)),
        rightTitles: AxisTitles(sideTitles: SideTitles(showTitles: false)),
      ),
      barTouchData: BarTouchData(
        enabled: true,
        touchTooltipData: BarTouchTooltipData(
          getTooltipColor: (group) =>
              Theme.of(context).colorScheme.surfaceContainerHighest,
        ),
      ),
      gridData: const FlGridData(show: true),
    );
  }

  ScatterChartData _buildScatterData(BuildContext context) {
    final colors = [
      Colors.blue,
      Colors.red,
      Colors.green,
      Colors.orange,
      Colors.purple,
    ];

    List<ScatterSpot> spots = [];
    for (int i = 0; i < plot.yKeys.length; i++) {
      final key = plot.yKeys[i];
      final seriesSpots = plot.data.map((row) {
        final x = _getDouble(row[plot.xKey]);
        final y = _getDouble(row[key]);
        return ScatterSpot(
          x,
          y,
          dotPainter: FlDotCirclePainter(
            color: colors[i % colors.length],
            radius: 6,
          ),
        );
      }).toList();
      spots.addAll(seriesSpots);
    }

    return ScatterChartData(
      scatterSpots: spots,
      titlesData: const FlTitlesData(
        bottomTitles: AxisTitles(
          sideTitles: SideTitles(showTitles: true, reservedSize: 30),
        ),
        leftTitles: AxisTitles(
          sideTitles: SideTitles(showTitles: true, reservedSize: 40),
        ),
        topTitles: AxisTitles(sideTitles: SideTitles(showTitles: false)),
        rightTitles: AxisTitles(sideTitles: SideTitles(showTitles: false)),
      ),
      gridData: const FlGridData(show: true),
      borderData: FlBorderData(show: true),
    );
  }
}
