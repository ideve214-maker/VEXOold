import 'package:client/app/app.dart';
import 'package:client/features/auth/session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

import 'shell_test.dart' show PreviewSession;

void main() {
  testWidgets(
    'Windows 导航断点、宽度上下限和入口状态',
    (tester) async {
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await tester.pumpWidget(
        ProviderScope(
          overrides: [sessionProvider.overrideWith(PreviewSession.new)],
          child: const VexoApp(),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('热门话题'));
      await tester.pumpAndSettle();
      for (final (width, rail) in [
        (599, 0),
        (600, 76),
        (1279, 76),
        (1280, 208),
        (1600, 240),
        (2000, 288),
        (599, 0),
      ]) {
        await tester.binding.setSurfaceSize(Size(width.toDouble(), 820));
        await tester.pumpAndSettle();
        expect(
          tester.getTopLeft(find.byType(StatefulNavigationShell)).dx,
          rail,
        );
        final label = tester.getCenter(find.text('首页'));
        final icon = tester.getCenter(find.byIcon(Icons.home));
        expect(label.dy == icon.dy, width >= 1280);
        await tester.tap(find.text('首页'));
        await tester.pumpAndSettle();
        expect(
          find.byWidgetPredicate((w) => w is IndexedStack && w.index == 3),
          findsWidgets,
        );
      }
    },
    variant: TargetPlatformVariant.only(TargetPlatform.windows),
  );

  testWidgets('移动端宽屏仍为底部导航', (tester) async {
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.binding.setSurfaceSize(const Size(1280, 820));
    await tester.pumpWidget(
      ProviderScope(
        overrides: [sessionProvider.overrideWith(PreviewSession.new)],
        child: const VexoApp(),
      ),
    );
    await tester.pumpAndSettle();
    expect(tester.getTopLeft(find.byType(StatefulNavigationShell)).dx, 0);
    expect(tester.getCenter(find.text('首页')).dy, greaterThan(740));
  }, variant: TargetPlatformVariant.only(TargetPlatform.android));
}
