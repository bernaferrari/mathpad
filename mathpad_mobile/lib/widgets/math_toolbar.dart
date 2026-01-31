import 'package:flutter/material.dart';
import 'package:flutter_quill/flutter_quill.dart';
import 'package:haptic_feedback/haptic_feedback.dart';

class MathToolbar extends StatelessWidget {
  final QuillController controller;
  const MathToolbar({super.key, required this.controller});

  void _insert(String text, {int move = 0}) {
    final index = controller.selection.baseOffset;
    if (index < 0) return;
    controller.document.insert(index, text);
    controller.updateSelection(
      TextSelection.collapsed(offset: index + text.length + move),
      ChangeSource.local,
    );
    Haptics.vibrate(HapticsType.light);
  }

  @override
  Widget build(BuildContext context) {
    // We want a horizontal scrollable list of buttons
    return Container(
      height: 44,
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.surfaceContainer,
        border: Border(top: BorderSide(color: Theme.of(context).dividerColor)),
      ),
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 8),
        children: [
          _buildBtn(context, '=>', ' => '),
          _buildBtn(context, '=', ' = '),
          const VerticalDivider(width: 20, indent: 8, endIndent: 8),
          _buildBtn(context, '+', ' + '),
          _buildBtn(context, '-', ' - '),
          _buildBtn(context, '*', ' * '),
          _buildBtn(context, '/', ' / '),
          const VerticalDivider(width: 20, indent: 8, endIndent: 8),
          _buildBtn(context, '( )', '()', move: -1),
          _buildBtn(context, '[ ]', '[]', move: -1),
          _buildBtn(context, '{ }', '{}', move: -1),
          const VerticalDivider(width: 20, indent: 8, endIndent: 8),
          _buildBtn(context, 'x²', '^2'),
          _buildBtn(context, '√', 'sqrt()', move: -1),
          _buildBtn(context, 'π', 'pi'),
        ],
      ),
    );
  }

  Widget _buildBtn(
    BuildContext context,
    String label,
    String insertText, {
    int move = 0,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2),
      child: TextButton(
        onPressed: () => _insert(insertText, move: move),
        style: TextButton.styleFrom(
          minimumSize: const Size(40, 36),
          padding: const EdgeInsets.symmetric(horizontal: 12),
          foregroundColor: Theme.of(context).colorScheme.onSurface,
          backgroundColor: Theme.of(context).colorScheme.surface,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
        child: Text(
          label,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }
}
