import 'package:flutter/foundation.dart';

import 'post_dto.dart';

/// 信息流四档，顺序照旧版：为你推荐 → 最新 → 正在关注 → 热门话题。
/// 并行契约：枚举顺序与名字不要改，P2-C/D UI 线按此对接。
enum FeedSegment {
  recommend('rec', '为你推荐'),
  latest('time', '最新'),
  following('follow', '正在关注'),
  topic('topic', '热门话题');

  const FeedSegment(this.queryValue, this.label);

  /// GET /api/posts?feed= 的取值（19_feed.js loadFeed）。
  final String queryValue;
  final String label;
}

/// 广告（营销帖）。字段依据 76_marketing.js adCard 实际读取的键；
/// media / sdk 细字段原样保留在 raw，TODO 待样本定型。
@immutable
class AdDto {
  const AdDto({required this.id, required this.raw});

  factory AdDto.fromJson(Map<String, dynamic> json) => AdDto(
    id: json['id']?.toString() ?? '',
    raw: Map<String, dynamic>.unmodifiable(json),
  );

  final String id;
  final Map<String, dynamic> raw;

  String? get advertiser => raw['advertiser']?.toString();
  String? get avatar => raw['avatar']?.toString();
  String? get text => raw['text']?.toString();
  String? get title => raw['title']?.toString();
  String? get subtitle => raw['subtitle']?.toString();
  String? get cta => raw['cta']?.toString();
  String? get domain => raw['domain']?.toString();
  String? get linkUrl => raw['linkUrl']?.toString();
  String? get kind => raw['kind']?.toString();
  List<dynamic> get media => raw['media'] is List
      ? List<dynamic>.unmodifiable(raw['media'] as List)
      : const [];

  Map<String, dynamic> toJson() => Map<String, dynamic>.from(raw);

  @override
  bool operator ==(Object other) => other is AdDto && other.id == id;

  @override
  int get hashCode => id.hashCode;
}

/// GET /api/posts（及 /api/hot-posts）回包。
///
/// 缺省值照旧版 loadFeed：ads 缺失保持空、adEvery 缺失或非法为 5、
/// boosts 缺失为空、boostSlots 缺失为 [2, 7]、nextCursor 缺失为 null。
/// 游标只透传服务器给的值，客户端不自行计算。
@immutable
class FeedResponse {
  const FeedResponse({
    this.posts = const [],
    this.nextCursor,
    this.ads = const [],
    this.adEvery = defaultAdEvery,
    this.boosts = const [],
    this.boostSlots = defaultBoostSlots,
    this.total,
    this.hotMode = false,
  });

  static const int defaultAdEvery = 5;
  static const List<int> defaultBoostSlots = [2, 7];

  factory FeedResponse.fromJson(
    Map<String, dynamic> json, {
    bool hotMode = false,
  }) {
    List<PostDto> parsePosts(Object? v) => v is List
        ? [
            for (final p in v)
              if (p is Map) PostDto.fromJson(Map<String, dynamic>.from(p)),
          ]
        : const [];
    final adEveryRaw = json['adEvery'];
    final adEvery = adEveryRaw is num && adEveryRaw > 0
        ? adEveryRaw.toInt()
        : defaultAdEvery;
    final slotsRaw = json['boostSlots'];
    final slots = slotsRaw is List && slotsRaw.isNotEmpty
        ? [
            for (final s in slotsRaw)
              if (s is num)
                s.toInt()
              else if (s is String)
                int.tryParse(s) ?? 2,
          ]
        : defaultBoostSlots;
    final cursor = json['nextCursor'];
    return FeedResponse(
      posts: List<PostDto>.unmodifiable(parsePosts(json['posts'])),
      nextCursor: cursor == null || cursor == '' ? null : cursor.toString(),
      ads: json['ads'] is List
          ? List<AdDto>.unmodifiable([
              for (final a in json['ads'] as List)
                if (a is Map) AdDto.fromJson(Map<String, dynamic>.from(a)),
            ])
          : const [],
      adEvery: adEvery,
      boosts: List<PostDto>.unmodifiable(parsePosts(json['boosts'])),
      boostSlots: List<int>.unmodifiable(slots),
      total: json['total'] is num ? (json['total'] as num).toInt() : null,
      hotMode: hotMode,
    );
  }

  final List<PostDto> posts;

  /// 服务器游标原样透传；null = 没有下一页。
  final String? nextCursor;
  final List<AdDto> ads;
  final int adEvery;

  /// 推流帖（仅推荐档有意义，混排规则见 feed_mix.dart）。
  final List<PostDto> boosts;
  final List<int> boostSlots;

  /// 作者帖子列表总数（GET /api/posts?author= 时）。
  final int? total;

  /// 热门话题档命中 /api/hot-posts 管理员精选时为 true（无分页）。
  final bool hotMode;

  bool get hasMore => nextCursor != null;
}
