import 'dart:async';

import 'package:client/core/data/app_database.dart';
import 'package:client/core/network/api_client.dart';
import 'package:client/core/scroll/scroll_snapshot.dart';
import 'package:client/features/feed/data/feed_response.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/feed/data/post_repository.dart';
import 'package:client/features/feed/state/feed_controller.dart';
import 'package:client/features/feed/state/feed_mix.dart';
import 'package:client/features/feed/state/feed_signal_queue.dart';
import 'package:client/features/feed/state/post_entities.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

PostDto post(String id, {String? repostOf, bool story = false}) => PostDto(
  id: id,
  author: const AuthorDto(id: '7', displayName: '小满'),
  text: '帖子$id',
  kind: story ? 'story' : null,
  mood: story ? '__nova_story__' : null,
  repostOf: repostOf == null ? null : RepostRef(id: repostOf),
);

FeedResponse page(
  List<PostDto> posts, {
  String? cursor,
  List<AdDto> ads = const [],
  int adEvery = 5,
  List<PostDto> boosts = const [],
  List<int> boostSlots = const [2, 7],
}) => FeedResponse(
  posts: posts,
  nextCursor: cursor,
  ads: ads,
  adEvery: adEvery,
  boosts: boosts,
  boostSlots: boostSlots,
);

/// 脚本化假仓储：按调用顺序返回预置结果（FeedResponse / Exception / Future）。
class FakeFeedRepository implements FeedRepository {
  FakeFeedRepository(this.script);
  final List<Object> script;
  final List<({FeedSegment segment, String? cursor})> calls = [];

  @override
  Future<FeedResponse> fetchFeed(
    FeedSegment segment, {
    String? cursor,
    CancelToken? cancel,
  }) async {
    calls.add((segment: segment, cursor: cursor));
    final next = script.removeAt(0);
    if (next is Exception) throw next;
    if (next is Future<FeedResponse>) return next;
    return next as FeedResponse;
  }
}

FeedController makeController(
  FakeFeedRepository repo, {
  AppDatabase? db,
  String accountId = '7',
}) {
  return FeedController(
    repository: repo,
    entities: PostEntities(accountId),
    database: db,
    accountId: accountId,
  );
}

