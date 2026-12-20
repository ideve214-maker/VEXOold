import 'dart:io';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import '../../../../notifications/data/stage5/android_fcm_push.dart';
import '../../../../notifications/data/stage5/ios_fcm_apns_push.dart';
import '../../../../notifications/data/stage5/windows_wns_push.dart';
import '../../../../notifications/data/stage5/wns_method_channel.dart';
import '../../../../notifications/data/stage5/generic_local_notifications.dart';
import '../../../../notifications/data/stage5/https_push_registration.dart';
import '../../../../notifications/data/stage5/push_contract.dart';
import '../../../../notifications/data/stage5/push_coordinator.dart';
import 'runtime.dart';

/// Deployment-owned configuration. Never obtain registration endpoints from a push.
final class PushSetup {
  final String installId,
      binding,
      upsertPath,
      unbindPath,
      androidIcon,
      windowsAppId,
      windowsGuid;
  final Future<void> Function() initializeFirebase;
  final Future<String?> Function(String account, String opaqueEvent)
  resolveAllowedConversation;
  final void Function(String conversationId) openExistingChat;
  final bool windowsNativeVerified,
      serverContractVerified,
      iosRegistrantVerified;
  final String accountId;
  const PushSetup({
    required this.accountId,
    this.serverContractVerified = false,
    this.iosRegistrantVerified = false,
    required this.installId,
    required this.binding,
    required this.upsertPath,
    required this.unbindPath,
    required this.androidIcon,
    required this.windowsAppId,
    required this.windowsGuid,
    required this.initializeFirebase,
    required this.resolveAllowedConversation,
    required this.openExistingChat,
    this.windowsNativeVerified = false,
  });
}

final class AccountPush {
  final Stage5Account account;
  final PushSetup setup;
  PushCoordinator? _coordinator;
  GenericLocalNotifications? _local;
  bool _closed = false;
  AccountPush(this.account, this.setup);
  Future<void>? _starting;
  Future<void> start() => _starting ??= _start();
  void _guard() {
    if (_closed ||
        !account.active ||
        !account.config.flags.push ||
        !setup.serverContractVerified ||
        setup.accountId != account.config.id ||
        setup.binding != account.config.pushBinding ||
        setup.binding.isEmpty ||
        setup.installId.isEmpty) {
      throw StateError('PUSH_NOT_VERIFIED');
    }
  }

  Future<void> _start() async {
    _guard();
    final PushPlatformPort port;
    if (Platform.isWindows) {
      if (!setup.windowsNativeVerified) {
        throw StateError('WNS_NATIVE_NOT_VERIFIED');
      }
      port = WindowsWnsPush(native: WnsMethodChannelPort(nativeVerified: true));
    } else if (Platform.isIOS && !setup.iosRegistrantVerified) {
      // The iOS registrant excludes automatic APNs registration until a
      // verified opt-in lifecycle is available. Never call a missing plugin.
      throw StateError('APNS_NATIVE_REGISTRATION_DISABLED');
    } else if (Platform.isAndroid || Platform.isIOS) {
      await setup.initializeFirebase();
      _guard();
      port = Platform.isIOS
          ? IosFcmApnsPush(FirebaseMessaging.instance)
          : AndroidFcmPush(FirebaseMessaging.instance);
    } else {
      throw StateError('PUSH_PLATFORM_UNSUPPORTED');
    }
    final local = GenericLocalNotifications(FlutterLocalNotificationsPlugin());
    _local = local;
    await local.initialize(
      androidIcon: setup.androidIcon,
      windowsAppUserModelId: setup.windowsAppId,
      windowsGuid: setup.windowsGuid,
    );
    _guard();
    final c = PushCoordinator(
      platform: port,
      registry: HttpsPushRegistration(
        account.http,
        upsertPath: setup.upsertPath,
        unregisterPath: setup.unbindPath,
        confirmed: account.config.flags.push,
      ),
      local: local,
      dedup: account.stores,
      serverContractVerified: setup.serverContractVerified,
      openAuthorizedEvent: (event) async {
        _guard();
        final id = await setup.resolveAllowedConversation(
          account.config.id,
          event,
        );
        _guard();
        if (id != null && id.isNotEmpty) setup.openExistingChat(id);
      },
    );
    _coordinator = c;
    await c.start(
      accountBinding: setup.binding,
      installationId: setup.installId,
    );
    _guard();
    final hint = local.takeInitialHint();
    if (hint != null) await c.handleLocalInitialOpen(hint);
  }

  Future<void>? _closing;
  Future<void> close() => _closing ??= _close();
  Future<void> _close() async {
    _closed = true;
    try {
      await _coordinator?.dispose();
    } finally {
      await _local?.dispose();
    }
  }
}
