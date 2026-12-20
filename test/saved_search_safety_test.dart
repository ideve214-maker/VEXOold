import 'package:client/core/network/api_client.dart';
import 'package:client/core/network/authenticated_client.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/feed/state/post_entities.dart';
import 'package:client/features/safety/data/safety_dto.dart';
import 'package:client/features/safety/data/safety_repository.dart';
import 'package:client/features/safety/state/safety_controller.dart';
import 'package:client/features/saved/data/saved_dto.dart';
import 'package:client/features/saved/data/saved_repository.dart';
import 'package:client/features/saved/state/saved_controller.dart';
import 'package:client/features/search/data/search_dto.dart';
import 'package:client/features/search/data/search_repository.dart';
import 'package:client/features/search/state/search_controller.dart';
import 'package:flutter_test/flutter_test.dart';

import 'feed_fakes.dart';

// fixtures 说明：mock 按旧源码字段手工构造（14_saved / 23_notif+50_sheets
// 搜索 / 25_safety / 17_acct），非生产真实响应，不含真实 token/私聊内容。

AuthenticatedClient clientWith(FakeTransport transport) => AuthenticatedClient(
  transport.call,
  AuthSessionBinding(bearerOf: () => 'test-token'),
  sleeper: (_) async {},
);

Map<String, dynamic> savedItemJson(int n) => {
  'id': 's$n',
  'kind': 'post',
  'target': 'p$n',
  'title': '作者$n',
  'excerpt': '摘要$n',
  'createdAt': 1700000000000 + n,
};

