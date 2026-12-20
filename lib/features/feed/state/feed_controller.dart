import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/app_database.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../data/feed_response.dart';
import '../data/post_repository.dart';
import 'feed_mix.dart';
import 'post_entities.dart';

export '../data/feed_response.dart' show FeedSegment;

/// 单个分段的状态。并行契约字段：postIds / loading / error / hasMore。
@immutable
class FeedSegmentState {
  const FeedSegmentState({
    this.postIds = const [],
    this.loading = false,
    this.error,
    this.cursor,
    this.initialized = false,
    this.hotMode = false,
    this.ads = const [],
    this.adEvery = FeedResponse.defaultAdEvery,
    this.boosts = const [],
    this.boostSlots = FeedResponse.defaultBoostSlots,
    this.pendingPostIds = const [],
  });

  /// 普通帖 id 顺序（不含广告/推流插入，混排见 itemsFor）。
  final List<String> postIds;
  final bool loading;

  /// 最近一次失败的错误码；已有列表时不清空 postIds（后台错误不清空）。
  final String? error;
  final String? cursor;
  final bool initialized;
  final bool hotMode;
  final List<AdDto> ads;
  final int adEvery;
  final List<String> boosts;
  final List<int> boostSlots;

  /// 刷新拿到但尚未应用的新首屏 id（用户已下滑时缓冲，点提示才换上）。
  final List<String> pendingPostIds;

  bool get hasMore => cursor != null;
  bool get hasPending => pendingPostIds.isNotEmpty;

  FeedSegmentState copyWith({
    List<String>? postIds,
    bool? loading,
    String? error,
    bool clearError = false,
    String? cursor,
    bool clearCursor = false,
    bool? initialized,
    bool? hotMode,
    List<AdDto>? ads,
    int? adEvery,
    List<String>? boosts,
    List<int>? boostSlots,
    List<String>? pendingPostIds,
  }) {
    return FeedSegmentState(
      postIds: postIds ?? this.postIds,
      loading: loading ?? this.loading,
      error: clearError ? null : (error ?? this.error),
      cursor: clearCursor ? null : (cursor ?? this.cursor),
      initialized: initialized ?? this.initialized,
      hotMode: hotMode ?? this.hotMode,
      ads: ads ?? this.ads,
      adEvery: adEvery ?? this.adEvery,
      boosts: boosts ?? this.boosts,
      boostSlots: boostSlots ?? this.boostSlots,
      pendingPostIds: pendingPostIds ?? this.pendingPostIds,
    );
  }
}

/// 信息流控制器（规格 5.2）：四档独立 ids/cursor/loading/error/generation，
/// 首屏 50、翻页 20（仓储层），连续翻页不重、并发同游标只发一次、
/// 切分段/换号后旧回包丢弃、后台错误不清空已有列表。
///
/// 并行契约：loadInitial(segment) / loadMore(segment) / refresh(segment)，
/// stateOf(segment) 取状态，itemsFor(segment) 取混排渲染项。
class FeedController extends ChangeNotifier {
  FeedController({
    required FeedRepository repository,
    required PostEntities entities,
    AppDatabase? database,
    String? accountId,
  })  : _repository = repository,
        _entities = entities,
        _database = database,
        _accountId = accountId;

  final FeedRepository _repository;
  final PostEntities _entities;
  final AppDatabase? _database;
  final String? _accountId;

  final Map<FeedSegment, FeedSegmentState> _states = {
    for (final s in FeedSegment.values) s: const FeedSegmentState(),
  };
  final Map<FeedSegment, int> _generation = {
    for (final s in FeedSegment.values) s: 0,
  };
  final Map<FeedSegment, Future<void>> _inFlight = {};
  final Map<FeedSegment, bool> _inFlightFirstPage = {};
  final Map<FeedSegment, Set<String>> _seenRepostOf = {
    for (final s in FeedSegment.values) s: <String>{},
  };
  final Set<String> _hiddenAdIds = {};

  FeedSegmentState stateOf(FeedSegment segment) => _states[segment]!;

  void _set(FeedSegment segment, FeedSegmentState state) {
    _states[segment] = state;
    notifyListeners();
  }

