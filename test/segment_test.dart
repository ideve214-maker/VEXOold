import 'package:client/features/feed/feed_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('legacy feed order and switches', (tester) async {
    await tester.pumpWidget(const MaterialApp(home: FeedPage()));
    final labels = ['为你推荐', '最新', '正在关注', '热门话题'];
    for (final label in labels) {
      expect(find.text(label), findsOneWidget);
    }
    await tester.tap(find.text('正在关注'));
    await tester.pump();
    final stack = tester.widget<IndexedStack>(find.byType(IndexedStack));
    expect(stack.index, 2);
  });
}
