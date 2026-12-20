import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'boost_dto.dart';

abstract interface class BoostRepository {
  Future<BoostCatalog> fetchCatalog({CancelToken? cancel});
  Future<List<BoostOrder>> fetchOrders(String postId, {CancelToken? cancel});
  Future<BoostOrder> createOrder({
    required String postId,
    required String planId,
    required String method,
  });
  Future<BoostOrder> submitPaid(String orderId);
}

/// 路径照 API清单：boost/catalog、boost/orders?postId=、POST boost/orders
/// {postId,planId,method}、boost/orders/:id/paid。无取消接口。
class HttpBoostRepository implements BoostRepository {
  HttpBoostRepository(this._client);
  final AuthenticatedClient _client;

  Map<String, dynamic> _ok(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  BoostOrder _order(Map<String, dynamic> json) {
    final order = json['order'];
    if (order is! Map) throw const ApiFailure(0, 'BAD_ORDER');
    return BoostOrder.fromJson(Map<String, dynamic>.from(order));
  }

  @override
  Future<BoostCatalog> fetchCatalog({CancelToken? cancel}) async =>
      BoostCatalog.fromJson(
          _ok(await _client.get('/api/boost/catalog', cancel: cancel)));

  @override
  Future<List<BoostOrder>> fetchOrders(
    String postId, {
    CancelToken? cancel,
  }) async {
    final json = _ok(await _client.get(
      '/api/boost/orders',
      query: {'postId': postId},
      cancel: cancel,
    ));
    final orders = json['orders'];
    return orders is List
        ? [
            for (final e in orders)
              if (e is Map) BoostOrder.fromJson(Map<String, dynamic>.from(e)),
          ]
        : const [];
  }

  @override
  Future<BoostOrder> createOrder({
    required String postId,
    required String planId,
    required String method,
  }) async {
    final reply = await _client.post('/api/boost/orders', body: {
      'postId': userIdBody(postId),
      'planId': userIdBody(planId),
      'method': method,
    });
    return _order(_ok(reply));
  }

  @override
  Future<BoostOrder> submitPaid(String orderId) async {
    final reply = await _client.post(
      '/api/boost/orders/${Uri.encodeComponent(orderId)}/paid',
      body: const {},
    );
    return _order(_ok(reply));
  }
}

final boostRepositoryProvider = Provider<BoostRepository>(
  (ref) => HttpBoostRepository(ref.watch(authenticatedClientProvider)),
);
