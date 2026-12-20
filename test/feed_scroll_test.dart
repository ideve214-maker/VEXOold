import 'package:client/core/scroll/anchored_feed_view.dart';
import 'package:client/core/scroll/anchored_scroll_snapshot.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('anchor removal and neighbor fallback', () {
    final old = AnchorGeometry(
      List.generate(100, (i) => AnchorRow('post:${i + 1}', 100)),
    );
    final next = AnchorGeometry([
      for (final r in old.rows)
        if (r.key != 'post:37') r,
    ]);
    final snap = ScrollSnapshot(
      old,
      3618,
      account: 'a',
      route: '/home',
      segment: 'recommend',
    );
    expect(snap.restore(next, 0, 9000), 3518);
  });

  testWidgets(
    'post 37 -18dp: reaction, return, upper row resize, window resize, current position',
    (tester) async {
      tester.view.devicePixelRatio = 1;
      tester.view.physicalSize = const Size(800, 600);
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      final controller = AnchoredScrollController(
        account: '7',
        route: '/home',
        segment: 'recommend',
      );
      final counts = ValueNotifier(0);
      final grow = ValueNotifier(false);
      final nav = GlobalKey<NavigatorState>();
      await tester.pumpWidget(
        MaterialApp(
          navigatorKey: nav,
          home: Scaffold(
            body: LayoutBuilder(
              builder: (context, box) => ValueListenableBuilder<bool>(
                valueListenable: grow,
                builder: (context, changed, _) {
                  final geometry = AnchorGeometry(
                    List.generate(
                      100,
                      (i) => AnchorRow(
                        'post:${i + 1}',
                        (box.maxWidth < 600 ? 120.0 : 100.0) +
                            (changed && i == 10 ? 64 : 0),
                      ),
                    ),
                  );
                  return AnchoredFeedView(
                    controller: controller,
                    geometry: geometry,
                    itemBuilder: (_, i) => ColoredBox(
                      color: Colors.black12,
                      child: ValueListenableBuilder<int>(
                        valueListenable: counts,
                        builder: (_, n, __) =>
                            Text('post ${i + 1} reactions $n'),
                      ),
                    ),
                  );
                },
              ),
            ),
          ),
        ),
      );
      await tester.pump();
      double top(String id) =>
          tester.getTopLeft(find.byKey(ValueKey('post:$id'))).dy -
          tester.getTopLeft(find.byType(CustomScrollView)).dy;
      controller.jumpTo(3618);
      await tester.pump();
      expect(top('37'), closeTo(-18, 2));
      counts.value++;
      await tester.pump();
      expect(top('37'), closeTo(-18, 2));
      nav.currentState!.push(
        MaterialPageRoute<void>(
          builder: (_) => const Scaffold(body: Text('评论')),
        ),
      );
      await tester.pumpAndSettle();
      nav.currentState!.pop();
      await tester.pumpAndSettle();
      expect(top('37'), closeTo(-18, 2));
      grow.value = true;
      await tester.pump();
      expect(controller.offset, greaterThan(3500));
      expect(top('37'), closeTo(-18, 2));
      tester.view.physicalSize = const Size(500, 600);
      await tester.pump();
      expect(controller.offset, greaterThan(4000));
      expect(top('37'), closeTo(-18, 2));
      // User moved to 52 while an asynchronous operation was outstanding.
      final offset = controller.geometry.offsetOf('post:52')! + 18;
      controller.jumpTo(offset);
      await tester.pump();
      grow.value = false;
      await tester.pump();
      expect(top('52'), closeTo(-18, 2));
      expect(controller.offset, greaterThan(5000));
      await tester.pumpWidget(const SizedBox.shrink());
      controller.dispose();
      counts.dispose();
      grow.dispose();
    },
  );
}