void main() {
  group('FeedController 分页', () {
    test('首屏+翻页追加去重，故事不进列表，hasMore 跟游标', () async {
      final repo = FakeFeedRepository([
        page([post('1'), post('2', story: true), post('3')], cursor: 'c1'),
        page([post('3'), post('4'), post('5')]),
      ]);
      final c = makeController(repo);
      await c.loadInitial(FeedSegment.recommend);
      var s = c.stateOf(FeedSegment.recommend);
      expect(s.postIds, ['1', '3']);
      expect(s.hasMore, isTrue);
      await c.loadMore(FeedSegment.recommend);
      s = c.stateOf(FeedSegment.recommend);
      expect(s.postIds, ['1', '3', '4', '5']);
      expect(s.hasMore, isFalse);
      expect(repo.calls[1].cursor, 'c1');
    });

    test('同原帖转帖跨页只留第一条', () async {
      final repo = FakeFeedRepository([
        page([post('10', repostOf: '99'), post('11')], cursor: 'c1'),
        page([post('12', repostOf: '99'), post('13')]),
      ]);
      final c = makeController(repo);
      await c.loadInitial(FeedSegment.recommend);
      await c.loadMore(FeedSegment.recommend);
      expect(c.stateOf(FeedSegment.recommend).postIds, ['10', '11', '13']);
    });

    test('并发 loadMore 同游标只发一次', () async {
      final completer = Completer<FeedResponse>();
      final repo = FakeFeedRepository([
        page([post('1')], cursor: 'c1'),
        completer.future,
      ]);
      final c = makeController(repo);
      await c.loadInitial(FeedSegment.recommend);
      final f1 = c.loadMore(FeedSegment.recommend);
      final f2 = c.loadMore(FeedSegment.recommend);
      completer.complete(page([post('2')]));
      await Future.wait([f1, f2]);
      expect(repo.calls.length, 2);
      expect(c.stateOf(FeedSegment.recommend).postIds, ['1', '2']);
    });

    test('四档独立：切分段不串，旧回包丢弃', () async {
      final slow = Completer<FeedResponse>();
      final repo = FakeFeedRepository([
        slow.future, // recommend 首屏慢
        page([post('20')]), // latest 首屏
        page([post('30')]), // recommend 刷新（接管）
      ]);
      final c = makeController(repo);
      final fRec = c.loadInitial(FeedSegment.recommend);
      await c.loadInitial(FeedSegment.latest);
      expect(c.stateOf(FeedSegment.latest).postIds, ['20']);
      // recommend 首屏还在飞时刷新：复用在飞请求，不重复发。
      final fRefresh = c.refresh(FeedSegment.recommend);
      slow.complete(page([post('10')]));
      await Future.wait([fRec, fRefresh]);
      expect(c.stateOf(FeedSegment.recommend).postIds, ['10']);
      expect(repo.calls.length, 2);
    });

    test('刷新错误不清空已有列表', () async {
      final repo = FakeFeedRepository([
        page([post('1'), post('2')], cursor: 'c1'),
        const ApiFailure(503, 'HTTP_503'),
      ]);
      final c = makeController(repo);
      await c.loadInitial(FeedSegment.recommend);
      await c.refresh(FeedSegment.recommend);
      final s = c.stateOf(FeedSegment.recommend);
      expect(s.postIds, ['1', '2']);
      expect(s.error, 'HTTP_503');
      expect(s.loading, isFalse);
    });

    test('下滑时刷新缓冲 pending，applyPending 才换上', () async {
      final repo = FakeFeedRepository([
        page([post('1'), post('2')]),
        page([post('9'), post('1'), post('2')]),
      ]);
      final c = makeController(repo);
      await c.loadInitial(FeedSegment.recommend);
      await c.refresh(FeedSegment.recommend, deferIfScrolled: true);
      var s = c.stateOf(FeedSegment.recommend);
      expect(s.postIds, ['1', '2']);
      expect(s.pendingPostIds, ['9', '1', '2']);
      c.applyPending(FeedSegment.recommend);
      s = c.stateOf(FeedSegment.recommend);
      expect(s.postIds, ['9', '1', '2']);
      expect(s.hasPending, isFalse);
    });

    test('removePostEverywhere 只删目标，其余顺序不变', () async {
      final repo = FakeFeedRepository([
        page([post('1'), post('2'), post('3')]),
      ]);
      final c = makeController(repo);
      await c.loadInitial(FeedSegment.recommend);
      c.removePostEverywhere('2');
      expect(c.stateOf(FeedSegment.recommend).postIds, ['1', '3']);
    });
  });

  group('feed_mix 混排', () {
    test('广告每5条插一条，推流挪位标 boosted 且不计数', () {
      final posts = {for (var i = 1; i <= 10; i++) '$i': post('$i')};
      final items = mixFeed(
        segment: FeedSegment.recommend,
        postIds: [for (var i = 1; i <= 10; i++) '$i'],
        postById: (id) => posts[id],
        ads: const [
          AdDto(id: 'ad1', raw: {'id': 'ad1'}),
          AdDto(id: 'ad2', raw: {'id': 'ad2'}),
        ],
        adEvery: 5,
        boosts: [post('3')],
        boostSlots: const [2, 7],
      );
      final keys = items.map((e) => e.key).toList();
      // 推流帖 3 挪到 index2；普通帖计数不含它：第5条普通帖(6)后插 ad1，
      // 第10条普通帖不存在（共9条普通）故只有一条广告。
      expect(keys, [
        'post:1',
        'post:2',
        'post:3',
        'post:4',
        'post:5',
        'post:6',
        'ad:ad1:0',
        'post:7',
        'post:8',
        'post:9',
        'post:10',
      ]);
      final boosted = items.whereType<PostFeedItem>().firstWhere(
        (e) => e.postId == '3',
      );
      expect(boosted.boosted, isTrue);
    });

    test('帖子不够一轮时末尾放一条广告；热门档不插广告', () {
      final posts = {'1': post('1'), '2': post('2')};
      final items = mixFeed(
        segment: FeedSegment.latest,
        postIds: const ['1', '2'],
        postById: (id) => posts[id],
        ads: const [
          AdDto(id: 'ad1', raw: {'id': 'ad1'}),
        ],
        adEvery: 5,
      );
      expect(items.map((e) => e.key), ['post:1', 'post:2', 'ad:ad1:0']);

      final topicItems = mixFeed(
        segment: FeedSegment.topic,
        postIds: const ['1', '2'],
        postById: (id) => posts[id],
        ads: const [
          AdDto(id: 'ad1', raw: {'id': 'ad1'}),
        ],
        adEvery: 1,
      );
      expect(topicItems.map((e) => e.key), ['post:1', 'post:2']);
    });

    test('推流新帖按 slots 插入，重复 boost 不重复出现', () {
      final posts = {for (var i = 1; i <= 8; i++) '$i': post('$i')};
      posts['99'] = post('99');
      final items = mixFeed(
        segment: FeedSegment.recommend,
        postIds: [for (var i = 1; i <= 8; i++) '$i'],
        postById: (id) => posts[id],
        boosts: [post('99'), post('99')],
        boostSlots: const [2, 7],
      );
      final ids = items.whereType<PostFeedItem>().map((e) => e.postId).toList();
      expect(ids, ['1', '2', '99', '3', '4', '5', '6', '7', '8']);
    });
  });

  group('AppDatabase 账号隔离与事务', () {
    test('A/B 账号数据不串', () async {
      final db = InMemoryAppDatabase();
      await db.upsertPosts('A', [post('1')]);
      await db.writeFeedPage('A', FeedSegment.recommend, ['1'], cursor: 'ca');
      await db.saveDraft('A', 'compose', {'text': 'A的草稿'});
      expect(await db.postById('B', '1'), isNull);
      expect(await db.feedPostIds('B', FeedSegment.recommend), isEmpty);
      expect(await db.loadDraft('B', 'compose'), isNull);
      expect((await db.postById('A', '1'))!.text, '帖子1');
      expect(await db.feedCursor('A', FeedSegment.recommend), 'ca');
    });

    test('事务中断不留半页', () async {
      final db = InMemoryAppDatabase();
      await db.writeFeedPage('A', FeedSegment.recommend, ['1'], cursor: 'c0');
      await expectLater(
        db.transaction((tx) async {
          await tx.upsertPosts('A', [post('2')]);
          await tx.writeFeedPage('A', FeedSegment.recommend, [
            '2',
          ], cursor: 'c1');
          throw StateError('模拟中断');
        }),
        throwsStateError,
      );
      expect(await db.feedPostIds('A', FeedSegment.recommend), ['1']);
      expect(await db.feedCursor('A', FeedSegment.recommend), 'c0');
      expect(await db.postById('A', '2'), isNull);
    });

    test('离线恢复：控制器从库打开原分段', () async {
      final db = InMemoryAppDatabase();
      final repo = FakeFeedRepository([
        page([post('1'), post('2')], cursor: 'c1'),
      ]);
      final c1 = makeController(repo, db: db);
      await c1.loadInitial(FeedSegment.recommend);

      final c2 = makeController(FakeFeedRepository([]), db: db);
      await c2.loadCached(FeedSegment.recommend);
      final s = c2.stateOf(FeedSegment.recommend);
      expect(s.postIds, ['1', '2']);
      expect(s.cursor, 'c1');
      expect(s.initialized, isTrue);
    });

    test('信号队列入队/确认按账号隔离', () async {
      final db = InMemoryAppDatabase();
      await db.enqueueSignals('A', [
        {'postId': 1, 'dwellMs': 600, 'action': 'view', 'at': 1},
        {'postId': 2, 'dwellMs': 0, 'action': 'like', 'at': 2},
      ]);
      expect(await db.signalCount('A'), 2);
      expect(await db.signalCount('B'), 0);
      await db.ackSignals('A', 1);
      final rest = await db.peekSignals('A');
      expect(rest.single['action'], 'like');
    });
  });

  group('scroll_snapshot', () {
    const snap = ScrollSnapshot(
      accountId: '7',
      route: '/home',
      segment: 'recommend',
      anchorPostId: '37',
      anchorOffset: -18,
      neighborBeforeId: '36',
      neighborAfterId: '38',
      savedAtMs: 1,
    );

    test('anchor 在列表中原样恢复偏移', () {
      final r = resolveAnchor(snap, ['36', '37', '38'])!;
      expect(r.postId, '37');
      expect(r.offset, -18);
      expect(r.usedFallback, isFalse);
    });

    test('anchor 丢失走下邻居，再走上邻居，再走首条', () {
      expect(resolveAnchor(snap, ['36', '38'])!.postId, '38');
      expect(resolveAnchor(snap, ['36', '40'])!.postId, '36');
      final first = resolveAnchor(snap, ['50', '51'])!;
      expect(first.postId, '50');
      expect(first.usedFallback, isTrue);
      expect(resolveAnchor(snap, const []), isNull);
    });

    test('存取往返且账号不符不用', () async {
      final store = ScrollSnapshotStore(InMemoryAppDatabase());
      await store.save(snap);
      final loaded = await store.load('7', '/home', 'recommend');
      expect(loaded, snap);
      expect(await store.load('8', '/home', 'recommend'), isNull);
    });
  });

  group('FeedSignalQueue', () {
    test('可见≥50%停留≥500ms才上报，滚出停止计时', () async {
      var now = DateTime.fromMillisecondsSinceEpoch(100000);
      final sent = <List<Map<String, dynamic>>>[];
      final q = FeedSignalQueue(
        sender: (events) async {
          sent.add(events);
          return 200;
        },
        clock: () => now,
      );
      q.onVisibility('101', 0.6);
      now = now.add(const Duration(milliseconds: 400));
      q.onVisibility('101', 0.2); // 滚出，累计 400ms 不达标
      await q.flush();
      expect(sent, isEmpty);

      q.onVisibility('101', 0.9);
      now = now.add(const Duration(milliseconds: 300));
      await q.flush(); // 累计 700ms 达标
      expect(sent.single.single['postId'], 101);
      expect(sent.single.single['dwellMs'], 700);
      expect(sent.single.single['action'], 'view');
    });

    test('本地帖 id 不上报，动作信号直达', () async {
      final sent = <List<Map<String, dynamic>>>[];
      final q = FeedSignalQueue(
        sender: (e) async {
          sent.add(e);
          return 200;
        },
      );
      q.recordAction('tmp-1', 'like');
      q.recordAction('po_abc', 'like');
      await q.flush();
      expect(sent.single.single['postId'], 'po_abc');
    });

    test('429 暂停 90s 后可重发，批次≤100', () async {
      var now = DateTime.fromMillisecondsSinceEpoch(0);
      var calls = 0;
      final batchSizes = <int>[];
      final q = FeedSignalQueue(
        sender: (events) async {
          calls++;
          batchSizes.add(events.length);
          return calls == 1 ? 429 : 200;
        },
        clock: () => now,
      );
      for (var i = 0; i < 150; i++) {
        q.recordAction('${1000 + i}', 'view');
      }
      await q.flush();
      expect(calls, 1);
      expect(batchSizes, [100]);
      expect(q.pendingCount, 150); // 整批回队
      now = now.add(const Duration(seconds: 60));
      await q.flush();
      expect(calls, 1); // 还在暂停期
      now = now.add(const Duration(seconds: 31));
      await q.flush();
      expect(batchSizes, [100, 100, 50]);
      expect(q.pendingCount, 0);
    });

    test('404 永久停用并清队列', () async {
      final q = FeedSignalQueue(sender: (_) async => 404);
      q.recordAction('101', 'like');
      await q.flush();
      expect(q.disabled, isTrue);
      expect(q.pendingCount, 0);
      q.recordAction('102', 'like');
      expect(q.pendingCount, 0);
    });
  });
}
