import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import 'feed_response.dart';
import 'post_dto.dart';

/// FeedController 依赖的最小接口（测试可注入假实现）。
abstract interface class FeedRepository {
  Future<FeedResponse> fetchFeed(
    FeedSegment segment, {
    String? cursor,
    CancelToken? cancel,
  });
}

/// PostActions 依赖的最小接口（测试可注入假实现）。
abstract interface class PostActionRepository {
  /// 返回服务器确认的 reactions/myReaction；回包缺字段时为 null，
  /// 上层保留乐观值，不凭空改计数（规格 5.2）。
  Future<({List<int>? reactions, int? myReaction})> react(
    String postId,
    int index,
  );
  Future<int?> savePost(PostDto post);
  Future<int?> unsavePost(String postId);
  Future<void> deletePost(String postId);
  Future<PostDto?> editPost(String postId, String text);
  Future<int?> viewPost(String postId);
}

/// 帖子接口仓储。路径/参数照 API清单.md 与旧源码调用点：
/// 首屏 limit=50、翻页 limit=20、热门 /api/hot-posts?limit=20 空则回退 topic。
/// 非 200 抛 ApiFailure(status, errorCode)，取消/网络失败由
/// AuthenticatedClient 抛 ApiFailure(0, ...)，上层据此保留已有列表。
class PostRepository implements FeedRepository, PostActionRepository {
  PostRepository(this._client);

  final AuthenticatedClient _client;

  static const int firstPageLimit = 50;
  static const int nextPageLimit = 20;
  static const int hotLimit = 20;

  /// 帖子 id 只允许旧版已见形态（数字或 po_xxx 类）；含特殊字符的 id
  /// TODO 待样本确认编码方式，先拒绝而不是拼出非法路径。
  static String _checkedId(String id) {
    if (!RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(id)) {
      throw ArgumentError('Unsupported post id: $id');
    }
    return id;
  }

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  @override
  Future<FeedResponse> fetchFeed(
    FeedSegment segment, {
    String? cursor,
    CancelToken? cancel,
  }) async {
    // 热门话题：先取管理员精选，一条都没有或接口不可用时回退 topic 档
    // （19_feed.js loadFeed）。精选无分页，cursor 恒 null。
    if (segment == FeedSegment.topic && cursor == null) {
      try {
        final hot = await _client.get(
          '/api/hot-posts',
          query: {'limit': hotLimit},
          cancel: cancel,
        );
        if (hot.ok) {
          final parsed = FeedResponse.fromJson(hot.json, hotMode: true);
          if (parsed.posts.isNotEmpty) {
            return FeedResponse(
              posts: parsed.posts,
              ads: parsed.ads,
              adEvery: parsed.adEvery,
              boosts: parsed.boosts,
              boostSlots: parsed.boostSlots,
              hotMode: true,
            );
          }
        }
      } on ApiFailure catch (e) {
        if (e.code == 'CANCELLED') rethrow;
        // 热门接口失败不阻断：回退普通 topic 请求（旧版行为）。
      }
    }
    final reply = await _client.get(
      '/api/posts',
      query: {
        'limit': cursor == null ? firstPageLimit : nextPageLimit,
        'feed': segment.queryValue,
        if (cursor != null) 'cursor': cursor,
      },
      cancel: cancel,
    );
    return FeedResponse.fromJson(_okJson(reply));
  }

  /// 作者主页帖子（GET /api/posts?author=&limit=50，带 total）。
  Future<FeedResponse> fetchAuthorPosts(
    String authorId, {
    String? cursor,
    CancelToken? cancel,
  }) async {
    final reply = await _client.get(
      '/api/posts',
      query: {
        'author': authorId,
        'limit': firstPageLimit,
        if (cursor != null) 'cursor': cursor,
      },
      cancel: cancel,
    );
    return FeedResponse.fromJson(_okJson(reply));
  }

