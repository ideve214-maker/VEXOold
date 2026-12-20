import 'package:flutter/foundation.dart';

import '../data/app_database.dart';

/// 滚动位置快照纯逻辑（规格 5.2 / 2.3）。
/// anchored_feed_view（Sliver 布局补偿）归 UI 线；本文件只管
/// 记录、持久化与 anchor 丢失时的 fallback 决策，不依赖 Flutter UI。

@immutable
class ScrollSnapshot {
  const ScrollSnapshot({
    required this.accountId,
    required this.route,
    this.segment,
    required this.anchorPostId,
    required this.anchorOffset,
    this.neighborBeforeId,
    this.neighborAfterId,
    this.scrollPixels,
    required this.savedAtMs,
  });

  final String accountId;

  /// 路由标识，如 /home。
  final String route;

  /// 信息流分段名（FeedSegment.name），非信息流页为 null。
  final String? segment;

  /// 锚点帖子 id（当前可见区顶部帖子）。
  final String anchorPostId;

  /// 锚点帖子顶部相对视口顶部的偏移（dp，可为负，如 -18）。
  final double anchorOffset;

  /// anchor 被删/不在新列表时的邻居 fallback。
  final String? neighborBeforeId;
  final String? neighborAfterId;

  /// 原始滚动像素（仅作参考，恢复以 anchor 为准）。
  final double? scrollPixels;
  final int savedAtMs;

  String get storageKey => 'scroll:$route:${segment ?? '-'}';

  Map<String, dynamic> toJson() => {
    'accountId': accountId,
    'route': route,
    if (segment != null) 'segment': segment,
    'anchorPostId': anchorPostId,
    'anchorOffset': anchorOffset,
    if (neighborBeforeId != null) 'neighborBeforeId': neighborBeforeId,
    if (neighborAfterId != null) 'neighborAfterId': neighborAfterId,
    if (scrollPixels != null) 'scrollPixels': scrollPixels,
    'savedAtMs': savedAtMs,
  };

  factory ScrollSnapshot.fromJson(Map<String, dynamic> json) => ScrollSnapshot(
    accountId: json['accountId']?.toString() ?? '',
    route: json['route']?.toString() ?? '',
    segment: json['segment']?.toString(),
    anchorPostId: json['anchorPostId']?.toString() ?? '',
    anchorOffset: (json['anchorOffset'] as num?)?.toDouble() ?? 0,
    neighborBeforeId: json['neighborBeforeId']?.toString(),
    neighborAfterId: json['neighborAfterId']?.toString(),
    scrollPixels: (json['scrollPixels'] as num?)?.toDouble(),
    savedAtMs: (json['savedAtMs'] as num?)?.toInt() ?? 0,
  );

  @override
  bool operator ==(Object other) =>
      other is ScrollSnapshot &&
      other.accountId == accountId &&
      other.route == route &&
      other.segment == segment &&
      other.anchorPostId == anchorPostId &&
      other.anchorOffset == anchorOffset &&
      other.neighborBeforeId == neighborBeforeId &&
      other.neighborAfterId == neighborAfterId &&
      other.scrollPixels == scrollPixels &&
      other.savedAtMs == savedAtMs;

  @override
  int get hashCode => Object.hash(
    accountId,
    route,
    segment,
    anchorPostId,
    anchorOffset,
    neighborBeforeId,
    neighborAfterId,
    scrollPixels,
    savedAtMs,
  );
}

/// anchor 解析结果：恢复到哪条帖子、什么偏移、是否走了 fallback。
@immutable
class AnchorResolution {
  const AnchorResolution({
    required this.postId,
    required this.offset,
    required this.usedFallback,
    this.reason,
  });

  final String postId;
  final double offset;
  final bool usedFallback;

  /// fallback 原因：anchor-missing / neighbor-after / neighbor-before / first。
  final String? reason;
}

/// 在当前 id 列表里解析快照 anchor。
/// 顺序：anchor 本身 → 下邻居 → 上邻居 → 列表首条；空列表返回 null。
/// 邻居 fallback 时偏移归 0（邻居顶部对齐视口顶部），不沿用旧偏移。
AnchorResolution? resolveAnchor(
  ScrollSnapshot snapshot,
  List<String> currentIds,
) {
  if (currentIds.isEmpty) return null;
  if (currentIds.contains(snapshot.anchorPostId)) {
    return AnchorResolution(
      postId: snapshot.anchorPostId,
      offset: snapshot.anchorOffset,
      usedFallback: false,
    );
  }
  final after = snapshot.neighborAfterId;
  if (after != null && currentIds.contains(after)) {
    return AnchorResolution(
      postId: after,
      offset: 0,
      usedFallback: true,
      reason: 'neighbor-after',
    );
  }
  final before = snapshot.neighborBeforeId;
  if (before != null && currentIds.contains(before)) {
    return AnchorResolution(
      postId: before,
      offset: 0,
      usedFallback: true,
      reason: 'neighbor-before',
    );
  }
  return AnchorResolution(
    postId: currentIds.first,
    offset: 0,
    usedFallback: true,
    reason: 'first',
  );
}

/// 快照存取（账号隔离，走 AppDatabase KV）。
class ScrollSnapshotStore {
  ScrollSnapshotStore(this._db);

  final AppDatabase _db;

  Future<void> save(ScrollSnapshot snapshot) =>
      _db.putKv(snapshot.accountId, snapshot.storageKey, snapshot.toJson());

  Future<ScrollSnapshot?> load(
    String accountId,
    String route,
    String? segment,
  ) async {
    final key = 'scroll:$route:${segment ?? '-'}';
    final json = await _db.getKv(accountId, key);
    if (json == null) return null;
    final snapshot = ScrollSnapshot.fromJson(json);
    // 账号不符的快照一律不用（防串号恢复）。
    return snapshot.accountId == accountId ? snapshot : null;
  }

  Future<void> clear(String accountId, String route, String? segment) =>
      _db.deleteKv(accountId, 'scroll:$route:${segment ?? '-'}');
}
