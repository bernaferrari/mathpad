import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:haptic_feedback/haptic_feedback.dart';
import 'package:flutter_quill/flutter_quill.dart' as quill;
import 'package:fl_chart/fl_chart.dart';
import 'package:flutter_math_fork/flutter_math.dart';
import 'engine.dart';
import 'charts.dart';

void main() {
  runApp(const ProviderScope(child: MathPadApp()));
}

class MathPadApp extends StatelessWidget {
  const MathPadApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'MathPad',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFF6366F1)),
      ),
      home: const EditorScreen(),
    );
  }
}

class EditorScreen extends ConsumerStatefulWidget {
  const EditorScreen({super.key});

  @override
  ConsumerState<EditorScreen> createState() => _EditorScreenState();
}

class _EditorScreenState extends ConsumerState<EditorScreen> {
  late quill.QuillController _controller;
  final MathEngine _engine = MathEngine();
  final List<EvaluationResult?> _results = [];
  bool _normalizeToSI = false;
  bool _isMathMode = false;

  @override
  void initState() {
    super.initState();
    _controller = quill.QuillController.basic();
    _controller.addListener(_onChanged);
    _controller.document.insert(
      0,
      "radius = slider(0, 50, 10)\narea = pi * radius^2 =>\n",
    );
    // Initial eval
    WidgetsBinding.instance.addPostFrameCallback((_) => _onChanged());
  }

  void _onChanged() {
    setState(() {
      _results.clear();
      final text = _controller.document.toPlainText();
      _results.addAll(_engine.evaluateDocument(text));
    });
  }

  void _updateValueInLine(int lineIndex, String oldValue, String newValue) {
    final text = _controller.document.toPlainText();
    final lines = text.split('\n');
    final originalLine = lines[lineIndex];
    final newLine = originalLine.replaceFirst(oldValue, newValue);

    // Calculate global offset
    int offset = 0;
    for (int i = 0; i < lineIndex; i++) offset += lines[i].length + 1;

    _controller.document.replace(offset, originalLine.length, newLine);
    Haptics.vibrate(HapticsType.light);
  }

  void _showChart(BuildContext context, PlotData data) {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      builder: (context) => SizedBox(
        height: MediaQuery.of(context).size.height * 0.6,
        child: Padding(
          padding: const EdgeInsets.all(16.0),
          child: ChartSheet(plot: data),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        centerTitle: true,
        title: Text(
          'MathPad',
          style: GoogleFonts.poppins(fontWeight: FontWeight.w700),
        ),
        actions: [
          IconButton(
            onPressed: () => setState(() => _normalizeToSI = !_normalizeToSI),
            icon: Icon(
              _normalizeToSI ? Icons.language_rounded : Icons.language_outlined,
              color: _normalizeToSI
                  ? Theme.of(context).colorScheme.primary
                  : null,
            ),
            tooltip: 'Toggle SI Normalization',
          ),
          IconButton(
            onPressed: () => setState(() => _isMathMode = !_isMathMode),
            icon: Icon(
              _isMathMode ? Icons.edit_note : Icons.functions,
              color: _isMathMode ? Theme.of(context).colorScheme.primary : null,
            ),
            tooltip: _isMathMode ? 'Edit Mode' : 'Reader Mode (LaTeX)',
          ),
        ],
      ),
      body: _isMathMode ? _buildMathView() : _buildEditorView(),
    );
  }

