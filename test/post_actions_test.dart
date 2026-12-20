import 'dart:async';

import 'package:client/core/network/api_client.dart';
import 'package:client/features/feed/data/feed_response.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/feed/data/post_repository.dart';
import 'package:client/features/feed/state/feed_controller.dart';
import 'package:client/features/feed/state/post_actions.dart';
import 'package:client/features/feed/state/post_entities.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

PostDto post(
  String id, {
  List<int> reactions = const [1, 0, 2, 0, 0, 0],
  int myReaction = -1,
  int bookmarkCount = 3,
}) => PostDto(
  id: id,
  author: const AuthorDto(id: '7', displayName: '小满'),
  text: '帖子$id',
  reactions: reactions,
  myReaction: myReaction,
  bookmarkCount: bookmarkCount,
);

class FakeActionRepository implements PostActionRepository {
  Object? reactResult; // record 或 Exception
  Object? saveResult; // int? 或 Exception
  Object? unsaveResult;
  Object? deleteResult;
  Object? editResult;
  int? viewResult;
  final List<String> calls = [];
  Completer<void>? reactGate;

  @override
  Future<({List<int>? reactions, int? myReaction})> react(
    String postId,
    int index,
  ) async {
    calls.add('react:$postId:$index');
    if (reactGate != null) await reactGate!.future;
    final r = reactResult;
    if (r is Exception) throw r;
    return r as ({List<int>? reactions, int? myReaction});
  }

  @override
  Future<int?> savePost(PostDto post) async {
    calls.add('save:${post.id}');
    if (saveResult is Exception) throw saveResult as Exception;
    return saveResult as int?;
  }

  @override
  Future<int?> unsavePost(String postId) async {
    calls.add('unsave:$postId');
    if (unsaveResult is Exception) throw unsaveResult as Exception;
    return unsaveResult as int?;
  }

  @override
  Future<void> deletePost(String postId) async {
    calls.add('delete:$postId');
    if (deleteResult is Exception) throw deleteResult as Exception;
  }

  @override
  Future<PostDto?> editPost(String postId, String text) async {
    calls.add('edit:$postId:$text');
    if (editResult is Exception) throw editResult as Exception;
    return editResult as PostDto?;
  }

  @override
  Future<int?> viewPost(String postId) async {
    calls.add('view:$postId');
    return viewResult;
  }
}

class _StaticFeedRepository implements FeedRepository {
  _StaticFeedRepository(this.response);
  final FeedResponse response;
  @override
  Future<FeedResponse> fetchFeed(
    FeedSegment segment, {
    String? cursor,
    CancelToken? cancel,
  }) async => response;
}

