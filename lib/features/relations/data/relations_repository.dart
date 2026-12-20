import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'relations_dto.dart';

/// 关注写入的最小接口。ProfileController 只依赖这一面，
/// 计数乐观更新与回滚在 profile/state 层。
abstract interface class FollowGateway {
  /// 返回服务器确认的 following 状态；回包缺字段为 null（保留乐观值）。
  Future<bool?> setFollowing(String userId, bool on);
}

/// RelationsController 依赖的最小接口（测试可注入假实现）。
abstract interface class RelationsRepository implements FollowGateway {
  Future<FollowListResult> fetchFollows(
    FollowKind kind, {
    String? userId,
    CancelToken? cancel,
  });
  Future<List<FriendEntry>> fetchFriends({CancelToken? cancel});
  Future<FriendRequestsResult> fetchFriendRequests({CancelToken? cancel});
  Future<void> friendAction(FriendAction action, String userId);
  Future<List<BlockEntry>> fetchBlocks({CancelToken? cancel});
  Future<void> block(String userId);
  Future<void> unblock(String userId);
}

/// 关系接口仓储。路径照 API清单.md：
/// GET /api/follows?kind=&user=、POST /api/follows(/remove)、
/// GET /api/friends(/requests)、POST /api/friends/{request,accept,
/// decline,cancel,remove}、GET/POST /api/blocks、POST /api/blocks/remove。
class HttpRelationsRepository implements RelationsRepository {
  HttpRelationsRepository(this._client);

  final AuthenticatedClient _client;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  @override
  Future<FollowListResult> fetchFollows(
    FollowKind kind, {
    String? userId,
    CancelToken? cancel,
  }) async {
    final reply = await _client.get(
      '/api/follows',
      query: {
        'kind': kind.queryValue,
        // 旧版：自己的列表 user=me 或省略，他人传实际 id。
        if (userId != null) 'user': userId,
      },
      cancel: cancel,
    );
    return FollowListResult.fromJson(_okJson(reply));
  }

  @override
  Future<bool?> setFollowing(String userId, bool on) async {
    final reply = await _client.post(
      on ? '/api/follows' : '/api/follows/remove',
      body: {'userId': userIdBody(userId)},
    );
    final json = _okJson(reply);
    // 旧版 fol：回包 following 布尔与乐观值不一致时以服务器为准纠正。
    return json['following'] is bool ? json['following'] as bool : null;
  }

  @override
  Future<List<FriendEntry>> fetchFriends({CancelToken? cancel}) async {
    final reply = await _client.get('/api/friends', cancel: cancel);
    final json = _okJson(reply);
    final friends = json['friends'];
    return friends is List
        ? List<FriendEntry>.unmodifiable([
            for (final e in friends)
              if (e is Map) FriendEntry.fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
  }

  @override
  Future<FriendRequestsResult> fetchFriendRequests({
    CancelToken? cancel,
  }) async {
    final reply = await _client.get('/api/friends/requests', cancel: cancel);
    return FriendRequestsResult.fromJson(_okJson(reply));
  }

  @override
  Future<void> friendAction(FriendAction action, String userId) async {
    final reply = await _client.post(
      '/api/friends/${action.pathSegment}',
      body: {'userId': userIdBody(userId)},
    );
    _okJson(reply);
  }

  @override
  Future<List<BlockEntry>> fetchBlocks({CancelToken? cancel}) async {
    final reply = await _client.get('/api/blocks', cancel: cancel);
    final json = _okJson(reply);
    final blocks = json['blocks'];
    return blocks is List
        ? List<BlockEntry>.unmodifiable([
            for (final e in blocks)
              if (e is Map) BlockEntry.fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
  }

  @override
  Future<void> block(String userId) async {
    final reply = await _client.post(
      '/api/blocks',
      body: {'userId': userIdBody(userId)},
    );
    _okJson(reply);
  }

  @override
  Future<void> unblock(String userId) async {
    final reply = await _client.post(
      '/api/blocks/remove',
      body: {'userId': userIdBody(userId)},
    );
    _okJson(reply);
  }
}

final relationsRepositoryProvider = Provider<RelationsRepository>(
  (ref) => HttpRelationsRepository(ref.watch(authenticatedClientProvider)),
);
