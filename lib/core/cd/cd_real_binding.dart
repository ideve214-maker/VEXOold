import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../app/navigation.dart';
import '../../features/auth/session.dart';
import '../../features/relations/state/relations_controller.dart';
import '../../features/feed/data/post_dto.dart';
import '../../features/feed/state/feed_controller.dart';
import '../../features/feed/state/feed_mix.dart';
import '../../features/feed/state/feed_signal_queue.dart';
import '../../features/feed/state/post_actions.dart';
import '../../features/feed/state/post_entities.dart';
import '../media/media_repository.dart';
import '../network/api_client.dart';
import 'cd_api.dart';
import 'cd_binding.dart';

/// 单条实体变化的 Listenable 桥：只转发目标 id 的通知。
class _IdListenable extends ChangeNotifier {
  _IdListenable(this._entities, this._id) {
    _entities.addIdListener(_id, notifyListeners);
  }
  final PostEntities _entities;
  final String _id;
  @override
  void dispose() {
    _entities.removeIdListener(_id, notifyListeners);
    super.dispose();
  }
}

/// 合并适配（阶段2CD）：把 C/D 页面层的 CdBinding 契约接到 A/B 真实
/// FeedController / PostActions / PostEntities。生产组合根与测试 fixture
/// 共用同一构建逻辑，避免两套对接。
CdBinding buildCdBinding({
  required FeedController feed,
  required PostActions actions,
  required PostEntities entities,
  required CdApi api,
  required MediaRepository media,
  FeedSignalQueue? signalQueue,
  void Function(PostDto)? onPublished,
  void Function(String, String)? onInterestHidden,
  void Function(String)? onUser,
  void Function(String)? onReport,
  void Function(String)? onBoost,
  void Function(String, String, String)? onTranslate,
  VoidCallback? onSearch,
  VoidCallback? onNotifications,
  VoidCallback? onWeather,
  VoidCallback? onLocation,
  Future<List<Json>> Function()? tagPeople,
}) {
  final idListenables = <String, _IdListenable>{};
  var adGeneration = 0;
  feed.addListener(() => adGeneration++);
  return CdBinding(
    feed: feed,
    actions: actions,
    entities: entities,
    feedChanges: feed,
    stateOf: feed.stateOf,
    postOf: entities.byId,
    postChanges: (id) =>
        idListenables.putIfAbsent(id, () => _IdListenable(entities, id)),
    decodePost: PostDto.fromJson,
    adoptPost: entities.upsert,
    patchPost: (id, json) {
      entities.patch(id, (cur) {
        List<int>? reactions;
        final raw = json['reactions'];
        if (raw is List) {
          reactions = [
            for (var i = 0; i < 6; i++)
              i < raw.length && raw[i] is num ? (raw[i] as num).toInt() : 0,
          ];
        }
        int? intOf(String key) =>
            json[key] is num ? (json[key] as num).toInt() : null;
        return cur.copyWith(
          text: json['text'] is String ? json['text'] as String : null,
          reactions: reactions,
          myReaction: intOf('myReaction'),
          edited: json['edited'] is bool ? json['edited'] as bool : null,
          commentCount: intOf('commentCount'),
          viewCount: intOf('viewCount'),
          bookmarkCount: intOf('bookmarkCount'),
          savedByMe: json['savedByMe'] is bool
              ? json['savedByMe'] as bool
              : null,
        );
      });
    },
    api: api,
    media: media,
    mixedRows: (segment) => [
      for (final item in feed.itemsFor(segment))
        switch (item) {
          PostFeedItem(:final postId, :final boosted) => FeedPlacement.post(
            postId,
            boosted: boosted,
          ),
          AdFeedItem(:final ad, :final slot) => FeedPlacement.ad(
            '${ad.id}:$slot',
            ad.raw,
          ),
        },
    ],
    storyIds: (segment) => [
      for (final id in feed.stateOf(segment).postIds)
        if (entities.byId(id)?.isStory ?? false) id,
    ],
    isSaved: (id) => entities.byId(id)?.savedByMe,
    removeFromFeed: (id) {
      feed.removePostEverywhere(id);
      entities.remove(id);
    },
    onVisiblePosts: signalQueue == null
        ? null
        : (segment, ids) {
            for (final id in ids) {
              signalQueue.onVisibility(id, 1);
            }
          },
    newPostsCount: (segment) => feed.stateOf(segment).pendingPostIds.length,
    onNewPosts: () {
      for (final segment in FeedSegment.values) {
        feed.applyPending(segment);
      }
    },
    onPublished: (post) {
      entities.upsert(post);
      onPublished?.call(post);
    },
    onInterestHidden: (id, reason) {
      feed.removePostEverywhere(id);
      onInterestHidden?.call(id, reason);
    },
    adGeneration: (_) => adGeneration,
    onAdHidden: feed.hideAd,
    onUser: onUser,
    onReport: onReport,
    onBoost: onBoost,
    onTranslate: onTranslate,
    onSearch: onSearch,
    onNotifications: onNotifications,
    onWeather: onWeather,
    onLocation: onLocation,
    tagPeople: tagPeople,
  );
}

