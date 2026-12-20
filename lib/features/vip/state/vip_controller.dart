import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/vip_dto.dart';
import '../data/vip_repository.dart';

/// VIP 状态层（阶段6）。账号隔离：provider 随账号重建。
/// 订单状态以服务器回包为准，本地不乐观改状态（付款≠开通，
/// 需管理员核对）；单条 patch 只换目标订单，其余顺序不变。
class VipController extends ChangeNotifier {
  VipController({required this.accountId, required VipRepository repository})
      : _repository = repository;
  final String accountId;
  final VipRepository _repository;

  VipCatalog? _catalog;
  VipMe? _me;
  List<PayOrder> _orders = const [];
  PayOrder? _currentOrder;
  bool _busy = false;
  String? _error;
  bool _disposed = false;

  VipCatalog? get catalog => _catalog;
  VipMe? get me => _me;
  List<PayOrder> get orders => _orders;
  PayOrder? get currentOrder => _currentOrder;
  bool get busy => _busy;
  String? get error => _error;
  bool get isVip => _me?.active ?? false;
  bool flag(String key) => _me?.flag(key) ?? false;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  void _patchOrder(PayOrder order) {
    final index = _orders.indexWhere((o) => o.id == order.id);
    if (index >= 0) {
      final next = List<PayOrder>.of(_orders);
      next[index] = order;
      _orders = List.unmodifiable(next);
    } else {
      _orders = List.unmodifiable([order, ..._orders]);
    }
    if (_currentOrder?.id == order.id) _currentOrder = order;
  }

  Future<bool> load() async {
    if (_busy) return false;
    _busy = true;
    _notify();
    try {
      final results = await Future.wait<Object>([
        _repository.fetchCatalog(),
        _repository.fetchMe(),
        _repository.fetchOrders(),
      ]);
      _catalog = results[0] as VipCatalog;
      _me = results[1] as VipMe;
      _orders = List.unmodifiable(results[2] as List<PayOrder>);
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }

  /// 下单：购买未开放或方式不可用时不发请求、不产生订单。
  Future<bool> createOrder({
    required String period,
    required String method,
  }) async {
    if (_busy) return false;
    final catalog = _catalog;
    if (catalog == null || !catalog.purchaseEnabled) {
      _error = catalog?.purchaseLabel ?? '暂未开放';
      _notify();
      return false;
    }
    if (!catalog.enabledMethods.any((m) => m.id == method)) {
      _error = '当前没有可用的收款方式';
      _notify();
      return false;
    }
    _busy = true;
    _notify();
    try {
      final order =
          await _repository.createOrder(period: period, method: method);
      _patchOrder(order);
      _currentOrder = order;
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }

  /// 提交已付款：仅 pending 可提交；状态迁移以服务器回包为准。
  Future<bool> submitPaid({Map<String, dynamic>? receipt}) async {
    final order = _currentOrder;
    if (_busy || order == null || !order.status.canSubmitPaid) return false;
    if (receipt != null) {
      final err = validateReceipt(
        mime: receipt['mime']?.toString() ?? '',
        bytes: (receipt['bytes'] as num?)?.toInt() ?? 0,
      );
      if (err != null) {
        _error = err;
        _notify();
        return false;
      }
    }
    _busy = true;
    _notify();
    try {
      final body = receipt == null
          ? null
          : <String, dynamic>{
              'mime': receipt['mime'],
              'name': receipt['name'],
              'data': receipt['data'],
            };
      final next = await _repository.submitPaid(order.id, receipt: body);
      _patchOrder(next);
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }

  /// 刷新单条订单并同步会员状态（开通以服务器为准）。
  Future<bool> refreshOrder(String orderId) async {
    try {
      final order = await _repository.fetchOrder(orderId);
      _patchOrder(order);
      _me = await _repository.fetchMe();
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  void selectOrder(PayOrder? order) {
    _currentOrder = order;
    _notify();
  }
}

final vipControllerProvider = ChangeNotifierProvider<VipController>((ref) {
  return VipController(
    accountId: ref.watch(currentAccountIdProvider),
    repository: ref.watch(vipRepositoryProvider),
  );
});