  List<FeedItem> itemsFor(FeedSegment segment) {
    final s = stateOf(segment);
    return mixFeed(
      segment: segment,
      postIds: s.postIds,
      postById: _entities.byId,
      ads: s.ads,
      adEvery: s.adEvery,
      boosts: [
        for (final id in s.boosts)
          if (_entities.byId(id) != null) _entities.byId(id)!,
      ],
      boostSlots: s.boostSlots,
      hiddenAdIds: _hiddenAdIds,
    );
  }

  void hideAd(String adId) {
    if (_hiddenAdIds.add(adId)) notifyListeners();
  }

  /// 离线打开：从本地库恢复上次分段（实体 + 成员 + 游标）。
  Future<void> loadCached(FeedSegment segment) async {
    final db = _database;
    final accountId = _accountId;
    if (db == null || accountId == null) return;
    final ids = await db.feedPostIds(accountId, segment);
    if (ids.isEmpty) return;
    final posts = await db.postsByIds(accountId, ids);
    _entities.upsertAll(posts);
    final cursor = await db.feedCursor(accountId, segment);
    _set(
        segment,
        stateOf(segment).copyWith(
          postIds: List.unmodifiable(ids),
          cursor: cursor,
          clearCursor: cursor == null,
          initialized: true,
        ));
  }

  Future<void> loadInitial(FeedSegment segment) {
    if (stateOf(segment).initialized) return Future.value();
    return _fetchFirstPage(segment, deferIfScrolled: false);
  }

  /// 刷新首屏。deferIfScrolled=true 且已有列表时，新首屏先缓冲到
  /// pendingPostIds，applyPending 后才换上（旧版「有 N 条新动态」行为）。
  Future<void> refresh(FeedSegment segment, {bool deferIfScrolled = false}) =>
      _fetchFirstPage(segment, deferIfScrolled: deferIfScrolled);

  void applyPending(FeedSegment segment) {
    final s = stateOf(segment);
    if (!s.hasPending) return;
    _set(
        segment,
        s.copyWith(
          postIds: s.pendingPostIds,
          pendingPostIds: const [],
        ));
  }

  Future<void> _fetchFirstPage(FeedSegment segment,
      {required bool deferIfScrolled}) {
    final existing = _inFlight[segment];
    // 首屏请求进行中则复用；翻页进行中则由本次刷新接管（旧翻页回包按代次丢弃）。
    if (existing != null && _inFlightFirstPage[segment] == true) {
      return existing;
    }
    final gen = _generation[segment] = _generation[segment]! + 1;
    final before = stateOf(segment);
    _set(segment, before.copyWith(loading: true));
    late final Future<void> future;
    future = () async {
      try {
        final response = await _repository.fetchFeed(segment);
        if (gen != _generation[segment]) return; // 旧回包丢弃
        _entities.upsertAll(response.posts);
        _entities.upsertAll(response.boosts);
        _seenRepostOf[segment] = <String>{};
        final deduped = dedupReposts(response.posts, _seenRepostOf[segment]!);
        final ids = List<String>.unmodifiable([
          for (final p in deduped)
            if (!p.isStory) p.id,
        ]);
        final defer = deferIfScrolled && before.postIds.isNotEmpty;
        _set(
            segment,
            stateOf(segment).copyWith(
              postIds: defer ? before.postIds : ids,
              pendingPostIds: defer ? ids : const [],
              loading: false,
              clearError: true,
              cursor: response.nextCursor,
              clearCursor: response.nextCursor == null,
              initialized: true,
              hotMode: response.hotMode,
              ads: response.ads,
              adEvery: response.adEvery,
              boosts: List.unmodifiable([for (final b in response.boosts) b.id]),
              boostSlots: response.boostSlots,
            ));
        await _persist(segment, response, ids, append: false);
      } on StaleSessionException {
        // 换号：丢弃，不动当前状态。
        if (gen == _generation[segment]) {
          _set(segment, stateOf(segment).copyWith(loading: false));
        }
      } on ApiFailure catch (e) {
        if (gen != _generation[segment]) return;
        // 后台错误不清空：保留已有 postIds，只记错误码。
        _set(
            segment,
            stateOf(segment).copyWith(
              loading: false,
              error: e.code,
              initialized: before.initialized,
            ));
      } finally {
        if (identical(_inFlight[segment], future)) {
          _inFlight.remove(segment);
          _inFlightFirstPage.remove(segment);
        }
      }
    }();
    _inFlight[segment] = future;
    _inFlightFirstPage[segment] = true;
    return future;
  }