void main() {
  group('SavedController 收藏分页/取消', () {
    test('本地分页：loadMore 扩窗口不发请求', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'items': [for (var i = 0; i < 45; i++) savedItemJson(i)],
          'count': 45,
          'limit': 200,
          'plan': 'vip',
        }),
      ]);
      final saved = SavedController(
        accountId: '1',
        repository: HttpSavedRepository(clientWith(transport)),
        pageSize: 20,
      );
      expect(await saved.load(), isTrue);
      expect(saved.visibleItems.length, 20);
      expect(saved.hasMore, isTrue);
      expect(saved.plan, 'vip');
      await saved.loadMore();
      expect(saved.visibleItems.length, 40);
      await saved.loadMore();
      expect(saved.visibleItems.length, 45);
      expect(saved.hasMore, isFalse);
      expect(transport.calls.length, 1);
    });

    test('取消收藏乐观移除，失败回滚原位置', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'items': [savedItemJson(1), savedItemJson(2), savedItemJson(3)],
          'count': 3,
          'limit': 20,
        }),
        const ApiReply(500, {
          'error': {'code': 'BOOM'},
        }),
        ApiReply(200, {
          'removed': savedItemJson(2),
          'count': 2,
          'bookmarkCount': 7,
        }),
      ]);
      final entities = PostEntities('1');
      entities.upsert(
        PostDto.fromJson({
          'id': 'p2',
          'author': {'id': 2, 'displayName': '别人'},
          'text': '帖子',
          'bookmarkCount': 8,
        }).copyWith(savedByMe: true),
      );
      final saved = SavedController(
        accountId: '1',
        repository: HttpSavedRepository(clientWith(transport)),
        postEntities: entities,
      );
      await saved.load();
      final item2 = saved.items[1];
      expect(await saved.unsave(item2), isFalse);
      expect(saved.items.map((i) => i.id), ['s1', 's2', 's3']);
      expect(saved.count, 3);
      expect(entities.byId('p2')!.savedByMe, isTrue);
      expect(await saved.unsave(item2), isTrue);
      expect(saved.items.map((i) => i.id), ['s1', 's3']);
      expect(saved.count, 2);
      expect(entities.byId('p2')!.savedByMe, isFalse);
      expect(entities.byId('p2')!.bookmarkCount, 7);
      expect(transport.calls[1].path, '/api/me/saved/remove');
      expect((transport.calls[1].body as Map)['id'], 's2');
    });

    test('新增收藏插头部、已存在不重复；excerpt 截 200', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'item': savedItemJson(9),
          'existed': false,
          'count': 1,
          'limit': 20,
          'bookmarkCount': 3,
        }),
      ]);
      final saved = SavedController(
        accountId: '1',
        repository: HttpSavedRepository(clientWith(transport)),
      );
      expect(
        await saved.save(
          kind: 'post',
          target: 'p9',
          title: '作者9',
          excerpt: 'x' * 300,
        ),
        isTrue,
      );
      expect(saved.items.single.id, 's9');
      expect(saved.isSaved('post', 'p9'), isTrue);
      expect(await saved.save(kind: 'post', target: 'p9'), isTrue);
      expect(transport.calls.length, 1);
      expect(
        ((transport.calls.single.body as Map)['excerpt'] as String).length,
        200,
      );
    });

    test('账号隔离：两实例收藏不串', () async {
      final t1 = FakeTransport([
        ApiReply(200, {
          'items': [savedItemJson(1)],
          'count': 1,
          'limit': 20,
        }),
      ]);
      final a = SavedController(
        accountId: '1',
        repository: HttpSavedRepository(clientWith(t1)),
      );
      final b = SavedController(
        accountId: '9',
        repository: HttpSavedRepository(clientWith(FakeTransport([]))),
      );
      await a.load();
      expect(a.items.length, 1);
      expect(b.items, isEmpty);
    });
  });

  group('Search 分类与私聊隔离', () {
    test('结果分用户/帖子/社区，messages 类别被丢弃', () async {
      final transport = FakeTransport([
        const ApiReply(200, {
          'users': [
            {'id': 2, 'displayName': '别人', 'username': 'other', 'vip': true},
          ],
          'posts': [
            {
              'id': 'p1',
              'author': {'id': 2, 'displayName': '别人'},
              'text': '帖子内容',
            },
          ],
          'communities': [
            {'id': 'c1', 'name': '小组', 'description': '介绍'},
          ],
          // 旧回包的私聊消息结果：不得解析暴露。
          'messages': [
            {'conversationId': 'dm1', 'text': '私聊片段不应出现'},
          ],
        }),
      ]);
      final repo = HttpSearchRepository(clientWith(transport));
      final results = await repo.search('关键词');
      expect(results.users.single.displayLabel, '别人');
      expect(results.posts.single.id, 'p1');
      expect(results.communities.single.name, '小组');
      expect(results.total, 3);
      expect(results.countOf(SearchCategory.users), 1);
      expect(transport.calls.single.path, '/api/search');
      expect(transport.calls.single.query, {'q': '关键词'});
    });

    test('空查询不发请求；旧回包被代次丢弃', () async {
      final transport = FakeTransport([
        const ApiReply(200, {
          'users': [
            {'id': 2, 'displayName': '新结果'},
          ],
        }),
      ]);
      final search = SearchController(
        accountId: '1',
        repository: HttpSearchRepository(clientWith(transport)),
        debounce: Duration.zero,
      );
      search.onQueryChanged('   ');
      expect(search.results, isNull);
      expect(transport.calls, isEmpty);
      expect(await search.searchNow('新'), isTrue);
      expect(search.results!.users.single.displayLabel, '新结果');
      search.clear();
      expect(search.results, isNull);
      expect(search.query, '');
    });

    test('搜索失败保留上次结果', () async {
      final transport = FakeTransport([
        const ApiReply(200, {
          'users': [
            {'id': 2, 'displayName': '别人'},
          ],
        }),
        const ApiReply(500, {
          'error': {'code': 'BOOM'},
        }),
      ]);
      final search = SearchController(
        accountId: '1',
        repository: HttpSearchRepository(clientWith(transport)),
        debounce: Duration.zero,
      );
      await search.searchNow('a');
      expect(await search.searchNow('b'), isFalse);
      expect(search.results!.users.single.displayLabel, '别人');
      expect(search.error, isNotNull);
    });
  });

  group('Safety 举报/隐私/会话', () {
    test('举报 body 不含私聊明文字段，messageIds 截 10', () async {
      final transport = FakeTransport([const ApiReply(200, {})]);
      final repo = HttpSafetyRepository(clientWith(transport));
      await repo.submitReport(
        ReportInput(
          targetType: 'conversation',
          targetId: 'dm1',
          reason: ReportReason.harassment,
          detail: '说明',
          targetUserId: '2',
          conversationId: 'dm1',
          messageIds: [for (var i = 0; i < 15; i++) 'm$i'],
        ),
      );
      final body = transport.calls.single.body as Map;
      expect(body.containsKey('messageCopies'), isFalse);
      expect((body['messageIds'] as List).length, 10);
      expect(body['reason'], '骚扰辱骂');
      expect(body['targetUserId'], 2);
      expect((body['context'] as Map)['conversationId'], 'dm1');
    });

    test('申诉 body 校验 4–4000 字', () async {
      final transport = FakeTransport([const ApiReply(200, {})]);
      final repo = HttpSafetyRepository(clientWith(transport));
      await expectLater(
        repo.submitAppeal(
          const AppealInput(kind: 'community', related: 'c1', body: '太短'),
        ),
        throwsA(isA<ApiFailure>()),
      );
      await repo.submitAppeal(
        const AppealInput(
          kind: 'community',
          related: 'c1',
          communityId: 'c1',
          body: '这是申诉理由',
        ),
      );
      expect(transport.calls.single.path, '/api/appeals');
    });

    test('隐私乐观更新失败回滚；默认值照 PRIV_DEF', () async {
      final transport = FakeTransport([
        const ApiReply(200, {
          'privacy': {'profileVisibility': 'friends', 'searchable': false},
        }),
        const ApiReply(500, {
          'error': {'code': 'BOOM'},
        }),
      ]);
      final safety = SafetyController(
        accountId: '1',
        repository: HttpSafetyRepository(clientWith(transport)),
      );
      expect(await safety.loadPrivacy(), isTrue);
      expect(safety.privacy!.profileVisibility, 'friends');
      expect(safety.privacy!.searchable, isFalse);
      expect(safety.privacy!.showBirthday, isTrue);
      expect(
        await safety.updatePrivacy(
          safety.privacy!.copyWith(profileVisibility: 'private'),
        ),
        isFalse,
      );
      expect(safety.privacy!.profileVisibility, 'friends');
    });

    test('会话撤销：当前设备拒绝，其他单条移除', () async {
      final transport = FakeTransport([
        const ApiReply(200, {
          'sessions': [
            {'id': 's1', 'device': '本机', 'current': true},
            {'id': 's2', 'device': '旧手机', 'ip': '1.2.3.4'},
          ],
        }),
        const ApiReply(200, {}),
        const ApiReply(200, {'revoked': 0}),
      ]);
      final safety = SafetyController(
        accountId: '1',
        repository: HttpSafetyRepository(clientWith(transport)),
      );
      await safety.loadSessions();
      expect(safety.otherSessionCount, 1);
      expect(await safety.revokeSession('s1'), isFalse);
      expect(await safety.revokeSession('s2'), isTrue);
      expect(safety.sessions.single.id, 's1');
      expect(transport.calls[1].path, '/api/me/sessions/revoke');
      expect(await safety.revokeOtherSessions(), isTrue);
      expect(transport.calls[2].path, '/api/me/sessions/revoke-others');
    });

    test('改密规则与注销/导出路径', () async {
      expect(isValidPassword('abc12345'), isTrue);
      expect(isValidPassword('abcdefgh'), isFalse);
      expect(isValidPassword('12345678'), isFalse);
      expect(isValidPassword('a1'), isFalse);
      final transport = FakeTransport([
        const ApiReply(200, {}), // password
        const ApiReply(200, {'sessions': []}), // reload sessions
        const ApiReply(200, {
          'export': {'profile': {}},
        }),
        const ApiReply(200, {}), // delete
      ]);
      final safety = SafetyController(
        accountId: '1',
        repository: HttpSafetyRepository(clientWith(transport)),
      );
      expect(await safety.changePassword('old12345', 'weak'), isFalse);
      expect(await safety.changePassword('old12345', 'new12345'), isTrue);
      expect((await safety.exportData())!.containsKey('profile'), isTrue);
      expect(await safety.deleteAccount('new12345'), isTrue);
      expect(transport.calls.map((c) => c.path), [
        '/api/me/password',
        '/api/me/sessions',
        '/api/me/export',
        '/api/me/delete',
      ]);
      final deleteBody = transport.calls.last.body as Map;
      expect(deleteBody['confirm'], isTrue);
      // 密码不进 URL query。
      expect(transport.calls.every((c) => c.query.isEmpty), isTrue);
    });

    test('SavedItem 解析与 plan/limit', () {
      final result = SavedListResult.fromJson({
        'items': [savedItemJson(1)],
        'count': 1,
        'limit': 20,
        'plan': 'basic',
      });
      expect(result.items.single.isPost, isTrue);
      expect(result.limit, 20);
    });
  });
}