void main() {
  late PostEntities entities;
  late FakeActionRepository repo;
  late PostActions actions;

  setUp(() {
    entities = PostEntities('7');
    repo = FakeActionRepository();
    actions = PostActions(repository: repo, entities: entities);
  });

  group('react', () {
    test('乐观切换，服务器计数覆盖', () async {
      entities.upsert(post('1'));
      repo.reactResult = (reactions: [9, 0, 2, 0, 0, 0], myReaction: 0);
      final ok = await actions.react('1', 0);
      expect(ok, isTrue);
      final p = entities.byId('1')!;
      expect(p.reactions, [9, 0, 2, 0, 0, 0]);
      expect(p.myReaction, 0);
    });

    test('同索引取消、换索引先减旧（回包缺字段保留乐观值）', () async {
      entities.upsert(post('1', myReaction: 0));
      repo.reactResult = (reactions: null, myReaction: null);
      await actions.react('1', 0); // 取消
      var p = entities.byId('1')!;
      expect(p.myReaction, -1);
      expect(p.reactions[0], 0);

      await actions.react('1', 2);
      p = entities.byId('1')!;
      expect(p.myReaction, 2);
      expect(p.reactions[2], 3);

      await actions.react('1', 5); // 换索引
      p = entities.byId('1')!;
      expect(p.myReaction, 5);
      expect(p.reactions[2], 2);
      expect(p.reactions[5], 1);
    });

    test('网络失败回滚快照', () async {
      entities.upsert(post('1', myReaction: 2));
      repo.reactResult = const ApiFailure(0, 'NETWORK');
      final ok = await actions.react('1', 0);
      expect(ok, isFalse);
      final p = entities.byId('1')!;
      expect(p.myReaction, 2);
      expect(p.reactions, [1, 0, 2, 0, 0, 0]);
    });

    test('同帖连续操作串行排队', () async {
      entities.upsert(post('1'));
      repo.reactResult = (reactions: null, myReaction: null);
      repo.reactGate = Completer<void>();
      final f1 = actions.react('1', 0);
      final f2 = actions.react('1', 0);
      await Future<void>.delayed(Duration.zero);
      // 第一个还没完成，第二个不应已发出。
      expect(repo.calls, ['react:1:0']);
      repo.reactGate!.complete();
      await Future.wait([f1, f2]);
      expect(repo.calls, ['react:1:0', 'react:1:0']);
      // 两次同索引 = 点上又取消。
      expect(entities.byId('1')!.myReaction, -1);
    });

    test('非法索引直接拒绝', () async {
      entities.upsert(post('1'));
      expect(await actions.react('1', 6), isFalse);
      expect(repo.calls, isEmpty);
    });
  });

  group('toggleSaved', () {
    test('收藏乐观翻转，服务器 bookmarkCount 覆盖', () async {
      entities.upsert(post('1'));
      repo.saveResult = 10;
      expect(await actions.toggleSaved('1'), isTrue);
      var p = entities.byId('1')!;
      expect(p.savedByMe, isTrue);
      expect(p.bookmarkCount, 10);

      repo.unsaveResult = 9;
      expect(await actions.toggleSaved('1'), isTrue);
      p = entities.byId('1')!;
      expect(p.savedByMe, isFalse);
      expect(p.bookmarkCount, 9);
    });

    test('收藏失败回滚', () async {
      entities.upsert(post('1'));
      repo.saveResult = const ApiFailure(500, 'HTTP_500');
      expect(await actions.toggleSaved('1'), isFalse);
      final p = entities.byId('1')!;
      expect(p.savedByMe, isFalse);
      expect(p.bookmarkCount, 3);
    });

    test('服务器回包刷新不冲掉本地收藏状态', () {
      entities.upsert(post('1').copyWith(savedByMe: true));
      entities.upsert(post('1')); // 服务器版本 savedByMe=false
      expect(entities.byId('1')!.savedByMe, isTrue);
    });
  });

  group('delete / edit / view', () {
    test('删除成功才移除实体与分段，失败保留', () async {
      final feed = FeedController(
        repository: _StaticFeedRepository(
          FeedResponse(posts: [post('1'), post('2'), post('3')]),
        ),
        entities: entities,
        accountId: '7',
      );
      actions = PostActions(
        repository: repo,
        entities: entities,
        feedController: feed,
      );
      await feed.loadInitial(FeedSegment.recommend);

      repo.deleteResult = const ApiFailure(403, 'FORBIDDEN');
      expect(await actions.deletePost('2'), isFalse);
      expect(feed.stateOf(FeedSegment.recommend).postIds, ['1', '2', '3']);
      expect(entities.byId('2'), isNotNull);

      repo.deleteResult = null;
      expect(await actions.deletePost('2'), isTrue);
      expect(feed.stateOf(FeedSegment.recommend).postIds, ['1', '3']);
      expect(entities.byId('2'), isNull);
    });

    test('编辑服务器确认后 patch，失败不动', () async {
      entities.upsert(post('1'));
      repo.editResult = const ApiFailure(500, 'HTTP_500');
      expect(await actions.editPost('1', '新文本'), isFalse);
      expect(entities.byId('1')!.text, '帖子1');

      repo.editResult = null; // 回包无整帖
      expect(await actions.editPost('1', '新文本'), isTrue);
      expect(entities.byId('1')!.text, '新文本');
      expect(entities.byId('1')!.edited, isTrue);
    });

    test('view 同帖只报一次并更新 viewCount', () async {
      entities.upsert(post('1'));
      repo.viewResult = 42;
      await actions.viewPost('1');
      await actions.viewPost('1');
      expect(repo.calls.where((c) => c == 'view:1').length, 1);
      expect(entities.byId('1')!.viewCount, 42);
    });
  });

  group('PostEntities 单条更新', () {
    test('patch 只通知目标 id，列表顺序不变', () {
      entities.upsertAll([post('1'), post('2'), post('3')]);
      var notified1 = 0;
      var notified2 = 0;
      entities.addIdListener('1', () => notified1++);
      entities.addIdListener('2', () => notified2++);
      entities.patch('2', (p) => p.copyWith(text: '改了'));
      expect(notified1, 0);
      expect(notified2, 1);
      expect(entities.all.map((p) => p.id), ['1', '2', '3']);
    });

    test('无变化 upsert 不通知；转帖内嵌一并入库', () {
      var notified = 0;
      entities.addListener(() => notified++);
      entities.upsert(post('1'));
      entities.upsert(post('1'));
      expect(notified, 1);

      final repost = PostDto(
        id: '9',
        author: const AuthorDto(id: '8'),
        repostOf: RepostRef(id: '1', embedded: post('1')),
      );
      entities.upsert(repost);
      expect(entities.byId('9'), isNotNull);
      expect(entities.byId('1'), isNotNull);
    });
  });
}