  Future<void> loadMore(FeedSegment segment) {
    final s = stateOf(segment);
    if (!s.hasMore || s.loading) {
      // 并发同游标只发一次：进行中的请求直接复用。
      return _inFlight[segment] ?? Future.value();
    }
    final cursor = s.cursor!;
    final gen = _generation[segment]!;
    _set(segment, s.copyWith(loading: true));
    late final Future<void> future;
    future = () async {
      try {
        final response =
            await _repository.fetchFeed(segment, cursor: cursor);
        if (gen != _generation[segment]) return;
        _entities.upsertAll(response.posts);
        final deduped = dedupReposts(response.posts, _seenRepostOf[segment]!);
        final existing = stateOf(segment).postIds;
        final seen = existing.toSet();
        final merged = List<String>.unmodifiable([
          ...existing,
          for (final p in deduped)
            if (!p.isStory && seen.add(p.id)) p.id,
        ]);
        _set(
            segment,
            stateOf(segment).copyWith(
              postIds: merged,
              loading: false,
              clearError: true,
              cursor: response.nextCursor,
              clearCursor: response.nextCursor == null,
            ));
        await _persist(segment, response,
            [for (final p in deduped) if (!p.isStory) p.id],
            append: true);
      } on StaleSessionException {
        if (gen == _generation[segment]) {
          _set(segment, stateOf(segment).copyWith(loading: false));
        }
      } on ApiFailure catch (e) {
        if (gen != _generation[segment]) return;
        _set(segment,
            stateOf(segment).copyWith(loading: false, error: e.code));
      } finally {
        if (identical(_inFlight[segment], future)) {
          _inFlight.remove(segment);
          _inFlightFirstPage.remove(segment);
        }
      }
    }();
    _inFlight[segment] = future;
    _inFlightFirstPage[segment] = false;
    return future;
  }

  /// 删除/隐藏帖子：从所有分段移除（顺序其余不变），实体由调用方处理。
  void removePostEverywhere(String postId) {
    var changed = false;
    for (final segment in FeedSegment.values) {
      final s = stateOf(segment);
      if (s.postIds.contains(postId) || s.pendingPostIds.contains(postId)) {
        _states[segment] = s.copyWith(
          postIds: List.unmodifiable(s.postIds.where((id) => id != postId)),
          pendingPostIds:
              List.unmodifiable(s.pendingPostIds.where((id) => id != postId)),
        );
        changed = true;
      }
    }
    if (changed) {
      notifyListeners();
      final db = _database;
      final accountId = _accountId;
      if (db != null && accountId != null) {
        db.removeFromFeeds(accountId, postId);
      }
    }
  }

  Future<void> _persist(FeedSegment segment, FeedResponse response,
      List<String> ids,
      {required bool append}) async {
    final db = _database;
    final accountId = _accountId;
    if (db == null || accountId == null) return;
    try {
      await db.transaction((tx) async {
        await tx.upsertPosts(accountId, response.posts);
        await tx.upsertPosts(accountId, response.boosts);
        await tx.writeFeedPage(accountId, segment, ids,
            cursor: response.nextCursor, append: append);
      });
    } catch (_) {
      // 本地缓存失败不影响在线列表（离线恢复降级）。
    }
  }
}

final feedControllerProvider = ChangeNotifierProvider<FeedController>((ref) {
  final accountId = ref.watch(currentAccountIdProvider);
  return FeedController(
    repository: ref.watch(postRepositoryProvider),
    entities: ref.watch(postEntitiesProvider),
    database: ref.watch(appDatabaseProvider),
    accountId: accountId,
  );
});
