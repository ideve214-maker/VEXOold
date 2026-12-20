import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/boost_dto.dart';
import '../data/boost_repository.dart';

/// 推广状态层（阶段6），按账号隔离、按帖子加载。
/// 状态以服务器为准；单条 patch 不动其余顺序。
class BoostController extends ChangeNotifier {
  BoostController({required this.accountId, required BoostRepository repository})
      : _repository = repository;
  final String accountId;
  final BoostRepository _repository;

  String? _postId;
  BoostCatalog? _catalog;
  List<BoostOrder> _orders = const [];
  BoostOrder? _currentOrder;
  String? _selectedPlanId;
  String? _selectedMethodId;
  bool _busy = false;
  String? _error;
  bool _disposed = false;

  String? get postId => _postId;
  BoostCatalog? get catalog => _catalog;
  List<BoostOrder> get orders => _orders;
  BoostOrder? get currentOrder => _currentOrder;
  String? get selectedPlanId => _selectedPlanId;
  String? get selectedMethodId => _selectedMethodId;
  bool get busy => _busy;
  String? get error => _error;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  void _patchOrder(BoostOrder order) {
    final index = _orders.indexWhere((o) => o.id == order.id);
    if (index >= 0) {
      final next = List<BoostOrder>.of(_orders);
      next[index] = order;
      _orders = List.unmodifiable(next);
    } else {
      _orders = List.unmodifiable([order, ..._orders]);
    }
    if (_currentOrder?.id == order.id) _currentOrder = order;
  }

  Future<bool> load(String postId) async {
    if (_busy) return false;
    _busy = true;
    _postId = postId;
    _currentOrder = null;
    _notify();
    try {
      final results = await Future.wait<Object>([
        _repository.fetchCatalog(),
        _repository.fetchOrders(postId),
      ]);
      _catalog = results[0] as BoostCatalog;
      _orders = List.unmodifiable(results[1] as List<BoostOrder>);
      _selectedPlanId = _catalog!.defaultPlanId;
      _selectedMethodId = _catalog!.defaultMethodId;
      for (final o in _orders) {
        if (o.status.isOpen) {
          _currentOrder = o;
          break;
        }
      }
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

  void selectPlan(String planId) {
    _selectedPlanId = planId;
    _notify();
  }

  void selectMethod(String methodId) {
    _selectedMethodId = methodId;
    _notify();
  }

  Future<bool> createOrder() async {
    final postId = _postId;
    final planId = _selectedPlanId;
    final method = _selectedMethodId;
    if (_busy || postId == null || planId == null || method == null) {
      return false;
    }
    if (!(_catalog?.enabled ?? false)) {
      _error = '推流暂未开放';
      _notify();
      return false;
    }
    _busy = true;
    _notify();
    try {
      final order = await _repository.createOrder(
        postId: postId,
        planId: planId,
        method: method,
      );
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

  Future<bool> submitPaid(String orderId) async {
    final order = _orders.where((o) => o.id == orderId).firstOrNull;
    if (_busy || order == null || !order.status.canSubmitPaid) return false;
    _busy = true;
    _notify();
    try {
      _patchOrder(await _repository.submitPaid(orderId));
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

  /// API清单无取消订单接口，旧版亦无取消入口：不编造路径。
  /// TODO 服务器若提供取消契约再接入。
  Future<bool> cancelOrder(String orderId) async {
    _error = '当前不支持取消推广订单';
    _notify();
    return false;
  }
}

final boostControllerProvider = ChangeNotifierProvider<BoostController>((ref) {
  return BoostController(
    accountId: ref.watch(currentAccountIdProvider),
    repository: ref.watch(boostRepositoryProvider),
  );
});