  Widget _buildEditorView() {
    return Stack(
      children: [
        quill.QuillEditor.basic(
          configurations: quill.QuillEditorConfigurations(
            controller: _controller,
            padding: const EdgeInsets.all(20),
          ),
        ),
        Positioned(
          right: 0,
          top: 0,
          bottom: 0,
          width: 150,
          child: IgnorePointer(
            ignoring: false,
            child: ListView.builder(
              padding: const EdgeInsets.only(top: 20, right: 16),
              itemCount: _results.length,
              itemBuilder: (context, i) => _buildResultItem(i),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildResultItem(int i) {
    if (i >= _results.length) return const SizedBox.shrink();
    final res = _results[i];
    if (res == null) return const SizedBox(height: 26);

    if (res.type == 'plot' && res.value is PlotData) {
      return Container(
        height: 26,
        alignment: Alignment.centerRight,
        child: TextButton.icon(
          onPressed: () => _showChart(context, res.value as PlotData),
          icon: const Icon(Icons.bar_chart, size: 16),
          label: const Text("View Chart", style: TextStyle(fontSize: 12)),
          style: TextButton.styleFrom(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 0),
            minimumSize: Size.zero,
            tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          ),
        ),
      );
    }
    return Container(
      height: 26,
      alignment: Alignment.centerRight,
      child: InteractiveResultBadge(
        result: res,
        onChanged: (newVal) =>
            _updateValueInLine(i, res.value.toString(), newVal),
      ),
    );
  }

  Widget _buildMathView() {
    final text = _controller.document.toPlainText();
    final lines = text.split('\n');

    return ListView.builder(
      padding: const EdgeInsets.all(20),
      itemCount: lines.length,
      itemBuilder: (context, i) {
        var line = lines[i].trim();
        if (line.isEmpty) return const SizedBox(height: 24);

        final res = (i < _results.length) ? _results[i] : null;

        // Check for =>
        if (line.contains('=>')) {
          final parts = line.split('=>');
          final lhs = parts[0].trim();
          // Wrap LHS in Math
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(
              children: [
                Expanded(child: _renderMath(lhs)),
                const SizedBox(width: 8),
                const Icon(Icons.arrow_right_alt, size: 16, color: Colors.grey),
                const SizedBox(width: 8),
                if (res != null && res.type != 'error')
                  InteractiveResultBadge(result: res, onChanged: (_) {})
                else if (res != null && res.type == 'error')
                  Text(
                    res.value.toString(),
                    style: const TextStyle(color: Colors.red, fontSize: 12),
                  )
                else
                  const Text("..."),
              ],
            ),
          );
        }

        if (line.startsWith("//") || line.startsWith("#")) {
          return Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Text(
              line,
              style: const TextStyle(
                color: Colors.grey,
                fontStyle: FontStyle.italic,
              ),
            ),
          );
        }

        // Just Math
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: _renderMath(line),
        );
      },
    );
  }

  Widget _renderMath(String text) {
    var tex = text
        .replaceAll('*', r' \cdot ')
        .replaceAll('pi', r'\pi')
        .replaceAll('sqrt', r'\sqrt')
        .replaceAll('inf', r'\infty');

    try {
      return Math.tex(
        tex,
        textStyle: const TextStyle(fontSize: 16),
        onErrorFallback: (err) =>
            Text(text, style: const TextStyle(fontSize: 16)),
      );
    } catch (e) {
      return Text(text, style: const TextStyle(fontSize: 16));
    }
  }
}

class InteractiveResultBadge extends StatelessWidget {
  final EvaluationResult result;
  final Function(String) onChanged;

  const InteractiveResultBadge({
    super.key,
    required this.result,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    if (result.controlType == 'slider') {
      return SliderTheme(
        data: SliderTheme.of(context).copyWith(
          trackHeight: 2,
          thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6),
        ),
        child: Slider(
          value: result.value.toDouble(),
          min: result.controlArgs[0],
          max: result.controlArgs[1],
          onChanged: (v) => onChanged(v.toStringAsFixed(1)),
        ),
      );
    }

    if (result.type == 'number') {
      return GestureDetector(
        onHorizontalDragUpdate: (details) {
          final delta = details.primaryDelta! / 5;
          final newVal = (result.value as num) + delta;
          onChanged(newVal.toStringAsFixed(1));
        },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
          decoration: BoxDecoration(
            color: Theme.of(context).colorScheme.primaryContainer,
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            '${result.value}',
            style: GoogleFonts.firaCode(
              fontSize: 11,
              fontWeight: FontWeight.bold,
            ),
          ),
        ),
      );
    }

    return Text('${result.value}', style: const TextStyle(fontSize: 11));
  }
}
