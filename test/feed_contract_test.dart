import 'package:client/core/network/api_client.dart';
import 'package:client/core/network/authenticated_client.dart';
import 'package:client/features/feed/data/feed_response.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/feed/data/post_repository.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

import 'feed_fakes.dart';

AuthenticatedClient clientWith(
  FakeTransport fake, {
  String? token = 'test-token',
  AuthSessionBinding? binding,
}) {
  return AuthenticatedClient(
    fake.call,
    binding ?? AuthSessionBinding(bearerOf: () => token),
    sleeper: (_) async {},
  );
}

void main() {
  group('PostDto 契约（源码契约 mock）', () {
    test('普通帖字段完整解析，数字 id 转字符串', () {
      final post = PostDto.fromJson(fixturePost('normal'));
      expect(post.id, '101');
      expect(post.author.id, '7');
      expect(post.author.displayName, '小满');
      expect(post.author.vip, isTrue);
      expect(post.author.avatarImage, '/api/media/9/preview');
      expect(post.createdAtMs, 1766188800000);
      expect(post.reactions, [3, 1, 2, 0, 0, 5]);
      expect(post.myReaction, 5);
      expect(post.edited, isTrue);
      expect(post.commentCount, 4);
      expect(post.viewCount, 128);
      expect(post.bookmarkCount, 6);
      expect(post.isStory, isFalse);
    });

    test('外部作者头像优先级与来源字段', () {
      final post = PostDto.fromJson(fixturePost('externalAuthor'));
      expect(post.author.isExternal, isTrue);
      // avatar.path 优先于 avatarUrl（rememberAuthor 顺序）。
      expect(post.author.avatarImage, '/api/import/avatar?u=hn42');
      expect(post.author.avatarFallback, 'H');
      expect(post.source, 'hn');
      expect(post.sourceName, 'Hacker News');
      expect(post.sourceLabel, '来自 hn');
      expect(post.createdAtMs, isNotNull);
    });

    test('AI 内部账号：无角标字段，保留官方内部账号标签', () {
      final post = PostDto.fromJson(fixturePost('internalAuthor'));
      expect(post.author.ai, isTrue);
      expect(post.author.isInternal, isTrue);
      expect(post.author.officialInternalLabel, '官方内部账号');
      expect(post.createdAtMs, 1766188800000); // 数字字符串时间
    });

    test('转帖三形态：只有 ID 未加载 / 已删除 / 内嵌全文', () {
      final idOnly = PostDto.fromJson(fixturePost('repostIdOnly'));
      expect(idOnly.repostOf!.id, '101');
      expect(idOnly.repostOf!.deleted, isFalse);
      expect(idOnly.repostOf!.isLoaded, isFalse);

      final deleted = PostDto.fromJson(fixturePost('repostDeleted'));
      expect(deleted.repostOf!.deleted, isTrue);

      final embedded = PostDto.fromJson(fixturePost('repostEmbedded'));
      expect(embedded.repostOf!.isLoaded, isTrue);
      expect(embedded.repostOf!.embedded!.text, '今天店里上新');
    });

    test('缺字段走旧版缺省，不编造', () {
      final post = PostDto.fromJson(fixturePost('minimal'));
      expect(post.reactions, [0, 0, 0, 0, 0, 0]);
      expect(post.myReaction, -1);
      expect(post.audience, 'public');
      expect(post.commentCount, isNull);
      expect(post.author.avatarImage, 'https://example.invalid/b.png');
      expect(post.author.avatarLetter, '用');
      expect(post.author.avatarColor, '#3A3F46');
    });

    test('toJson/fromStoredJson 往返含本地收藏状态', () {
      final post = PostDto.fromJson(
        fixturePost('normal'),
      ).copyWith(savedByMe: true);
      final restored = PostDto.fromStoredJson(post.toJson());
      expect(restored.id, post.id);
      expect(restored.savedByMe, isTrue);
      expect(restored.reactions, post.reactions);
      expect(restored.author, post.author);
    });
  });

  group('FeedResponse 缺省', () {
    test('完整首屏解析', () {
      final feed = loadFixture('feed_contract.json');
      final resp = FeedResponse.fromJson(
        Map<String, dynamic>.from(feed['firstPage'] as Map),
      );
      expect(resp.posts.length, 2);
      expect(resp.posts[1].isStory, isTrue);
      expect(resp.nextCursor, 'cur_abc');
      expect(resp.hasMore, isTrue);
      expect(resp.ads.single.advertiser, '示例商家');
      expect(resp.adEvery, 5);
      expect(resp.boosts.single.id, '3');
      expect(resp.boostSlots, [2, 7]);
    });

    test('缺扩展字段保持源码默认，游标不自行计算', () {
      final resp = FeedResponse.fromJson(const {'posts': []});
      expect(resp.nextCursor, isNull);
      expect(resp.hasMore, isFalse);
      expect(resp.ads, isEmpty);
      expect(resp.adEvery, 5);
      expect(resp.boosts, isEmpty);
      expect(resp.boostSlots, [2, 7]);
    });
  });

  group('PostRepository 请求快照', () {
    test('首屏 limit=50 feed=rec，翻页 limit=20 带 cursor', () async {
      final fake = FakeTransport([
        const ApiReply(200, {'posts': [], 'nextCursor': 'c1'}),
        const ApiReply(200, {'posts': []}),
      ]);
      final repo = PostRepository(clientWith(fake));
      await repo.fetchFeed(FeedSegment.recommend);
      await repo.fetchFeed(FeedSegment.recommend, cursor: 'c1');
      expect(fake.calls[0].path, '/api/posts');
      expect(fake.calls[0].query, {'limit': 50, 'feed': 'rec'});
      expect(fake.calls[1].query, {'limit': 20, 'feed': 'rec', 'cursor': 'c1'});
      // token 只进 bearer，不进 query。
      expect(fake.calls[0].bearer, 'test-token');
      expect(fake.calls[0].query.keys, isNot(contains('token')));
    });

    test('四档 feed 参数顺序与取值', () async {
      expect(FeedSegment.values.map((s) => s.queryValue), [
        'rec',
        'time',
        'follow',
        'topic',
      ]);
      final fake = FakeTransport([
        const ApiReply(200, {'posts': []}),
      ]);
      final repo = PostRepository(clientWith(fake));
      await repo.fetchFeed(FeedSegment.following);
      expect(fake.calls.single.query['feed'], 'follow');
    });

    test('热门话题：精选非空用精选，空则回退 topic', () async {
      final feed = loadFixture('feed_contract.json');
      final hot = Map<String, dynamic>.from(feed['hotPage'] as Map);
      final fake1 = FakeTransport([ApiReply(200, hot)]);
      final resp1 = await PostRepository(
        clientWith(fake1),
      ).fetchFeed(FeedSegment.topic);
      expect(resp1.hotMode, isTrue);
      expect(resp1.posts.single.id, '50');
      expect(resp1.nextCursor, isNull);
      expect(fake1.calls.single.path, '/api/hot-posts');
      expect(fake1.calls.single.query, {'limit': 20});

      final fake2 = FakeTransport([
        const ApiReply(200, {'posts': []}),
        const ApiReply(200, {'posts': [], 'nextCursor': 'tc'}),
      ]);
      final resp2 = await PostRepository(
        clientWith(fake2),
      ).fetchFeed(FeedSegment.topic);
      expect(resp2.hotMode, isFalse);
      expect(resp2.nextCursor, 'tc');
      expect(fake2.calls[1].path, '/api/posts');
      expect(fake2.calls[1].query['feed'], 'topic');
    });

    test('热门接口失败回退，不阻断', () async {
      final fake = FakeTransport([
        const ApiReply(503, {}),
        const ApiReply(503, {}),
        const ApiReply(503, {}), // GET 有界重试耗尽后仍回退
        const ApiReply(200, {'posts': []}),
      ]);
      final resp = await PostRepository(
        clientWith(fake),
      ).fetchFeed(FeedSegment.topic);
      expect(resp.hotMode, isFalse);
      expect(fake.calls.last.path, '/api/posts');
    });

    test('非 200 抛 ApiFailure 带状态与错误码', () async {
      final fake = FakeTransport([
        const ApiReply(404, {
          'error': {'code': 'POST_GONE'},
        }),
      ]);
      final repo = PostRepository(clientWith(fake));
      await expectLater(
        repo.fetchPost('101'),
        throwsA(
          isA<ApiFailure>()
              .having((e) => e.status, 'status', 404)
              .having((e) => e.code, 'code', 'POST_GONE'),
        ),
      );
    });
  });

  group('AuthenticatedClient', () {
    test('无 token 直接 401 NO_SESSION，不发请求', () async {
      final fake = FakeTransport([]);
      final client = clientWith(fake, token: null);
      await expectLater(
        client.get('/api/posts'),
        throwsA(isA<ApiFailure>().having((e) => e.code, 'code', 'NO_SESSION')),
      );
      expect(fake.calls, isEmpty);
    });

    test('token 进 query 被拒绝', () async {
      final client = clientWith(FakeTransport([]));
      await expectLater(
        client.get('/api/posts', query: {'token': 'x'}),
        throwsArgumentError,
      );
    });

    test('GET 503 有界重试后成功，POST 不重试', () async {
      final fake = FakeTransport([
        const ApiReply(503, {}),
        const ApiReply(200, {'posts': []}),
        const ApiReply(503, {}),
      ]);
      final client = clientWith(fake);
      final reply = await client.get('/api/posts');
      expect(reply.ok, isTrue);
      expect(fake.calls.length, 2);
      final post = await client.post('/api/posts/1/react', body: {'index': 0});
      expect(post.status, 503);
      expect(fake.calls.length, 3);
    });

    test('401/403 原样返回供上层区分', () async {
      final fake = FakeTransport([
        const ApiReply(401, {}),
        const ApiReply(403, {}),
      ]);
      final client = clientWith(fake);
      expect((await client.get('/api/posts')).status, 401);
      expect((await client.get('/api/posts')).status, 403);
    });

    test('账号代次变化后旧响应丢弃', () async {
      final binding = AuthSessionBinding(bearerOf: () => 'test-token');
      late AuthenticatedClient client;
      final fake = FakeTransport([]);
      // 传输中途换号：bump 后返回，客户端应抛 StaleSessionException。
      Future<ApiReply> transport(
        String method,
        String path, {
        Map<String, Object?> query = const {},
        Object? body,
        String? bearer,
        CancelToken? cancel,
      }) async {
        binding.bump();
        return const ApiReply(200, {'posts': []});
      }

      client = AuthenticatedClient(transport, binding, sleeper: (_) async {});
      await expectLater(
        client.get('/api/posts'),
        throwsA(isA<StaleSessionException>()),
      );
      expect(fake.calls, isEmpty);
    });
  });
}
