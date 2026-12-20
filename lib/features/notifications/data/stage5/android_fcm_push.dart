import 'dart:io';
import 'firebase_mobile_push.dart';
import 'push_contract.dart';

/// Firebase.initializeApp with deployment-owned options must already be complete.
final class AndroidFcmPush extends FirebaseMobilePush {
  AndroidFcmPush(super.messaging);
  @override
  PushPlatform get platform {
    if (!Platform.isAndroid) throw StateError('FCM_PLATFORM_UNSUPPORTED');
    return PushPlatform.androidFcm;
  }
}
