import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'dart:convert';
import 'package:google_fonts/google_fonts.dart';
import 'package:haptic_feedback/haptic_feedback.dart';
import 'package:flutter_quill/flutter_quill.dart' as quill;
import 'package:flutter_quill_extensions/flutter_quill_extensions.dart';
import 'package:fl_chart/fl_chart.dart';
import 'package:flutter_math_fork/flutter_math.dart';
import 'engine.dart';
import 'charts.dart';
import 'theme.dart';
import 'widgets/result_badge.dart';
import 'widgets/math_toolbar.dart';
import 'widgets/math_toolbar.dart';
import 'widgets/suggestion_list.dart';
import 'providers/settings_provider.dart';
import 'database/database.dart';
import 'providers/database_provider.dart';
import 'screens/documents_screen.dart';
import 'package:uuid/uuid.dart';
import 'screens/settings_screen.dart';
import 'package:flutter/services.dart'; // For Clipboard

void main() {
  runApp(const ProviderScope(child: MathPadApp()));
}

class MathPadApp extends ConsumerWidget {
  const MathPadApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final themeMode = ref.watch(themeModeProvider);

    return MaterialApp(
      title: 'MathPad',
      debugShowCheckedModeBanner: false,
      theme: MathPadTheme.light(),
      darkTheme: MathPadTheme.dark(),
      themeMode: themeMode,
      builder: (context, child) {
        final fontScale = ref.watch(fontScaleProvider);
        return MediaQuery(
          data: MediaQuery.of(
            context,
          ).copyWith(textScaler: TextScaler.linear(fontScale)),
          child: child!,
        );
      },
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

  // Suggestions
  List<String> _suggestions = [];
  String? _suggestionQuery;

  final List<String> _allCommands = [
    'chart',
    'matrix',
    'slider',
    'table',
    'func',
    'linear',
    'mortgage', // New
    'startup', // New
    'physics', // New
    'help',
  ];

  @override
  void initState() {
    super.initState();
    _controller = quill.QuillController.basic();
    _controller.addListener(_onChanged);
    _controller.addListener(_checkSuggestions);
    _controller.document.insert(0, "");

    // Seed content with nice examples
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _controller.document.insert(
        0,
        "// MathPad Mobile v1.0\n"
        "dist = 10km + 500m\n"
        "A = [[1, 2], [3, 4]]\n"
        "Ainv = inv(A) =>\n"
        "A * Ainv =>\n"
        "\n"
        "// Scrubbing\n"
        "val = slider(0, 100, 50)\n"
        "val * 2 =>\n"
        "\n"
        "// Functions\n"
        "f(x) = x^2\n"
        "deriv(f, 3) =>\n",
      );
      _onChanged();
    });

