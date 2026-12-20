import 'package:client/core/cd/cd_api.dart';
import 'package:client/core/cd/cd_binding.dart';
import 'package:client/core/scroll/anchored_feed_view.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/feed/state/feed_controller.dart';
import 'package:client/features/feed/feed_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'support/cd_fixture.dart';

void main() {
  testWidgets('real FeedPage post 37 patch/route return/resize anchor', (
    tester,
  ) async {
    final ids = List.generate(100, (i) => 'p${i + 1}');
    final api = MockCdApi((method, path, query, body) {
      if (path == '/api/weather' || path == '/api/me/interests') {
        return const CdReply(404, {});
      }
      if (path == '/api/posts/p37') {
        return CdReply(200, {'post': mockPost('p37', text: '帖子 37')});
      }
      if (path == '/api/posts/p37/comments' && method == 'POST') {
        expect(body, {'text': '真实页面评论'});
        return const CdReply(200, {
          'comment': {
            'id': 'c1',
            'postId': 'p37',
            'author': {'id': '7', 'displayName': '测试用户', 'username': 'test'},
            'text': '真实页面评论',
            'createdAt': 1700000000000,
          },
          'commentCount': 1,
        });
      }
      if (path == '/api/posts/p37/comments') {
        return const CdReply(200, {'comments': [], 'commentCount': 0});
      }
      throw StateError('unexpected request');
    });
    final f = CdTestBinding(api);
    for (var i = 0; i < ids.length; i++) {
      f.entities.upsert(PostDto.fromJson(mockPost(ids[i], text: '帖子 ${i + 1}')));
    }
    f.repository.feedPosts = [
      for (var i = 0; i < ids.length; i++)
        PostDto.fromJson(mockPost(ids[i], text: '帖子 ${i + 1}')),
    ];
    await f.feed.loadInitial(FeedSegment.recommend);
    await tester.binding.setSurfaceSize(const Size(800, 900));
    await tester.pumpWidget(
      ProviderScope(
        overrides: [cdBindingProvider.overrideWithValue(f.binding)],
        child: const MaterialApp(home: FeedPage()),
      ),
    );
    await tester.pump();
    await tester.pump();
    final controller = tester
        .widget<AnchoredFeedView>(find.byType(AnchoredFeedView).first)
        .controller;
    final index = controller.geometry.indices['post:p37']!;
    controller.jumpTo(controller.geometry.offsets[index] + 18);
    await tester.pump();
    final card = find.byKey(const ValueKey('post:p37'));
    final view = find.byType(CustomScrollView).first;
    double offset() => tester.getTopLeft(card).dy - tester.getTopLeft(view).dy;
    expect(offset(), closeTo(-18, 2));
    await tester.tap(
      find.descendant(of: card, matching: find.byIcon(Icons.favorite_border)),
    );
    await tester.pump();
    expect(f.repository.reactionCalls, [('p37', 0)]);
    f.binding.patchPost('p37', {
      'myReaction': 0,
      'reactions': [1, 0, 0, 0, 0, 0],
    });
    await tester.pump();
    expect(offset(), closeTo(-18, 2));
    await tester.tap(find.text('帖子 37').first);
    await tester.pumpAndSettle();
    expect(find.text('帖子'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '真实页面评论');
    await tester.pump();
    await tester.tap(find.text('发送'));
    await tester.pumpAndSettle();
    expect(f.entities.byId('p37')?.commentCount, 1);
    await tester.pageBack();
    await tester.pumpAndSettle();
    expect(offset(), closeTo(-18, 2));
    await tester.binding.setSurfaceSize(const Size(550, 900));
    await tester.pump();
    expect(offset(), closeTo(-18, 2));
    expect(tester.takeException(), isNull);
    await tester.pumpWidget(const SizedBox.shrink());
    f.dispose();
    await tester.binding.setSurfaceSize(null);
  });
}
