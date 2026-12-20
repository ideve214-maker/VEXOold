import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../chat/data/events_client.dart';
import '../../feed/state/post_entities.dart' show currentAccountIdProvider;
import '../data/notification_dto.dart';
import '../data/notification_repository.dart';

/// 通知状态层（阶段5）。
///
/// - 一次取最新 100 条，本机分页（23_notif NOTIF_PAGE=5 实读：
///   默认显示 5 条，加载更多每次 +5）；
/// - 打开即标已读（notifMarkRead 实读），单条 patch 顺序不变，
///   失败回滚未读态；
/// - 未读数以服务器 unread 为准，本地 patch 同步增减；
/// - SSE 新通知事件：旧源码 applyEvent 未见 notification.* 事件
///   （实读确认），本层只预留 [applyServerEvent] 透传刷新入口，
///   TODO 事件名/载荷待样本，不编造。
class NotificationController extends ChangeNotifier {
  NotificationController({
    required this.accountId,
    required NotificationRepository repository,
    this.pageSize = 5,
  }) : _repository = repository;

  final String accountId;
  final NotificationRepository _repository;
  final int pageSize;

  List<AppNotification> _items = const [];
  int _unread = 0;
  int _visibleCount = 0;
  bool _loading = false;
  String? _error;
  bool _disposed = false;

  List<AppNotification> get items => _items;
  List<AppNotification> get visibleItems =>
      _items.take(_visibleCount).toList(growable: false);
  bool get hasMore => _visibleCount < _items.length;
  int get unread => _unread;
  bool get loading => _loading;
  String? get error => _error;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  Future<bool> load() async {
    _loading = true;
    _notify();
    try {
      final result = await _repository.fetch();
      _items = result.notifications;
      _unread = result.unread;
      _visibleCount = pageSize.clamp(0, _items.length);
      _error = null;
      return true;
    } on ApiFailure catch (e) {
      _error = e.code;
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  void loadMore() {
    if (!hasMore) return;
    _visibleCount = (_visibleCount + pageSize).clamp(0, _items.length);
    _notify();
  }

  AppNotification? byId(String id) =>
      _items.where((n) => n.id == id).firstOrNull;

  /// 打开通知：标已读并返回跳转目标（notifOpen 实读）。
  /// 已读 patch 乐观执行，请求失败回滚。
  Future<NotificationTarget?> open(String id) async {
    final i = _items.indexWhere((n) => n.id == id);
    if (i < 0) return null;
    final target = _items[i].target;
    if (_items[i].unread) {
      final before = _items;
      final beforeUnread = _unread;
      final next = [..._items];
      next[i] = next[i].copyWith(read: true);
      _items = next;
      if (_unread > 0) _unread--;
      _notify();
      try {
        await _repository.markRead(id);
      } on ApiFailure catch (e) {
        _items = before;
        _unread = beforeUnread;
        _error = e.code;
        _notify();
      }
    }
    return target;
  }

  Future<bool> markAllRead() async {
    final before = _items;
    final beforeUnread = _unread;
    _items = [for (final n in _items) n.copyWith(read: true)];
    _unread = 0;
    _notify();
    try {
      await _repository.markAllRead();
      return true;
    } on ApiFailure catch (e) {
      _items = before;
      _unread = beforeUnread;
      _error = e.code;
      _notify();
      return false;
    }
  }

  /// SSE 入口预留：未知通知事件不编造处理，仅在收到
  /// notification 前缀事件时触发一次刷新（TODO 待样本定型后收紧）。
  void applyServerEvent(ServerEvent event) {
    if (event.event.startsWith('notification')) {
      load();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

final notificationControllerProvider =
    ChangeNotifierProvider<NotificationController>((ref) {
      final controller = NotificationController(
        accountId: ref.watch(currentAccountIdProvider),
        repository: ref.watch(notificationRepositoryProvider),
      );
      // ChangeNotifierProvider 自动 dispose，勿重复 onDispose。
      return controller;
    });