    _engine.onRefresh = () {
      if (mounted) _onChanged();
    };
  }

  @override
  void dispose() {
    _controller.removeListener(_onChanged);
    _controller.removeListener(_checkSuggestions);
    _controller.dispose();
    _engine.onRefresh = null; // Prevent memory leak
    super.dispose();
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

    // Improved replace strategy: Replace last occurrence or specific match
    // For now simple replaceFirst
    final newLine = originalLine.replaceFirst(oldValue, newValue);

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
      showDragHandle: true,
      builder: (context) => SizedBox(
        height: MediaQuery.of(context).size.height * 0.6,
        child: Padding(
          padding: const EdgeInsets.all(16.0),
          child: Column(
            children: [
              Text("Plot", style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 16),
              Expanded(child: ChartSheet(plot: data)),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _saveDocument() async {
    final content = _controller.document.toDelta().toJson();
    final plainText = _controller.document.toPlainText();
    // Use first line as title candidate
    final titleCandidate = plainText
        .split('\n')
        .firstWhere((l) => l.trim().isNotEmpty, orElse: () => 'Untitled');

    final title = await showDialog<String>(
      context: context,
      builder: (ctx) {
        final textController = TextEditingController(
          text: titleCandidate.length > 20
              ? titleCandidate.substring(0, 20)
              : titleCandidate,
        );
        return AlertDialog(
          title: const Text('Save Document'),
          content: TextField(
            controller: textController,
            decoration: const InputDecoration(labelText: 'Title'),
            autofocus: true,
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx),
              child: const Text('Cancel'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(ctx, textController.text),
              child: const Text('Save'),
            ),
          ],
        );
      },
    );

    if (title != null && title.isNotEmpty) {
      final doc = Document(
        id: const Uuid().v4(),
        title: title,
        content: jsonEncode(content),
        lastModified: DateTime.now(),
      );

      await ref.read(databaseProvider).saveDocument(doc);
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Document Saved!')));
      }
    }
  }

  void _openMyFiles() {
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => DocumentsScreen(
          onSelect: (doc) {
            final json = jsonDecode(doc.content);
            setState(() {
              _controller = quill.QuillController(
                document: quill.Document.fromJson(json),
                selection: const TextSelection.collapsed(offset: 0),
              );
              _controller.addListener(_onChanged);
              _controller.addListener(_checkSuggestions);
            });
          },
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.auto_awesome,
              size: 20,
              color: Theme.of(context).colorScheme.primary,
            ),
            const SizedBox(width: 8),
            Text(
              'MathPad',
              style: GoogleFonts.outfit(fontWeight: FontWeight.w700),
            ),
          ],
        ),
        actions: [
          IconButton(
            onPressed: () => setState(() => _isMathMode = !_isMathMode),
            icon: Icon(
              _isMathMode ? Icons.edit_note : Icons.functions,
              color: _isMathMode ? Theme.of(context).colorScheme.primary : null,
            ),
            tooltip: _isMathMode ? 'Edit Mode' : 'Reader Mode (LaTeX)',
          ),

          IconButton(
            onPressed: () => _copyToClipboard(context),
            icon: const Icon(Icons.ios_share, size: 20),
            tooltip: 'Export',
          ),
          IconButton(
            onPressed: _saveDocument,
            icon: const Icon(Icons.save_outlined, size: 20),
            tooltip: 'Save',
          ),
          IconButton(
            onPressed: _openMyFiles,
            icon: const Icon(Icons.folder_open, size: 20),
            tooltip: 'My Files',
          ),
          IconButton(
            onPressed: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => const SettingsScreen()),
            ),
            icon: const Icon(Icons.settings, size: 20),
            tooltip: 'Settings',
          ),
          const SizedBox(width: 8),
        ],
      ),
      endDrawer: Drawer(
        child: Column(
          children: [
            DrawerHeader(
              child: Center(
                child: Text(
                  "Variables",
                  style: GoogleFonts.outfit(
                    fontSize: 24,
                    fontWeight: FontWeight.bold,
                  ),
                ),
              ),
            ),
            Expanded(
              child: ListView(
                children: _engine.variables.entries
                    .where(
                      (e) => ![
                        'pi',
                        'π',
                        'e',
                        'i',
                        'true',
                        'false',
                      ].contains(e.key),
                    )
                    .map((e) {
                      return ListTile(
                        title: Text(
                          e.key,
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        subtitle: Text("${e.value}"),
                        trailing: Text(
                          _engine.getType(e.value),
                          style: const TextStyle(
                            fontSize: 10,
                            color: Colors.grey,
                          ),
                        ),
                        onTap: () {
                          _controller.document.insert(
                            _controller.selection.baseOffset,
                            e.key,
                          );
                          Navigator.pop(context);
                        },
                      );
                    })
                    .toList(),
              ),
            ),
          ],
        ),
      ),
      body: _isMathMode ? _buildMathView() : _buildEditorView(),
    );
  }

  Widget _buildEditorView() {
    return Column(
      children: [
        Expanded(
          child: Stack(
            children: [
              quill.QuillEditor.basic(
                configurations: quill.QuillEditorConfigurations(
                  controller: _controller,
                  padding: const EdgeInsets.fromLTRB(20, 20, 100, 20),
                  sharedConfigurations: const quill.QuillSharedConfigurations(
                    locale: Locale('en'),
                  ),
                  embedBuilders: FlutterQuillEmbeds.editorBuilders(),
                ),
              ),
              Positioned(
                right: 0,
                top: 0,
                bottom: 0,
                width: 140,
                child: PointerInterceptor(
                  // Only intercept taps on results
                  child: ListView.builder(
                    padding: const EdgeInsets.only(top: 20, right: 12),
                    itemCount: _results.length,
                    itemBuilder: (context, i) => _buildResultItem(i),
                  ),
                ),
              ),
            ],
          ),
        ),
        if (_suggestions.isNotEmpty)
          SuggestionList(
            suggestions: _suggestions,
            onSelected: _applySuggestion,
          ),
        MathToolbar(controller: _controller),
      ],
    );
  }

  void _checkSuggestions() {
    final sel = _controller.selection;
    if (!sel.isCollapsed || sel.baseOffset <= 0) {
      if (_suggestions.isNotEmpty) setState(() => _suggestions = []);
      return;
    }

    final text = _controller.document.toPlainText();
    final cursor = sel.baseOffset;

    // Look back for '/'
    int start = -1;
    for (int i = cursor - 1; i >= 0; i--) {
      if (text[i] == '\n' || text[i] == ' ') break;
      if (text[i] == '/') {
        start = i;
        break;
      }
    }

    if (start != -1) {
      final query = text.substring(start + 1, cursor).toLowerCase();
      setState(() {
        _suggestionQuery = query;
        _suggestions = _allCommands.where((c) => c.startsWith(query)).toList();
      });
    } else {
      if (_suggestions.isNotEmpty) setState(() => _suggestions = []);
    }
  }

  void _applySuggestion(String command) {
    final text = _controller.document.toPlainText();
    final sel = _controller.selection;
    // Find start of '/' again to be safe
    int start = -1;
    for (int i = sel.baseOffset - 1; i >= 0; i--) {
      if (text[i] == '/') {
        start = i;
        break;
      }
    }

    if (start != -1) {
      String insert = "";
      switch (command) {
        case 'chart':
          insert = "plot([1, 2, 3])";
          break;
        case 'matrix':
          insert = "[[1, 0], [0, 1]]";
          break;
        case 'slider':
          insert = "slider(0, 100, 50)";
          break;
        case 'table':
          insert = "dataframe([{a:1}, {a:2}])";
          break;
        case 'func':
          insert = "f(x) = x^2";
          break;
        case 'linear':
          insert = "linreg([1,2,3], [2,4,6])";
          break;
        case 'mortgage':
          insert =
              "// Mortgage\nP=300k\nr=0.04/12\nn=30*12\nM = P * (r * (1+r)^n) / ((1+r)^n - 1)";
          break;
        case 'startup':
          insert =
              "// Startup Unit Econ\nLTV = 500\nCAC = 150\nROI = (LTV - CAC) / CAC";
          break;
        case 'physics':
          insert =
              "// Projectile\nv0 = 10m/s\na = 9.8m/s^2\nt = 5s\nd = v0*t + 0.5*a*t^2";
          break;
        case 'help':
          insert = "// Try typing /chart or /matrix";
          break;
        default:
          insert = command;
      }

      _controller.document.replace(start, sel.baseOffset - start, insert);
      _controller.moveCursorToPosition(start + insert.length);
      setState(() => _suggestions = []);
    }
  }

  Widget _buildResultItem(int i) {
    if (i >= _results.length) return const SizedBox.shrink();
    final res = _results[i];
    const double kLineHeight = 25.0; // Approximation of Line Height
    // We should ideally sync line heights via custom Quill attributes or blocks

    if (res == null) return const SizedBox(height: kLineHeight);

    return SizedBox(
      height: kLineHeight,
      child: Align(
        alignment: Alignment.centerRight,
        child: AnimatedSwitcher(
          duration: const Duration(milliseconds: 250),
          transitionBuilder: (child, anim) => SlideTransition(
            position: Tween<Offset>(
              begin: const Offset(0.5, 0),
              end: Offset.zero,
            ).animate(anim),
            child: FadeTransition(opacity: anim, child: child),
          ),
          child: KeyedSubtree(
            key: ValueKey(res.value.toString()),
            child: _buildResultContent(i, res),
          ),
        ),
      ),
    );
  }

  Widget _buildResultContent(int i, EvaluationResult res) {
    if (res.type == 'plot' && res.value is PlotData) {
      return IconButton.filledTonal(
        onPressed: () => _showChart(context, res.value as PlotData),
        icon: const Icon(Icons.bar_chart, size: 16),
        constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
      );
    }
    return InteractiveResultBadge(
      result: res,
      onChanged: (newVal) =>
          _updateValueInLine(i, res.value.toString(), newVal),
    );
  }

  Widget _buildMathView() {
    return ListView(
      padding: const EdgeInsets.all(24),
      children: _controller.document
          .toPlainText()
          .split('\n')
          .asMap()
          .entries
          .map((entry) {
            final i = entry.key;
            final line = entry.value;
            final res = (i < _results.length) ? _results[i] : null;

            if (line.isEmpty) return const SizedBox.shrink();
            if (line.startsWith('//'))
              return Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(line, style: const TextStyle(color: Colors.grey)),
              );

            if (line.contains('=>')) {
              var parts = line.split('=>');
              return Card(
                margin: const EdgeInsets.only(bottom: 12),
                elevation: 0,
                color: Theme.of(context).colorScheme.surfaceContainer,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      Expanded(child: _renderTex(parts[0])),
                      const Padding(
                        padding: EdgeInsets.symmetric(horizontal: 8),
                        child: Icon(
                          Icons.arrow_forward,
                          size: 16,
                          color: Colors.grey,
                        ),
                      ),
                      if (res != null)
                        Text(
                          res.value.toString(),
                          style: GoogleFonts.robotoMono(
                            fontWeight: FontWeight.bold,
                          ),
                        ),
                    ],
                  ),
                ),
              );
            }
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: _renderTex(line),
            );
          })
          .toList(),
    );
  }

  void _copyToClipboard(BuildContext context) {
    final text = _controller.document.toPlainText();
    Clipboard.setData(ClipboardData(text: text));
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: const Text("Copied to Clipboard"),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        width: 200,
      ),
    );
  }

  Widget _renderTex(String text) {
    try {
      return Math.tex(
        text.replaceAll('km', 'km').replaceAll('*', r' \cdot '),
        textStyle: const TextStyle(fontSize: 16),
        onErrorFallback: (_) => Text(text),
      );
    } catch (e) {
      return Text(text);
    }
  }
}

class PointerInterceptor extends StatelessWidget {
  final Widget child;
  const PointerInterceptor({super.key, required this.child});
  @override
  Widget build(BuildContext context) {
    return child; // Placeholder if we need hit test interaction fix
  }
}