  /// 详情。404 抛 ApiFailure(404, ...)，上层据此清理实体。
  Future<PostDto> fetchPost(String postId, {CancelToken? cancel}) async {
    final reply = await _client.get(
      '/api/posts/${_checkedId(postId)}',
      cancel: cancel,
    );
    final json = _okJson(reply);
    final post = json['post'];
    // TODO: 详情回包是 {post:{...}} 还是帖子对象本身未证实（旧版 loadComments
    // 不取详情体）；两种都兼容，待脱敏样本定型后收紧。
    if (post is Map) return PostDto.fromJson(Map<String, dynamic>.from(post));
    return PostDto.fromJson(json);
  }

  /// 发帖（P2-D 用）。body 字段照 publishPost：text, clientId 及可选
  /// audience/mood/location/tagged/media/kind/poll/activity/repostOf。
  Future<PostDto> createPost(
    Map<String, dynamic> body, {
    CancelToken? cancel,
  }) async {
    final reply = await _client.post('/api/posts', body: body, cancel: cancel);
    final json = _okJson(reply);
    final post = json['post'];
    if (post is Map) return PostDto.fromJson(Map<String, dynamic>.from(post));
    throw const ApiFailure(200, 'BAD_RESPONSE');
  }

  @override
  Future<({List<int>? reactions, int? myReaction})> react(
    String postId,
    int index,
  ) async {
    final reply = await _client.post(
      '/api/posts/${_checkedId(postId)}/react',
      body: {'index': index},
    );
    final json = _okJson(reply);
    List<int>? reactions;
    if (json['reactions'] is List) {
      reactions = List<int>.filled(6, 0);
      final raw = json['reactions'] as List;
      for (var i = 0; i < raw.length && i < 6; i++) {
        reactions[i] = raw[i] is num ? (raw[i] as num).toInt() : 0;
      }
      reactions = List<int>.unmodifiable(reactions);
    }
    final my = json['myReaction'];
    return (reactions: reactions, myReaction: my is num ? my.toInt() : null);
  }

  @override
  Future<PostDto?> editPost(String postId, String text) async {
    final reply = await _client.post(
      '/api/posts/${_checkedId(postId)}/edit',
      body: {'text': text},
    );
    final json = _okJson(reply);
    final post = json['post'];
    return post is Map
        ? PostDto.fromJson(Map<String, dynamic>.from(post))
        : null;
  }

  @override
  Future<void> deletePost(String postId) async {
    final reply = await _client.post(
      '/api/posts/${_checkedId(postId)}/delete',
      body: {},
    );
    _okJson(reply);
  }

  @override
  Future<int?> viewPost(String postId) async {
    final reply = await _client.post(
      '/api/posts/${_checkedId(postId)}/view',
      body: {},
    );
    if (!reply.ok) return null;
    final n = reply.json['viewCount'];
    return n is num ? n.toInt() : null;
  }

  /// 收藏。body 照 14_saved.js saveItem：{kind:'post',target,title,excerpt}，
  /// excerpt 截 200 字（savp）。返回服务器 bookmarkCount（可能缺失）。
  @override
  Future<int?> savePost(PostDto post) async {
    final text = post.text;
    final reply = await _client.post(
      '/api/me/saved',
      body: {
        'kind': 'post',
        'target': post.id,
        'title': post.author.displayLabel,
        'excerpt': text.length > 200 ? text.substring(0, 200) : text,
      },
    );
    final json = _okJson(reply);
    final n = json['bookmarkCount'];
    return n is num ? n.toInt() : null;
  }

  /// 取消收藏。404 视为已取消（旧版 savp 同处理），返回 bookmarkCount。
  @override
  Future<int?> unsavePost(String postId) async {
    final reply = await _client.post(
      '/api/me/saved/remove',
      body: {'kind': 'post', 'target': postId},
    );
    if (reply.status == 404) return null;
    final json = _okJson(reply);
    final n = json['bookmarkCount'];
    return n is num ? n.toInt() : null;
  }
}

final postRepositoryProvider = Provider<PostRepository>(
  (ref) => PostRepository(ref.watch(authenticatedClientProvider)),
);
