import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'saved_dto.dart';

/// SavedController 依赖的最小接口（测试可注入假实现）。
abstract interface class SavedRepository {
  Future<SavedListResult> fetchSaved({String? cursor, CancelToken? cancel});
  Future<SaveResult> save({
    required String kind,
    required String target,
    String title,
    String excerpt,
  });
  Future<UnsaveResult> unsave({String? id, String? kind, String? target});
}

/// 收藏接口仓储。路径照 API清单.md：GET/POST /api/me/saved、
/// POST /api/me/saved/remove（{id} 或 {kind,target}）。
/// 帖子收藏的乐观翻转在 feed/state/post_actions.dart（既有实现），
/// 本层只做收藏列表页的数据与计数回包解析，语义与之一致：
/// excerpt 截 200 字、取消 404 视为已取消、bookmarkCount 以服务器为准。
class HttpSavedRepository implements SavedRepository {
  HttpSavedRepository(this._client);

  final AuthenticatedClient _client;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  @override
  Future<SavedListResult> fetchSaved({
    String? cursor,
    CancelToken? cancel,
  }) async {
    final reply = await _client.get(
      '/api/me/saved',
      // TODO cursor 参数未证实：仅在服务器先给了 nextCursor 时回传。
      query: {if (cursor != null) 'cursor': cursor},
      cancel: cancel,
    );
    return SavedListResult.fromJson(_okJson(reply));
  }

  @override
  Future<SaveResult> save({
    required String kind,
    required String target,
    String title = '',
    String excerpt = '',
  }) async {
    final reply = await _client.post(
      '/api/me/saved',
      body: {
        'kind': kind,
        'target': target,
        'title': title,
        'excerpt': excerpt.length > 200 ? excerpt.substring(0, 200) : excerpt,
      },
    );
    final json = _okJson(reply);
    final item = json['item'];
    return SaveResult(
      item: item is Map
          ? SavedItem.fromJson(Map<String, dynamic>.from(item))
          : null,
      existed: profileBool(json['existed']),
      count: profileIntOrNull(json['count']),
      limit: profileIntOrNull(json['limit']),
      bookmarkCount: profileIntOrNull(json['bookmarkCount']),
    );
  }

  @override
  Future<UnsaveResult> unsave({
    String? id,
    String? kind,
    String? target,
  }) async {
    final reply = await _client.post(
      '/api/me/saved/remove',
      body: id != null ? {'id': id} : {'kind': kind, 'target': target},
    );
    if (reply.status == 404) return const UnsaveResult();
    final json = _okJson(reply);
    final removed = json['removed'];
    return UnsaveResult(
      removed: removed is Map
          ? SavedItem.fromJson(Map<String, dynamic>.from(removed))
          : null,
      count: profileIntOrNull(json['count']),
      bookmarkCount: profileIntOrNull(json['bookmarkCount']),
    );
  }
}

final savedRepositoryProvider = Provider<SavedRepository>(
  (ref) => HttpSavedRepository(ref.watch(authenticatedClientProvider)),
);
