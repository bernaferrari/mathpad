import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import '../providers/settings_provider.dart';

class SettingsScreen extends ConsumerWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final themeMode = ref.watch(themeModeProvider);
    final fontScale = ref.watch(fontScaleProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(
          "Settings",
          style: GoogleFonts.outfit(fontWeight: FontWeight.bold),
        ),
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          _buildHashtagHeader("APPEARANCE"),
          _buildSection(context, [
            ListTile(
              title: const Text("Theme Mode"),
              subtitle: Text(
                themeMode.toString().split('.').last.toUpperCase(),
              ),
              trailing: const Icon(Icons.brightness_6),
              onTap: () {
                _showThemeDialog(context, ref);
              },
            ),
            ListTile(
              title: const Text("Font Size"),
              subtitle: Text("${(fontScale * 100).toInt()}%"),
              trailing: SizedBox(
                width: 120,
                child: Slider(
                  value: fontScale,
                  min: 0.8,
                  max: 1.5,
                  divisions: 7,
                  label: "${(fontScale * 100).toInt()}%",
                  onChanged: (val) =>
                      ref.read(fontScaleProvider.notifier).state = val,
                ),
              ),
            ),
          ]),

          const SizedBox(height: 24),
          _buildHashtagHeader("ABOUT"),
          _buildSection(context, [
            const ListTile(
              title: Text("MathPad Mobile"),
              subtitle: Text(
                "Version 1.0.0 — Mobile preview (subset of web Native engine). "
                "See docs/LANGUAGE.md in the monorepo for golden-test parity.",
              ),
              leading: Icon(Icons.info_outline),
              isThreeLine: true,
            ),
          ]),
        ],
      ),
    );
  }

  void _showThemeDialog(BuildContext context, WidgetRef ref) {
    showDialog(
      context: context,
      builder: (c) => SimpleDialog(
        title: const Text("Choose Theme"),
        children: [
          SimpleDialogOption(
            onPressed: () {
              ref.read(themeModeProvider.notifier).state = ThemeMode.system;
              Navigator.pop(c);
            },
            child: const Text("System Default"),
          ),
          SimpleDialogOption(
            onPressed: () {
              ref.read(themeModeProvider.notifier).state = ThemeMode.light;
              Navigator.pop(c);
            },
            child: const Text("Light"),
          ),
          SimpleDialogOption(
            onPressed: () {
              ref.read(themeModeProvider.notifier).state = ThemeMode.dark;
              Navigator.pop(c);
            },
            child: const Text("Dark"),
          ),
        ],
      ),
    );
  }

  Widget _buildHashtagHeader(String title) {
    return Padding(
      padding: const EdgeInsets.only(left: 4, bottom: 8),
      child: Text(
        "# $title",
        style: TextStyle(
          fontWeight: FontWeight.bold,
          color: Colors.grey.shade600,
          fontSize: 12,
          letterSpacing: 1.0,
        ),
      ),
    );
  }

  Widget _buildSection(BuildContext context, List<Widget> children) {
    return Container(
      decoration: BoxDecoration(
        color: Theme.of(context).cardColor,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: Theme.of(context).dividerColor.withOpacity(0.1),
        ),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.02),
            blurRadius: 10,
            offset: const Offset(0, 4),
          ),
        ],
      ),
      child: Column(children: children),
    );
  }
}
