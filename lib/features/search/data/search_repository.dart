import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import 'search_dto.dart';

/// SearchController 依赖的最小接口（测试可注入假实现）。
abstract interface class SearchRepository {
  Future<SearchResults> search(String query, {CancelToken? cancel});
}

/// 搜索接口仓储：GET /api/search?q=（23_notif loadSearch）。
/// q 走 query 编码（Dio），不拼 URL 字符串；token 不进 URL。
class HttpSearchRepository implements SearchRepository {
  HttpSearchRepository(this._client);

  final AuthenticatedClient _client;

  @override
  Future<SearchResults> search(String query, {CancelToken? cancel}) async {
    final reply = await _client.get(
      '/api/search',
      query: {'q': query},
      cancel: cancel,
    );
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return SearchResults.fromJson(reply.json);
  }
}

final searchRepositoryProvider = Provider<SearchRepository>(
  (ref) => HttpSearchRepository(ref.watch(authenticatedClientProvider)),
);
