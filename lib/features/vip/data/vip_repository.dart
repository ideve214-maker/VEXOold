import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import 'vip_dto.dart';

abstract interface class VipRepository {
  Future<VipCatalog> fetchCatalog({CancelToken? cancel});
  Future<VipMe> fetchMe({CancelToken? cancel});
  Future<List<PayOrder>> fetchOrders({CancelToken? cancel});
  Future<PayOrder> createOrder({required String period, required String method});
  Future<PayOrder> submitPaid(
    String orderId, {
    Map<String, dynamic>? receipt,
  });
  Future<PayOrder> fetchOrder(String orderId);
}

/// 路径照 API清单：vip/catalog、vip/me、pay/orders[/:id[/paid]]。
/// 创建订单 provider 固定 'manual_qr'（13_vip.js 实读）；
/// TODO 真实支付渠道/商店支付契约未证实，不编造。
class HttpVipRepository implements VipRepository {
  HttpVipRepository(this._client);
  final AuthenticatedClient _client;

  Map<String, dynamic> _ok(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  PayOrder _order(Map<String, dynamic> json) {
    final order = json['order'];
    if (order is! Map) throw const ApiFailure(0, 'BAD_ORDER');
    return PayOrder.fromJson(Map<String, dynamic>.from(order));
  }

  @override
  Future<VipCatalog> fetchCatalog({CancelToken? cancel}) async =>
      VipCatalog.fromJson(_ok(await _client.get('/api/vip/catalog', cancel: cancel)));

  @override
  Future<VipMe> fetchMe({CancelToken? cancel}) async =>
      VipMe.fromJson(_ok(await _client.get('/api/vip/me', cancel: cancel)));

  @override
  Future<List<PayOrder>> fetchOrders({CancelToken? cancel}) async {
    final json = _ok(await _client.get('/api/pay/orders', cancel: cancel));
    final orders = json['orders'];
    return orders is List
        ? [
            for (final e in orders)
              if (e is Map) PayOrder.fromJson(Map<String, dynamic>.from(e)),
          ]
        : const [];
  }

  @override
  Future<PayOrder> createOrder({
    required String period,
    required String method,
  }) async {
    final reply = await _client.post('/api/pay/orders', body: {
      'period': period,
      'method': method,
      'provider': 'manual_qr',
    });
    return _order(_ok(reply));
  }

  @override
  Future<PayOrder> submitPaid(
    String orderId, {
    Map<String, dynamic>? receipt,
  }) async {
    final reply = await _client.post(
      '/api/pay/orders/${Uri.encodeComponent(orderId)}/paid',
      body: {if (receipt != null) 'receipt': receipt},
    );
    return _order(_ok(reply));
  }

  @override
  Future<PayOrder> fetchOrder(String orderId) async {
    final reply =
        await _client.get('/api/pay/orders/${Uri.encodeComponent(orderId)}');
    return _order(_ok(reply));
  }
}

final vipRepositoryProvider = Provider<VipRepository>(
  (ref) => HttpVipRepository(ref.watch(authenticatedClientProvider)),
);
