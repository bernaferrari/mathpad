import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:flutter_math_fork/flutter_math.dart';
import 'package:mathpad_mobile/engine.dart';
import 'package:mathpad_mobile/math/algebra.dart';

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
    if (result.type == 'error') {
      // ... (existing error code) ...

      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(
          color: Colors.red.withOpacity(0.1),
          borderRadius: BorderRadius.circular(6),
          border: Border.all(color: Colors.red.withOpacity(0.2)),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.error_outline, size: 12, color: Colors.red),
            const SizedBox(width: 4),
            Text(
              '${result.value}',
              style: GoogleFonts.robotoMono(
                fontSize: 10,
                color: Colors.red,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ),
      );
    }

    if (result.controlType == 'slider') {
      return Container(
        height: 24,
        width: 120,
        decoration: BoxDecoration(
          color: Theme.of(
            context,
          ).colorScheme.surfaceContainerHighest.withOpacity(0.5),
          borderRadius: BorderRadius.circular(12),
        ),
        child: SliderTheme(
          data: SliderTheme.of(context).copyWith(
            trackHeight: 2,
            thumbShape: const RoundSliderThumbShape(enabledThumbRadius: 6),
            overlayShape: const RoundSliderOverlayShape(overlayRadius: 10),
            activeTrackColor: Theme.of(context).colorScheme.primary,
            inactiveTrackColor: Theme.of(context).colorScheme.outlineVariant,
          ),
          child: Slider(
            value: (result.value as num).toDouble(),
            min: result.controlArgs[0].toDouble(),
            max: result.controlArgs[1].toDouble(),
            onChanged: (v) => onChanged(v.toStringAsFixed(1)),
          ),
        ),
      );
    }

    // Default Number / Scrubbable
    if (result.type == 'number') {
      return GestureDetector(
        onHorizontalDragUpdate: (details) {
          final delta = details.primaryDelta! / 5;
          final newVal = (result.value as num) + delta;
          // Determine precision based on original string if possible, or default to 1-2 decimals
          // For now, simpler approach:
          onChanged(newVal.toStringAsFixed(2).replaceAll(RegExp(r'\.00$'), ''));
        },
        child: MouseRegion(
          cursor: SystemMouseCursors.resizeLeftRight,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
            decoration: BoxDecoration(
              color: Theme.of(context).colorScheme.primary.withOpacity(0.1),
              borderRadius: BorderRadius.circular(6),
              border: Border.all(
                color: Theme.of(context).colorScheme.primary.withOpacity(0.2),
              ),
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  "${result.value}",
                  style: GoogleFonts.robotoMono(
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                    color: Theme.of(context).colorScheme.primary,
                  ),
                ),
                // Subtle drag hint
                // const SizedBox(width: 4),
                // Icon(Icons.drag_handle, size: 8, color: Theme.of(context).colorScheme.primary.withOpacity(0.5))
              ],
            ),
          ),
        ),
      );
    }

    }
    
    if (result.type == 'algebra') {
      final alg = result.value as AlgebraResult;
      return GestureDetector(
        onTap: () {
          showDialog(
            context: context,
            builder: (context) => AlertDialog(
              title: const Text("Step-by-Step Solution"),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: alg.steps.map((step) {
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 12.0),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(step.description, 
                            style: Theme.of(context).textTheme.bodySmall?.copyWith(
                               color: Theme.of(context).colorScheme.outline
                            )
                          ),
                          const SizedBox(height: 4),
                          // Use a simple container for now if Math.tex not imported here, 
                          // but main.dart has it. Let's try text first or Text(step.latex)
                          // Ideally we import flutter_math
                          Container(
                             padding: const EdgeInsets.all(8),
                             decoration: BoxDecoration(
                                color: Theme.of(context).colorScheme.surfaceContainerHighest.withOpacity(0.3),
                                borderRadius: BorderRadius.circular(8)
                             ),
                             child: Math.tex(
                               step.latex,
                               textStyle: GoogleFonts.robotoMono(fontSize: 14),
                             ),
                          )
                          )
                        ],
                      ),
                    );
                  }).toList(),
                ),
              ),
              actions: [
                TextButton(onPressed: () => Navigator.pop(context), child: const Text("Close"))
              ],
            ),
          );
        },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
          decoration: BoxDecoration(
            color: Colors.amber.withOpacity(0.1),
            borderRadius: BorderRadius.circular(6),
            border: Border.all(color: Colors.amber.withOpacity(0.3)),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                alg.result,
                style: GoogleFonts.robotoMono(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: Colors.amber[800],
                ),
              ),
              const SizedBox(width: 4),
              Icon(Icons.query_stats, size: 12, color: Colors.amber[800]),
            ],
          ),
        ),
      );
    }

    // Fallback
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.secondary.withOpacity(0.05),
        borderRadius: BorderRadius.circular(6),
        border: Border.all(
          color: Theme.of(context).colorScheme.secondary.withOpacity(0.1),
        ),
      ),
      child: Text(
        '${result.value}',
        style: GoogleFonts.robotoMono(
          fontSize: 11,
          color: Theme.of(context).colorScheme.secondary,
        ),
      ),
    );
  }
}
