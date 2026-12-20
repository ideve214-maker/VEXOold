import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../feed/data/feed_response.dart';
import 'profile_dto.dart';

/// ProfileController 依赖的最小接口（测试可注入假实现）。
abstract interface class ProfileRepository {
  Future<ProfileDto> fetchMe({CancelToken? cancel});
  Future<ProfileDto> fetchUser(String userId, {CancelToken? cancel});
  Future<FeedResponse> fetchAuthorPosts(
    String authorId, {
    String? cursor,
    CancelToken? cancel,
  });
  Future<VipStatusDto> fetchVipMe({CancelToken? cancel});
  Future<ProfileDto?> updateProfile(EditProfileInput input);
  Future<ProfileDto?> updateLook(LookInput input);
}

/// 资料接口仓储。路径照 API清单.md 与旧源码调用点：
/// GET /api/me、GET /api/users/:id、GET /api/posts?author=、
/// GET /api/vip/me、POST /api/me/profile、POST /api/me/look。
/// origin 恒 https://47.239.0.90、token 只进 Authorization 头
/// （AuthenticatedClient / ApiClient 双保险），本层不拼 URL。
class HttpProfileRepository implements ProfileRepository {
  HttpProfileRepository(this._client);

  final AuthenticatedClient _client;

  static const int authorPostsLimit = 50;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  ProfileDto _userFrom(Map<String, dynamic> json) {
    final user = json['user'];
    if (user is Map) {
      return ProfileDto.fromUserJson(Map<String, dynamic>.from(user));
    }
    throw const ApiFailure(200, 'BAD_RESPONSE');
  }

  @override
  Future<ProfileDto> fetchMe({CancelToken? cancel}) async {
    final reply = await _client.get('/api/me', cancel: cancel);
    return _userFrom(_okJson(reply));
  }

  /// 他人资料。403/404 按旧版 loadUserCard 返回 hidden 资料（隐私/拉黑/
  /// 不存在），不抛异常；401/503/网络失败抛 ApiFailure，上层保留旧状态。
  /// TODO 403 与 404 的确切语义划分待样本，hiddenCode 原样透传。
  @override
  Future<ProfileDto> fetchUser(String userId, {CancelToken? cancel}) async {
    final reply = await _client.get(
      '/api/users/${checkedUserId(userId)}',
      cancel: cancel,
    );
    if (reply.status == 403 || reply.status == 404) {
      final error = reply.json['error'];
      final message = error is Map ? error['message']?.toString() : null;
      return ProfileDto.hidden(userId, code: reply.errorCode, message: message);
    }
    return _userFrom(_okJson(reply));
  }

  /// 作者帖子（19_feed loadProfilePosts：limit=50 + cursor，带 total）。
  @override
  Future<FeedResponse> fetchAuthorPosts(
    String authorId, {
    String? cursor,
    CancelToken? cancel,
  }) async {
    final reply = await _client.get(
      '/api/posts',
      query: {
        'author': authorId,
        'limit': authorPostsLimit,
        if (cursor != null) 'cursor': cursor,
      },
      cancel: cancel,
    );
    return FeedResponse.fromJson(_okJson(reply));
  }

  @override
  Future<VipStatusDto> fetchVipMe({CancelToken? cancel}) async {
    final reply = await _client.get('/api/vip/me', cancel: cancel);
    return VipStatusDto.fromJson(_okJson(reply));
  }

  /// 编辑资料。回包带 user 时返回新资料；缺失返回 null，上层保留本地值。
  @override
  Future<ProfileDto?> updateProfile(EditProfileInput input) async {
    final reply = await _client.post('/api/me/profile', body: input.toJson());
    final json = _okJson(reply);
    final user = json['user'];
    return user is Map
        ? ProfileDto.fromUserJson(Map<String, dynamic>.from(user))
        : null;
  }

  /// 头像/封面。回包形态照 saveMyLook：{user?, profile?{avatar,cover}}；
  /// 只带 profile 时 TODO 无法拼完整资料，返回 null 由上层重新 fetchMe。
  @override
  Future<ProfileDto?> updateLook(LookInput input) async {
    final reply = await _client.post('/api/me/look', body: input.toJson());
    final json = _okJson(reply);
    final user = json['user'];
    return user is Map
        ? ProfileDto.fromUserJson(Map<String, dynamic>.from(user))
        : null;
  }
}

final profileRepositoryProvider = Provider<ProfileRepository>(
  (ref) => HttpProfileRepository(ref.watch(authenticatedClientProvider)),
);
