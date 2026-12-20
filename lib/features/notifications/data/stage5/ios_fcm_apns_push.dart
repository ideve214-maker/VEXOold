import 'dart:io';
import 'firebase_mobile_push.dart';
import 'push_contract.dart';

/// APNs authentication key/capabilities are deployment prerequisites.
final class IosFcmApnsPush extends FirebaseMobilePush {
  IosFcmApnsPush(super.messaging);
  @override
  PushPlatform get platform {
    if (!Platform.isIOS) throw StateError('FCM_PLATFORM_UNSUPPORTED');
    return PushPlatform.iosFcmApns;
  }

  @override
  Future<void> beforePermission() =>
      messaging.setForegroundNotificationPresentationOptions(
        alert: false,
        badge: false,
        sound: false,
      );
  @override
  Future<bool> platformTokenReady() async =>
      await messaging.getAPNSToken() != null;
}
