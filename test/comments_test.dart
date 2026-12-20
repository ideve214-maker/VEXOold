import 'dart:async';
import 'package:client/core/cd/cd_api.dart';
import 'package:client/features/comments/state/comments_controller.dart';
import 'package:flutter_test/flutter_test.dart';
import 'support/cd_fixture.dart';

Json comment(String id, {String? parent, String post = 'po_1'}) => {
  'id': id,
  'postId': post,
  'parentId': parent,
  'author': {'id': '7', 'displayName': '测试用户'},
  'createdAt': 1700000000000,
  'likeCount': 0,
  'liked': false,
  'text': '评论',
  'deleted': false,
  'depth': parent == null ? 0 : 1,
  'rootId': parent ?? id,
  'replyCount': 0,
};
void main() {
  test(
    'reply parent, root expansion, server count, failure retains draft',
    () async {
      var submit = 0;
      final api = MockCdApi((method, path, query, body) {
        if (method == 'GET') {
          return CdReply(200, {
            'comments': [comment('root'), comment('child', parent: 'root')],
            'commentCount': 2,
          });
        }
        expect(path, '/api/posts/po_1/comments');
        expect(body, {'text': '回复', 'parentId': 'child'});
        if (++submit == 1) return const CdReply(500, {});
        return CdReply(200, {
          'comment': comment('new', parent: 'child'),
          'commentCount': 3,
        });
      });
      final fixture = CdTestBinding(api);
      addTearDown(fixture.dispose);
      fixture.entities.upsert(fixture.binding.decodePost(mockPost('po_1')));
      final c = CommentsController(binding: fixture.binding, postId: 'po_1');
      addTearDown(c.dispose);
      await c.load();
      c.reply(c.comments.last);
      c.setDraft('回复');
      expect(await c.publish(), false);
      expect(c.draft, '回复');
      expect(c.replyTo?.id, 'child');
      expect(await c.publish(), true);
      expect(c.draft, '');
      expect(c.expanded, contains('root'));
      expect(fixture.entities.byId('po_1')?.commentCount, 3);
    },
  );
  test('stale load cannot replace newer data; deleted post 404', () async {
    final old = Completer<CdReply>();
    var calls = 0;
    final api = MockCdApi((_, __, ___, ____) {
      calls++;
      if (calls == 1) return old.future;
      if (calls == 2) {
        return CdReply(200, {
          'comments': [comment('new')],
          'commentCount': 1,
        });
      }
      return const CdReply(404, {});
    });
    final fixture = CdTestBinding(api);
    addTearDown(fixture.dispose);
    final c = CommentsController(binding: fixture.binding, postId: 'po_1');
    addTearDown(c.dispose);
    final first = c.load();
    await c.load();
    old.complete(
      CdReply(200, {
        'comments': [comment('old')],
        'commentCount': 1,
      }),
    );
    await first;
    expect(c.comments.single.id, 'new');
    await c.load();
    expect(c.deletedPost, true);
  });
}
