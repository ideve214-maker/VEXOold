import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../chat/data/chat_dto.dart' show chatIntOrNull, checkedChatId;
import 'notification_dto.dart';

/// 通知仓储（阶段5）。路径照 API清单.md 与 23_notif.js 实读：
/// - GET /api/notifications?limit=100（无游标，一次取最新 100 本机分页）
/// - POST /api/notifications/:id/read
/// - POST /api/notifications/read-all
/// 推送注册接口旧源码未发现，不编造路径（见 PushRegistration 抽象）。

abstract interface class NotificationRepository {
  Future<({List<AppNotification> notifications, int unread})> fetch({
    int limit = 100,
    CancelToken? cancel,
  });
  Future<void> markRead(String id);
  Future<void> markAllRead();
}

class HttpNotificationRepository implements NotificationRepository {
  HttpNotificationRepository(this._client);

  final AuthenticatedClient _client;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  @override
  Future<({List<AppNotification> notifications, int unread})> fetch({
    int limit = 100,
    CancelToken? cancel,
  }) async {
    final json = _okJson(
      await _client.get(
        '/api/notifications',
        query: {'limit': limit},
        cancel: cancel,
      ),
    );
    final list = json['notifications'] is List
        ? [
            for (final e in json['notifications'] as List)
              if (e is Map)
                AppNotification.fromJson(Map<String, dynamic>.from(e)),
          ]
        : const <AppNotification>[];
    return (
      notifications: list,
      unread:
          chatIntOrNull(json['unread']) ?? list.where((n) => n.unread).length,
    );
  }

  @override
  Future<void> markRead(String id) async {
    _okJson(
      await _client.post(
        '/api/notifications/${checkedChatId(id)}/read',
        body: const {},
      ),
    );
  }

  @override
  Future<void> markAllRead() async {
    _okJson(await _client.post('/api/notifications/read-all', body: const {}));
  }
}

enum PushPlatform { fcm, apns, wns }

/// 系统推送注册抽象（阶段5 TODO 阻断项）。
///
/// 旧源码与 API清单均未发现 FCM/APNs/WNS 注册/解绑接口，
/// notifkit 已停、投递未验证（规格 1.5/三节阶段5）。
/// 本接口只定义形状，生产实现必须等服务端注册契约确认后落地，
/// 不得自行编造路径；当前注入 [UnavailablePushRegistration]。
abstract interface class PushRegistration {
  Future<bool> get isAvailable;

  /// 注册本机推送 token（token 只进请求体，永不进 URL/日志）。
  Future<void> register(PushPlatform platform, String deviceToken);

  /// 退出账号时解绑（账号隔离，防串号推送）。
  Future<void> unregister(PushPlatform platform);
}

class UnavailablePushRegistration implements PushRegistration {
  const UnavailablePushRegistration();

  @override
  Future<bool> get isAvailable async => false;

  @override
  Future<void> register(PushPlatform platform, String deviceToken) async {
    throw const ApiFailure(0, 'PUSH_REGISTRATION_UNAVAILABLE');
  }

  @override
  Future<void> unregister(PushPlatform platform) async {
    // 未注册过则无事可做，退出流程不因此失败。
  }
}

/// 测试 fake：记录调用，不发网络。
class FakePushRegistration implements PushRegistration {
  final List<(PushPlatform, String)> registrations = [];
  final List<PushPlatform> unregistrations = [];

  @override
  Future<bool> get isAvailable async => true;

  @override
  Future<void> register(PushPlatform platform, String deviceToken) async {
    registrations.add((platform, deviceToken));
  }

  @override
  Future<void> unregister(PushPlatform platform) async {
    unregistrations.add(platform);
  }
}

final notificationRepositoryProvider = Provider<NotificationRepository>(
  (ref) => HttpNotificationRepository(ref.watch(authenticatedClientProvider)),
);

final pushRegistrationProvider = Provider<PushRegistration>(
  (ref) => const UnavailablePushRegistration(),
);
