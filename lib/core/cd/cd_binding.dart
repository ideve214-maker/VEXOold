import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../features/feed/data/post_dto.dart';
import '../../features/feed/state/feed_controller.dart';
import '../../features/feed/state/post_actions.dart';
import '../../features/feed/state/post_entities.dart';
import '../media/media_repository.dart';
import 'cd_api.dart';
import 'cd_real_binding.dart';
import '../../core/i18n/i18n.dart';

/// Presentation-only placement descriptor, NOT a second post DTO or feed
/// state. The A/B mix result maps to these keys without re-mixing in C/D.
class FeedPlacement {
  const FeedPlacement.post(this.id, {this.boosted = false}) : ad = null;
  const FeedPlacement.ad(this.id, this.ad) : boosted = false;
  final String id;
  final bool boosted;
  final Json? ad;
  String get key => ad == null ? 'post:$id' : 'ad:$id';
}

/// The four given classes and exact methods belong to the other line.
/// Return its actual state object and real entity Listenables here. No cast
/// to a competing DTO, no assumptions about provider names or patch signature.
class CdBinding {
  CdBinding({
    required this.feed,
    required this.actions,
    required this.entities,
    required this.feedChanges,
    required this.stateOf,
    required this.postOf,
    required this.postChanges,
    required this.decodePost,
    required this.adoptPost,
    required this.patchPost,
    required this.api,
    required this.media,
    this.mixedRows,
    this.storyIds,
    this.isSaved,
    this.removeFromFeed,
    this.onUser,
    this.onReport,
    this.onBoost,
    this.onTranslate,
    this.onSearch,
    this.onNotifications,
    this.onWeather,
    this.onLocation,
    this.tagPeople,
    this.postLimit = 280,
    this.onVisiblePosts,
    this.onNewPosts,
    this.onPublished,
    this.onInterestHidden,
    this.categoryOf,
    this.adGeneration,
    this.onAdHidden,
    this.onSdkAd,
    this.newPostsCount,
  });
  final FeedController feed;
  final PostActions actions;
  final PostEntities entities;
  final Listenable feedChanges;
  final Object Function(FeedSegment) stateOf;
  final PostDto? Function(String) postOf;
  final Listenable Function(String) postChanges;
  final PostDto Function(Json) decodePost;
  final void Function(PostDto) adoptPost;
  final void Function(String, Json) patchPost;
  final CdApi api;
  final MediaRepository media;
  final List<FeedPlacement> Function(FeedSegment)? mixedRows;
  final List<String> Function(FeedSegment)? storyIds;
  final bool? Function(String)? isSaved;
  final void Function(String)? removeFromFeed;
  final void Function(String)? onUser, onReport, onBoost;

  /// (kind, id, text)：kind 为 post/comment/feed，text 为待译原文
  /// （feed 级入口 text 为空，只显示事实不发请求）。
  final void Function(String, String, String)? onTranslate;
  final VoidCallback? onSearch, onNotifications, onWeather, onLocation;
  final Future<List<Json>> Function()? tagPeople;
  final int postLimit;
  final void Function(FeedSegment, Set<String>)? onVisiblePosts;
  final VoidCallback? onNewPosts;
  final void Function(PostDto)? onPublished;
  final void Function(String, String)? onInterestHidden;
  final String? Function(String)? categoryOf;
  final int Function(FeedSegment)? adGeneration;
  final void Function(String)? onAdHidden;
  final void Function(Uri)? onSdkAd;
  final int Function(FeedSegment)? newPostsCount;

  String get accountId => api.accountId;
  // The exact state field names are the supplied contract.
  dynamic segmentState(FeedSegment segment) => stateOf(segment);
  List<String> postIds(FeedSegment segment) {
    final dynamic state = stateOf(segment);
    return (state.postIds as Iterable).map((id) => id.toString()).toList();
  }

  List<FeedPlacement> rows(FeedSegment segment) =>
      mixedRows?.call(segment) ??
      postIds(segment).map(FeedPlacement.post).toList();
  Future<PostDto?> fetchPost(String id) async {
    final reply = await api.json(
      'GET',
      '/api/posts/${Uri.encodeComponent(id)}',
    );
    if (reply.status == 404 || reply.status == 410) {
      removeFromFeed?.call(id);
      return null;
    }
    final p = decodePost(object(reply.requireOk()['post'], 'post'));
    if (!api.active) throw const CdFailure(0, '会话已变更');
    if (p.id.toString() != id) throw const FormatException('post.id');
    adoptPost(p);
    return p;
  }
}

/// 默认走生产组合根（登录后真实 A/B 对接）；测试用 override 注入。
final cdBindingProvider = Provider<CdBinding?>(
  (ref) => ref.watch(cdProductionBindingProvider),
);

/// Only presentation helpers for flexible wire nested types. Accesses only
/// the fields enumerated by the user. Map shapes are accepted as source wire.
dynamic authorField(dynamic author, String name) {
  if (author is Map) return author[name];
  return switch (name) {
    'id' => author.id,
    'displayName' => author.displayName,
    'username' => author.username,
    'avatar' => author.avatar,
    'cover' => author.cover,
    'vip' => author.vip,
    'badge' => author.badge,
    'ai' => author.ai,
    _ => null,
  };
}

String authorName(PostDto p) =>
    str(authorField(p.author, 'displayName')).isNotEmpty
    ? str(authorField(p.author, 'displayName'))
    : str(authorField(p.author, 'username'));
String authorId(PostDto p) => idOf(authorField(p.author, 'id')) ?? '';

/// 合并适配：官方内部账号标签只认 badge == 'internal'（与 A/B
/// AuthorDto.officialInternalLabel 一致），ai 标记本身不产生标签。
bool isInternal(PostDto p) => authorField(p.author, 'badge') == 'internal';
bool isStory(PostDto p) => p.kind == 'story' || p.mood == '__nova_story__';
bool isPublicPost(PostDto p) => p.isPublic != false && p.audience == 'public';
DateTime? createdDate(Object? value) {
  if (value is num) return DateTime.fromMillisecondsSinceEpoch(value.toInt());
  if (value is String) {
    final n = int.tryParse(value);
    return n == null
        ? DateTime.tryParse(value)?.toLocal()
        : DateTime.fromMillisecondsSinceEpoch(n);
  }
  if (value is DateTime) return value.toLocal();
  return null;
}

String timeLabel(Object? value) {
  final d = createdDate(value);
  if (d == null) return '';
  final now = DateTime.now(), diff = now.difference(d);
  if (diff.inSeconds < 60) return '刚刚';
  if (diff.inMinutes < 60) return trf('{0} 分钟前', [diff.inMinutes]);
  String z(int n) => n.toString().padLeft(2, '0');
  final hm = '${z(d.hour)}:${z(d.minute)}';
  if (DateUtilsLike.same(now, d)) return trf('今天 {0}', [hm]);
  if (DateUtilsLike.same(now.subtract(const Duration(days: 1)), d)) {
    return trf('昨天 {0}', [hm]);
  }
  return trf('{0}{1}月{2}日 {3}', [d.year == now.year ? "" : trf('{0}年', [d.year]), d.month, d.day, hm]);
}

class DateUtilsLike {
  static bool same(DateTime a, DateTime b) =>
      a.year == b.year && a.month == b.month && a.day == b.day;
}
