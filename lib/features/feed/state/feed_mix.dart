import 'package:flutter/foundation.dart';

import '../data/feed_response.dart';
import '../data/post_dto.dart';

/// 信息流混排纯逻辑（规格 5.2），规则照旧源码：
/// - 动态故事（kind:story / mood:__nova_story__）不进普通列表（75_r7.js）；
/// - 同一原帖的多次转帖只留第一条，跨页用 seen 集合延续（19_feed.js）；
/// - 推流帖仅推荐档，按 boostSlots 插入，已在列表的挪到推流位并标 boosted，
///   不重复出现（77_boost.js withBoosts）；
/// - 广告每 adEvery 条普通帖后插一条，推流帖不计数；帖子不够一轮时
///   末尾放一条；热门话题档不插广告（76_marketing.js withAds/adsOn）。

@immutable
sealed class FeedItem {
  const FeedItem();
  String get key;
}

@immutable
class PostFeedItem extends FeedItem {
  const PostFeedItem(this.postId, {this.boosted = false});
  final String postId;

  /// 推流位帖子（旧版 _bz，卡片显示「曝光中」）。
  final bool boosted;

  @override
  String get key => 'post:$postId';

  @override
  bool operator ==(Object other) =>
      other is PostFeedItem &&
      other.postId == postId &&
      other.boosted == boosted;

  @override
  int get hashCode => Object.hash(postId, boosted);
}

@immutable
class AdFeedItem extends FeedItem {
  const AdFeedItem(this.ad, this.slot);
  final AdDto ad;

  /// 第几条广告（旧版 slot，曝光去重用）。
  final int slot;

  @override
  String get key => 'ad:${ad.id}:$slot';

  @override
  bool operator ==(Object other) =>
      other is AdFeedItem && other.ad.id == ad.id && other.slot == slot;

  @override
  int get hashCode => Object.hash(ad.id, slot);
}

bool isStoryPost(PostDto post) => post.isStory;

/// 转帖去重：同一原帖（repostOf.id 且未删除）只留第一条。
/// [seenRepostOf] 由调用方跨页持有；刷新时传新集合。
List<PostDto> dedupReposts(List<PostDto> posts, Set<String> seenRepostOf) {
  final out = <PostDto>[];
  for (final p in posts) {
    final rp = p.repostOf;
    if (rp != null && !rp.deleted && rp.id.isNotEmpty) {
      if (!seenRepostOf.add(rp.id)) continue;
    }
    out.add(p);
  }
  return out;
}

/// 把分段的 postIds 混排成渲染项。实体缺失的 id 跳过（不造假帖子）。
List<FeedItem> mixFeed({
  required FeedSegment segment,
  required List<String> postIds,
  required PostDto? Function(String id) postById,
  List<AdDto> ads = const [],
  int adEvery = FeedResponse.defaultAdEvery,
  List<PostDto> boosts = const [],
  List<int> boostSlots = FeedResponse.defaultBoostSlots,
  Set<String> hiddenAdIds = const {},
}) {
  // 普通帖（故事隔离、id 去重保序）。
  final seenIds = <String>{};
  var items = <PostFeedItem>[
    for (final id in postIds)
      if (seenIds.add(id) && postById(id) != null && !postById(id)!.isStory)
        PostFeedItem(id),
  ];

  // 推流插入（仅推荐档）。
  if (segment == FeedSegment.recommend && boosts.isNotEmpty) {
    final slots = boostSlots.isEmpty
        ? FeedResponse.defaultBoostSlots
        : boostSlots;
    final done = <String>{};
    var add = 0;
    for (var i = 0; i < boosts.length; i++) {
      final b = boosts[i];
      if (b.id.isEmpty || !done.add(b.id) || b.isStory) continue;
      items = items.where((it) => it.postId != b.id).toList();
      final slot = i < slots.length ? slots[i] : slots.last;
      final at = (slot + add).clamp(0, items.length);
      items.insert(at, PostFeedItem(b.id, boosted: true));
      add++;
    }
  }

  // 广告插入（热门话题档不插；推流帖不计数）。
  final visibleAds = segment == FeedSegment.topic
      ? const <AdDto>[]
      : ads
            .where((a) => a.id.isNotEmpty && !hiddenAdIds.contains(a.id))
            .toList();
  if (visibleAds.isEmpty || items.isEmpty) return List.unmodifiable(items);
  final every = adEvery < 1 ? FeedResponse.defaultAdEvery : adEvery;
  final out = <FeedItem>[];
  var adIndex = 0;
  var normalCount = 0;
  for (final item in items) {
    out.add(item);
    if (item.boosted) continue;
    normalCount++;
    if (adIndex < visibleAds.length && normalCount % every == 0) {
      out.add(AdFeedItem(visibleAds[adIndex], adIndex));
      adIndex++;
    }
  }
  if (adIndex == 0 && items.length < every) {
    out.add(AdFeedItem(visibleAds[0], 0));
  }
  return List.unmodifiable(out);
}