/// 生产组合根：登录后按账号构建 binding；未登录/预览为 null（页面只显示
/// 无网络预览）。账号切换时 provider 重建，旧 DioCdApi 与媒体缓存释放，
/// 绝不跨账号复用。页面级回调经根导航 key 注入真实跳转/对话框；
/// tagPeople 现读好友 controller（不 watch，避免好友变化重建 binding
/// 重置信息流滚动）。onWeather/onLocation 跳天气详情页（定位在页内
/// 点「用我的位置」才申请权限）。
final cdProductionBindingProvider = Provider<CdBinding?>((ref) {
  final session = ref.watch(sessionProvider);
  if (session.phase != SessionPhase.signedIn) return null;
  final accountId = ref.watch(currentAccountIdProvider);
  final api = DioCdApi(
    accountId: accountId,
    bearer: () => ref.read(sessionProvider.notifier).bearer,
    isCurrent: () =>
        ref.read(sessionProvider).phase == SessionPhase.signedIn &&
        ref.read(currentAccountIdProvider) == accountId,
    dio: Dio(
      BaseOptions(
        baseUrl: apiOrigin,
        connectTimeout: const Duration(seconds: 15),
        sendTimeout: const Duration(seconds: 30),
        receiveTimeout: const Duration(seconds: 30),
        followRedirects: false,
      ),
    ),
  );
  final media = MediaRepository(api);
  ref.onDispose(() {
    media.dispose();
    api.dispose();
  });
  return buildCdBinding(
    feed: ref.watch(feedControllerProvider),
    actions: ref.watch(postActionsProvider),
    entities: ref.watch(postEntitiesProvider),
    api: api,
    media: media,
    signalQueue: ref.watch(feedSignalQueueProvider),
    onUser: (id) {
      if (id.isNotEmpty) pushAppRoute('/user/${Uri.encodeComponent(id)}');
    },
    onSearch: () => pushAppRoute('/search'),
    onNotifications: () => pushAppRoute('/notifications'),
    onWeather: () => pushAppRoute('/weather'),
    onLocation: () => pushAppRoute('/weather'),
    onReport: showReportSheet,
    onBoost: (id) => pushAppRoute('/boost?postId=${Uri.encodeComponent(id)}'),
    onTranslate: showTranslateSheet,
    tagPeople: () async {
      final relations = ref.read(relationsControllerProvider);
      await relations.loadFriends();
      return [
        for (final friend in relations.friends)
          {
            'id': friend.userId,
            'displayName': friend.user?.displayName ?? '',
            'username': friend.user?.username ?? '',
          },
      ];
    },
  );
});
