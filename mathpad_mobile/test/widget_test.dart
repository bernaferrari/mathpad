import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:mathpad_mobile/main.dart';

void main() {
  testWidgets('MathPad app boots to the editor', (WidgetTester tester) async {
    await tester.pumpWidget(const ProviderScope(child: MathPadApp()));
    await tester.pump();

    expect(find.byType(EditorScreen), findsOneWidget);
  });
}
