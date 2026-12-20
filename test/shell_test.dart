import 'package:client/app/app.dart';
import 'package:client/features/auth/session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class PreviewSession extends SessionController {
  @override
  SessionSnapshot build() => const SessionSnapshot(SessionPhase.preview);
  @override
  Future<void> restore() async {}
}

void main() {
  testWidgets('five legacy tabs and feed selection survive navigation', (tester) async {
    await tester.pumpWidget(ProviderScope(
      overrides: [sessionProvider.overrideWith(PreviewSession.new)],
      child: const VexoApp(),
    ));
    await tester.pumpAndSettle();
    for (final label in ['首页', '社区', '共创', '聊天', '我的']) {
      expect(find.text(label), findsWidgets);
    }
    await tester.tap(find.text('热门话题'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('聊天').last);
    await tester.pumpAndSettle();
    expect(find.text('消息请求'), findsOneWidget);
    await tester.tap(find.text('首页'));
    await tester.pumpAndSettle();
    expect(find.byWidgetPredicate((w) => w is IndexedStack && w.index == 3), findsWidgets);
  });
}
