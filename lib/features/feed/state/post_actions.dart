import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/post_dto.dart';
import '../data/post_repository.dart';
import 'feed_controller.dart';
import 'post_entities.dart';

/// 帖子操作（规格 5.2）：react / saved / edit / delete / view。
///
/// 语义照旧源码 70_actions.js rxp、14_saved.js savp：
/// - react 乐观切换（同索引取消、换索引先减旧），服务器回包
///   reactions/myReaction 覆盖，失败回滚快照；同帖操作串行排队，
///   连续点击按顺序生效，不并发打架；
/// - toggleSaved 乐观翻转 + bookmarkCount ±1，服务器计数覆盖，
///   取消收藏 404 视为已取消，失败回滚；
/// - delete/edit 服务器确认后才改本地（旧版行为），失败不动；
/// - 所有更新只 patch 单条实体，列表顺序不变（点击不回顶部）。
///
/// 并行契约：react(postId, index) / toggleSaved(postId) / deletePost(postId)。
class PostActions {
  PostActions({
    required PostActionRepository repository,
    required PostEntities entities,
    FeedController? feedController,
  }) : _repository = repository,
       _entities = entities,
       _feedController = feedController;

  final PostActionRepository _repository;
  final PostEntities _entities;
  final FeedController? _feedController;

  final Map<String, Future<void>> _queues = {};
  final Set<String> _viewSent = {};

  /// 同帖串行：后到操作等前一个完成再执行，返回值透传。
  Future<bool> _enqueue(String postId, Future<bool> Function() op) {
    final previous = _queues[postId] ?? Future.value();
    final result = previous.then((_) => op());
    _queues[postId] = result.then((_) {}, onError: (_) {});
    return result;
  }

  /// 六反应索引 0..5（❤️😂👍😮😢🔥）。成功返回 true。
  Future<bool> react(String postId, int index) {
    if (index < 0 || index > 5) return Future.value(false);
    return _enqueue(postId, () async {
      final current = _entities.byId(postId);
      if (current == null) {
        // 实体不在本地（旧版此情形直接发请求）：只发请求不改本地。
        try {
          await _repository.react(postId, index);
          return true;
        } catch (_) {
          return false;
        }
      }
      final snapshotReactions = current.reactions;
      final snapshotMy = current.myReaction;
      // 乐观切换（照旧 tog）。
      final next = List<int>.of(current.reactions);
      int nextMy;
      if (current.myReaction == index) {
        next[index] = next[index] > 0 ? next[index] - 1 : 0;
        nextMy = -1;
      } else {
        if (current.myReaction >= 0) {
          final old = current.myReaction;
          next[old] = next[old] > 0 ? next[old] - 1 : 0;
        }
        next[index] = next[index] + 1;
        nextMy = index;
      }
      _entities.patch(
        postId,
        (p) =>
            p.copyWith(reactions: List.unmodifiable(next), myReaction: nextMy),
      );
      try {
        final confirmed = await _repository.react(postId, index);
        // 服务器字段覆盖；缺字段保留乐观值，不凭空改计数。
        if (confirmed.reactions != null || confirmed.myReaction != null) {
          _entities.patch(
            postId,
            (p) => p.copyWith(
              reactions: confirmed.reactions ?? p.reactions,
              myReaction: confirmed.myReaction ?? p.myReaction,
            ),
          );
        }
        return true;
      } catch (_) {
        _entities.patch(
          postId,
          (p) =>
              p.copyWith(reactions: snapshotReactions, myReaction: snapshotMy),
        );
        return false;
      }
    });
  }

  Future<bool> toggleSaved(String postId) {
    return _enqueue(postId, () async {
      final current = _entities.byId(postId);
      if (current == null) return false;
      final was = current.savedByMe;
      final beforeCount = current.bookmarkCount;
      _entities.patch(
        postId,
        (p) => p.copyWith(
          savedByMe: !was,
          bookmarkCount: beforeCount == null
              ? null
              : (beforeCount + (was ? -1 : 1)).clamp(0, 1 << 31),
        ),
      );
      try {
        final serverCount = was
            ? await _repository.unsavePost(postId)
            : await _repository.savePost(current);
        if (serverCount != null) {
          _entities.patch(
            postId,
            (p) => p.copyWith(bookmarkCount: serverCount),
          );
        }
        return true;
      } catch (_) {
        _entities.patch(
          postId,
          (p) => p.copyWith(savedByMe: was, bookmarkCount: beforeCount),
        );
        return false;
      }
    });
  }

  /// 删除：服务器确认后才从实体与各分段移除；失败保留原样。
  Future<bool> deletePost(String postId) {
    return _enqueue(postId, () async {
      try {
        await _repository.deletePost(postId);
      } catch (_) {
        return false;
      }
      _feedController?.removePostEverywhere(postId);
      _entities.remove(postId);
      return true;
    });
  }

  /// 编辑：服务器确认后 patch 文本；回包带整帖时以整帖为准。
  Future<bool> editPost(String postId, String text) {
    return _enqueue(postId, () async {
      final PostDto? confirmed;
      try {
        confirmed = await _repository.editPost(postId, text);
      } catch (_) {
        return false;
      }
      if (confirmed != null) {
        _entities.upsert(confirmed);
      } else {
        _entities.patch(postId, (p) => p.copyWith(text: text, edited: true));
      }
      return true;
    });
  }

  /// 阅读上报：同会话同帖只报一次，失败静默（旧版 76_marketing.js）。
  Future<void> viewPost(String postId) async {
    if (!_viewSent.add(postId)) return;
    try {
      final count = await _repository.viewPost(postId);
      if (count != null) {
        _entities.patch(postId, (p) => p.copyWith(viewCount: count));
      }
    } catch (_) {
      // 阅读统计失败不影响浏览；不重试。
    }
  }
}

final postActionsProvider = Provider<PostActions>(
  (ref) => PostActions(
    repository: ref.watch(postRepositoryProvider),
    entities: ref.watch(postEntitiesProvider),
    feedController: ref.watch(feedControllerProvider),
  ),
);
