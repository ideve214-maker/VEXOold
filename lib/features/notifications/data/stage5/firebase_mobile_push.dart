import 'package:firebase_messaging/firebase_messaging.dart';
import 'push_contract.dart';

/// Shared verified FCM API surface. Subclasses enforce the actual platform.
abstract class FirebaseMobilePush implements PushPlatformPort {
  final FirebaseMessaging messaging;
  FirebaseMobilePush(this.messaging);
  PushPlatform get platform;
  Future<void> beforePermission() async {}
  Future<bool> platformTokenReady() async => true;
  @override
  Future<bool> requestPermission() async {
    // Validate platform before making any SDK calls.
    final checked = platform;
    if (checked == PushPlatform.windowsWns) {
      throw StateError('FCM_PLATFORM_UNSUPPORTED');
    }
    await beforePermission();
    final settings = await messaging.requestPermission(
      alert: true,
      badge: true,
      sound: true,
    );
    return settings.authorizationStatus == AuthorizationStatus.authorized ||
        settings.authorizationStatus == AuthorizationStatus.provisional;
  }

  @override
  Future<PushCredential?> credential() async {
    final p = platform;
    if (!await platformTokenReady()) return null;
    final token = await messaging.getToken();
    return token == null ? null : PushCredential(p, token);
  }

  @override
  Stream<PushCredential> get refreshes =>
      messaging.onTokenRefresh.map((t) => PushCredential(platform, t));
  PrivatePushHint? _parse(RemoteMessage m) =>
      PrivatePushHint.parse(Map<String, Object?>.from(m.data));
  @override
  Stream<PrivatePushHint> get received => FirebaseMessaging.onMessage
      .map(_parse)
      .where((h) => h != null)
      .cast<PrivatePushHint>();
  @override
  Stream<PrivatePushHint> get opened => FirebaseMessaging.onMessageOpenedApp
      .map(_parse)
      .where((h) => h != null)
      .cast<PrivatePushHint>();
  @override
  Future<PrivatePushHint?> initialOpen() async {
    final m = await messaging.getInitialMessage();
    return m == null ? null : _parse(m);
  }

  @override
  Future<void> stop() async {
    await messaging.deleteToken();
  }
}
