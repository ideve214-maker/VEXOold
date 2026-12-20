import 'package:flutter/foundation.dart';

import '../../profile/data/profile_dto.dart';

/// 收藏 DTO（阶段3）。字段依据 14_saved.js：
/// item{id,kind,target,title,excerpt,createdAt}，
/// 列表回包 {items,count,limit,plan}，新增回包
/// {item,existed,count,limit,bookmarkCount?}，
/// 取消回包 {removed,count,bookmarkCount?}。
/// kind 已证实 'post' / 'message'；message 的 target 为 'cid:mid'，
/// excerpt 为消息文本截断——私聊收藏摘要上服务器是既有行为，
/// 原生版是否继续 TODO（规格 1.4/六：密文兼容未证实前不扩大）。
@immutable
class SavedItem {
  const SavedItem({
    required this.id,
    required this.kind,
    required this.target,
    this.title = '',
    this.excerpt = '',
    this.createdAtRaw,
  });

  factory SavedItem.fromJson(Map<String, dynamic> json) => SavedItem(
    id: profileIdString(json['id']),
    kind: json['kind']?.toString() ?? '',
    target: profileIdString(json['target']),
    title: json['title']?.toString() ?? '',
    excerpt: json['excerpt']?.toString() ?? '',
    createdAtRaw: json['createdAt'],
  );

  final String id;
  final String kind;
  final String target;
  final String title;
  final String excerpt;

  /// TODO createdAt 类型未定型，原样保留。
  final Object? createdAtRaw;

  bool get isPost => kind == 'post';

  @override
  bool operator ==(Object other) =>
      other is SavedItem &&
      other.id == id &&
      other.kind == kind &&
      other.target == target &&
      other.title == title &&
      other.excerpt == excerpt;

  @override
  int get hashCode => Object.hash(id, kind, target, title, excerpt);
}

@immutable
class SavedListResult {
  const SavedListResult({
    this.items = const [],
    this.count,
    this.limit,
    this.plan,
    this.nextCursor,
  });

  factory SavedListResult.fromJson(Map<String, dynamic> json) =>
      SavedListResult(
        items: json['items'] is List
            ? List<SavedItem>.unmodifiable([
                for (final i in json['items'] as List)
                  if (i is Map)
                    SavedItem.fromJson(Map<String, dynamic>.from(i)),
              ])
            : const [],
        count: profileIntOrNull(json['count']),
        limit: profileIntOrNull(json['limit']),
        plan: profileStrOrNull(json['plan']),
        // TODO GET /api/me/saved 是否支持 cursor 分页未证实（旧版一次取全）；
        // 服务器给了 nextCursor 才透传，没有就本地分页。
        nextCursor: profileStrOrNull(json['nextCursor']),
      );

  final List<SavedItem> items;
  final int? count;
  final int? limit;

  /// 'vip' / 其他（旧版 plan==='vip' 显示 VIP 额度）。
  final String? plan;
  final String? nextCursor;
}

@immutable
class SaveResult {
  const SaveResult({
    this.item,
    this.existed = false,
    this.count,
    this.limit,
    this.bookmarkCount,
  });

  final SavedItem? item;
  final bool existed;
  final int? count;
  final int? limit;

  /// 帖子收藏数（kind=post 时服务器回带，与 post_actions 同语义）。
  final int? bookmarkCount;
}

@immutable
class UnsaveResult {
  const UnsaveResult({this.removed, this.count, this.bookmarkCount});

  /// 被移除条目；404（已取消）时为 null，视为成功（旧版 savp 语义）。
  final SavedItem? removed;
  final int? count;
  final int? bookmarkCount;
}
