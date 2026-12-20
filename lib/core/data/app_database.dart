import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/feed/data/feed_response.dart';
import '../../features/feed/data/post_dto.dart';

/// 本地数据库抽象（规格 5.1）：账号隔离的 post/entity、feed membership/cursor、
/// draft、signal 队列，事务与 schema migration。
///
/// 持久化实现：DriftAppDatabase（Drift+SQLCipher，每账号独立加密库，
/// lib/core/data/drift/），生产经 main 组合根 override 注入；
/// 本文件内存实现保留给测试/preview，语义与持久化实现一致。
abstract interface class AppDatabase {
  int get schemaVersion;

  /// 事务：body 抛错时整体回滚，不留半页数据。并发事务串行执行。
  Future<T> transaction<T>(Future<T> Function(AppDatabase tx) body);

  // ---- 帖子实体（按账号隔离）----
  Future<void> upsertPosts(String accountId, Iterable<PostDto> posts);
  Future<PostDto?> postById(String accountId, String postId);
  Future<List<PostDto>> postsByIds(String accountId, List<String> ids);
  Future<void> deletePost(String accountId, String postId);

  // ---- 信息流成员与游标（同事务写入）----
  /// append=false 整页替换；append=true 追加并按 id 去重（顺序不变）。
  Future<void> writeFeedPage(
    String accountId,
    FeedSegment segment,
    List<String> postIds, {
    required String? cursor,
    bool append = false,
  });
  Future<List<String>> feedPostIds(String accountId, FeedSegment segment);
  Future<String?> feedCursor(String accountId, FeedSegment segment);
  Future<void> removeFromFeeds(String accountId, String postId);

  // ---- 草稿（账号级，JSON 原样存取；字段契约归 P2-D）----
  Future<void> saveDraft(
    String accountId,
    String draftId,
    Map<String, dynamic> json,
  );
  Future<Map<String, dynamic>?> loadDraft(String accountId, String draftId);
  Future<void> deleteDraft(String accountId, String draftId);

  // ---- 行为信号队列 ----
  Future<void> enqueueSignals(
    String accountId,
    List<Map<String, dynamic>> events,
  );
  Future<List<Map<String, dynamic>>> peekSignals(
    String accountId, {
    int limit = 100,
  });

  /// 确认已上报的前 [count] 条并移除。
  Future<void> ackSignals(String accountId, int count);
  Future<int> signalCount(String accountId);

  // ---- 通用 KV（滚动快照等，账号隔离）----
  Future<void> putKv(String accountId, String key, Map<String, dynamic> json);
  Future<Map<String, dynamic>?> getKv(String accountId, String key);
  Future<void> deleteKv(String accountId, String key);

  /// 清除某账号全部本地数据（退出/换号时由上层决定调用）。
  Future<void> clearAccount(String accountId);
}

class _AccountData {
  final Map<String, Map<String, dynamic>> posts = {};
  final Map<String, List<String>> feedIds = {};
  final Map<String, String?> feedCursors = {};
  final Map<String, Map<String, dynamic>> drafts = {};
  final List<Map<String, dynamic>> signals = [];
  final Map<String, Map<String, dynamic>> kv = {};

  _AccountData clone() {
    Map<String, Map<String, dynamic>> deepMap(
      Map<String, Map<String, dynamic>> m,
    ) => m.map((k, v) => MapEntry(k, _deepCopy(v)));
    final c = _AccountData();
    c.posts.addAll(deepMap(posts));
    feedIds.forEach((k, v) => c.feedIds[k] = List.of(v));
    c.feedCursors.addAll(feedCursors);
    c.drafts.addAll(deepMap(drafts));
    c.signals.addAll(signals.map(_deepCopy));
    c.kv.addAll(deepMap(kv));
    return c;
  }
}

Map<String, dynamic> _deepCopy(Map<String, dynamic> m) =>
    Map<String, dynamic>.from(jsonDecode(jsonEncode(m)) as Map);

class InMemoryAppDatabase implements AppDatabase {
  InMemoryAppDatabase();

  @override
  int get schemaVersion => 1;

  Map<String, _AccountData> _accounts = {};
  Future<void> _txChain = Future.value();
  bool _inTransaction = false;

  _AccountData _of(String accountId) =>
      _accounts.putIfAbsent(accountId, _AccountData.new);

  @override
  Future<T> transaction<T>(Future<T> Function(AppDatabase tx) body) {
    if (_inTransaction) {
      // 同一事务内嵌套调用直接执行，避免自锁；原子性由外层保证。
      return body(this);
    }
    final run = _txChain.then((_) async {
      final snapshot = _accounts.map((k, v) => MapEntry(k, v.clone()));
      _inTransaction = true;
      try {
        return await body(this);
      } catch (_) {
        _accounts = snapshot;
        rethrow;
      } finally {
        _inTransaction = false;
      }
    });
    _txChain = run.then((_) {}, onError: (_) {});
    return run;
  }

