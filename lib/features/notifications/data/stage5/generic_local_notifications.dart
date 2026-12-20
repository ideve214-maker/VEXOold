import 'dart:async';
import 'dart:convert';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'push_contract.dart';

/// Real local notification calls, verified against plugin 19.4.2 source.
/// Windows identity, icon and GUID are supplied by the actual signed app.
final class GenericLocalNotifications implements PrivateLocalNotifications {
  final FlutterLocalNotificationsPlugin plugin;
  final _opened = StreamController<PrivatePushHint>.broadcast();
  int _nextId = 0;
  bool _initialized = false;
  PrivatePushHint? _coldStart;
  GenericLocalNotifications(this.plugin);
  PrivatePushHint? _parse(String? data) {
    if (data == null) return null;
    try {
      final raw = jsonDecode(data);
      return raw is Map
          ? PrivatePushHint.parse(Map<String, Object?>.from(raw))
          : null;
    } catch (_) {
      return null;
    }
  }

  Future<void> initialize({
    required String androidIcon,
    required String windowsAppUserModelId,
    required String windowsGuid,
  }) async {
    final result = await plugin.initialize(
      InitializationSettings(
        android: AndroidInitializationSettings(androidIcon),
        iOS: const DarwinInitializationSettings(
          requestAlertPermission: false,
          requestBadgePermission: false,
          requestSoundPermission: false,
        ),
        windows: WindowsInitializationSettings(
          appName: 'VEXO',
          appUserModelId: windowsAppUserModelId,
          guid: windowsGuid,
        ),
      ),
      onDidReceiveNotificationResponse: (response) {
        final h = _parse(response.payload);
        if (h != null && !_opened.isClosed) _opened.add(h);
      },
    );
    if (result == false) throw StateError('LOCAL_NOTIFICATION_INIT_FAILED');
    final launch = await plugin.getNotificationAppLaunchDetails();
    if (launch?.didNotificationLaunchApp == true) {
      _coldStart = _parse(launch?.notificationResponse?.payload);
    }
    _initialized = true;
  }

  // Called by composition root after auth; pass through coordinator account check.
  PrivatePushHint? takeInitialHint() {
    final h = _coldStart;
    _coldStart = null;
    return h;
  }

  @override
  Stream<PrivatePushHint> get opened => _opened.stream;
  @override
  Future<void> show(PrivatePushHint hint) async {
    if (!_initialized) throw StateError('LOCAL_NOTIFICATION_NOT_INITIALIZED');
    _nextId = (_nextId + 1) & 0x7fffffff;
    await plugin.show(
      _nextId,
      'VEXO',
      '收到新消息',
      const NotificationDetails(
        android: AndroidNotificationDetails('vexo_private', '私聊通知'),
        iOS: DarwinNotificationDetails(),
      ),
      payload: hint.encode(),
    );
  }

  @override
  Future<void> clear() async {
    _coldStart = null;
    if (_initialized) await plugin.cancelAll();
  }

  Future<void> dispose() async {
    await clear();
    await _opened.close();
  }
}
