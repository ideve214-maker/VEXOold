import 'dart:async';
import 'dart:convert';

enum PushPlatform { androidFcm, iosFcmApns, windowsWns }

final class PushCredential {
  final PushPlatform platform;

  /// FCM token or WNS channel URI. Sensitive; never log or append to URL.
  final String value;
  const PushCredential(this.platform, this.value);
}

final class PrivatePushHint {
  final String eventId, accountBinding;
  const PrivatePushHint(this.eventId, this.accountBinding);

  /// Proposed minimum server schema, not an observed production API.
  static PrivatePushHint? parse(Map<String, Object?> map) {
    if (map.keys.any(
          (k) => !const {'kind', 'eventId', 'accountBinding'}.contains(k),
        ) ||
        map['kind'] != 'private_message') {
      return null;
    }
    final event = map['eventId'], account = map['accountBinding'];
    if (event is! String ||
        account is! String ||
        event.isEmpty ||
        account.isEmpty ||
        event.length > 128 ||
        account.length > 128 ||
        !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(event) ||
        !RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(account)) {
      return null;
    }
    return PrivatePushHint(event, account);
  }

  String encode() => jsonEncode({
    'kind': 'private_message',
    'eventId': eventId,
    'accountBinding': accountBinding,
  });
}

abstract interface class PushPlatformPort {
  Future<bool> requestPermission();
  Future<PushCredential?> credential();
  Stream<PushCredential> get refreshes;
  Stream<PrivatePushHint> get received;
  Stream<PrivatePushHint> get opened;
  Future<PrivatePushHint?> initialOpen();
  Future<void> stop();
}

/// Requires real authenticated registration/解绑 endpoints. Server must enforce
/// account ownership, TTL and idempotent device binding. No endpoint guessed.
abstract interface class PushRegistrationPort {
  Future<void> upsert({
    required String installationId,
    required PushCredential credential,
  });
  Future<void> unregister({required String installationId});
}

final class DisabledPushRegistration implements PushRegistrationPort {
  const DisabledPushRegistration();
  @override
  Future<void> upsert({
    required String installationId,
    required PushCredential credential,
  }) async => throw StateError('PUSH_REGISTRATION_SERVER_UNAVAILABLE');
  @override
  Future<void> unregister({required String installationId}) async =>
      throw StateError('PUSH_REGISTRATION_SERVER_UNAVAILABLE');
}

abstract interface class PrivateLocalNotifications {
  Future<void> show(PrivatePushHint hint);
  Future<void> clear();
  Stream<PrivatePushHint> get opened;
}

abstract interface class PushEventDedupStore {
  /// Atomic claim scoped by accountBinding and purpose ('display' or 'open').
  Future<bool> claim(String accountBinding, String eventId, String purpose);
}