  @override
  Future<void> upsertPosts(String accountId, Iterable<PostDto> posts) async {
    final data = _of(accountId);
    for (final p in posts) {
      if (p.id.isEmpty) continue;
      data.posts[p.id] = p.toJson();
      final embedded = p.repostOf?.embedded;
      if (embedded != null && embedded.id.isNotEmpty) {
        data.posts[embedded.id] = embedded.toJson();
      }
    }
  }

  @override
  Future<PostDto?> postById(String accountId, String postId) async {
    final json = _accounts[accountId]?.posts[postId];
    return json == null ? null : PostDto.fromStoredJson(_deepCopy(json));
  }

  @override
  Future<List<PostDto>> postsByIds(String accountId, List<String> ids) async {
    final data = _accounts[accountId];
    if (data == null) return const [];
    return [
      for (final id in ids)
        if (data.posts[id] != null)
          PostDto.fromStoredJson(_deepCopy(data.posts[id]!)),
    ];
  }

  @override
  Future<void> deletePost(String accountId, String postId) async {
    _accounts[accountId]?.posts.remove(postId);
  }

  @override
  Future<void> writeFeedPage(
    String accountId,
    FeedSegment segment,
    List<String> postIds, {
    required String? cursor,
    bool append = false,
  }) async {
    final data = _of(accountId);
    final key = segment.name;
    if (append) {
      final existing = data.feedIds[key] ?? const <String>[];
      final seen = existing.toSet();
      data.feedIds[key] = [
        ...existing,
        for (final id in postIds)
          if (seen.add(id)) id,
      ];
    } else {
      final seen = <String>{};
      data.feedIds[key] = [
        for (final id in postIds)
          if (seen.add(id)) id,
      ];
    }
    data.feedCursors[key] = cursor;
  }

  @override
  Future<List<String>> feedPostIds(
    String accountId,
    FeedSegment segment,
  ) async => List.unmodifiable(
    _accounts[accountId]?.feedIds[segment.name] ?? const [],
  );

  @override
  Future<String?> feedCursor(String accountId, FeedSegment segment) async =>
      _accounts[accountId]?.feedCursors[segment.name];

  @override
  Future<void> removeFromFeeds(String accountId, String postId) async {
    final data = _accounts[accountId];
    if (data == null) return;
    for (final key in data.feedIds.keys) {
      data.feedIds[key] = data.feedIds[key]!
          .where((id) => id != postId)
          .toList();
    }
  }

  @override
  Future<void> saveDraft(
    String accountId,
    String draftId,
    Map<String, dynamic> json,
  ) async {
    _of(accountId).drafts[draftId] = _deepCopy(json);
  }

  @override
  Future<Map<String, dynamic>?> loadDraft(
    String accountId,
    String draftId,
  ) async {
    final json = _accounts[accountId]?.drafts[draftId];
    return json == null ? null : _deepCopy(json);
  }

  @override
  Future<void> deleteDraft(String accountId, String draftId) async {
    _accounts[accountId]?.drafts.remove(draftId);
  }

  @override
  Future<void> enqueueSignals(
    String accountId,
    List<Map<String, dynamic>> events,
  ) async {
    _of(accountId).signals.addAll(events.map(_deepCopy));
  }

  @override
  Future<List<Map<String, dynamic>>> peekSignals(
    String accountId, {
    int limit = 100,
  }) async {
    final all = _accounts[accountId]?.signals ?? const [];
    return all.take(limit).map(_deepCopy).toList();
  }

  @override
  Future<void> ackSignals(String accountId, int count) async {
    final data = _accounts[accountId];
    if (data == null) return;
    data.signals.removeRange(0, count.clamp(0, data.signals.length));
  }

  @override
  Future<int> signalCount(String accountId) async =>
      _accounts[accountId]?.signals.length ?? 0;

  @override
  Future<void> putKv(
    String accountId,
    String key,
    Map<String, dynamic> json,
  ) async {
    _of(accountId).kv[key] = _deepCopy(json);
  }

  @override
  Future<Map<String, dynamic>?> getKv(String accountId, String key) async {
    final json = _accounts[accountId]?.kv[key];
    return json == null ? null : _deepCopy(json);
  }

  @override
  Future<void> deleteKv(String accountId, String key) async {
    _accounts[accountId]?.kv.remove(key);
  }

  @override
  Future<void> clearAccount(String accountId) async {
    _accounts.remove(accountId);
  }
}

final appDatabaseProvider = Provider<AppDatabase>(
  (ref) => InMemoryAppDatabase(),
);
