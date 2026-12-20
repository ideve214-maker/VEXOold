import 'dart:async';
import 'push_contract.dart';

/// Local abstraction, not an invented Windows API. Real implementation must be
/// native packaged Windows App SDK/WinRT code; no WNS channel until validated.
abstract interface class WnsNativePort {
  Future<bool> requestPermission();
  Future<String?> channelUri();
  Stream<String> get channelChanges;
  Stream<Map<String, Object?>> get notifications;
  Stream<Map<String, Object?>> get activations;
  Future<Map<String, Object?>?> initialActivation();
  Future<void> closeChannel();
}

final class WindowsWnsPush implements PushPlatformPort {
  final WnsNativePort? native;
  WindowsWnsPush({this.native});
  WnsNativePort get _port =>
      native ?? (throw StateError('WNS_NATIVE_NOT_VERIFIED'));
  @override
  Future<bool> requestPermission() => _port.requestPermission();
  @override
  Future<PushCredential?> credential() async {
    final c = await _port.channelUri();
    if (c == null) return null;
    final u = Uri.tryParse(c);
    if (u == null ||
        u.scheme != 'https' ||
        u.host.isEmpty ||
        u.userInfo.isNotEmpty) {
      throw StateError('WNS_CHANNEL_INVALID');
    }
    return PushCredential(PushPlatform.windowsWns, c);
  }

  @override
  Stream<PushCredential> get refreshes => _port.channelChanges.map((c) {
    final u = Uri.tryParse(c);
    if (u == null ||
        u.scheme != 'https' ||
        u.host.isEmpty ||
        u.userInfo.isNotEmpty) {
      throw StateError('WNS_CHANNEL_INVALID');
    }
    return PushCredential(PushPlatform.windowsWns, c);
  });
  @override
  Stream<PrivatePushHint> get received => _port.notifications
      .map(PrivatePushHint.parse)
      .where((h) => h != null)
      .cast<PrivatePushHint>();
  @override
  Stream<PrivatePushHint> get opened => _port.activations
      .map(PrivatePushHint.parse)
      .where((h) => h != null)
      .cast<PrivatePushHint>();
  @override
  Future<PrivatePushHint?> initialOpen() async {
    final m = await _port.initialActivation();
    return m == null ? null : PrivatePushHint.parse(m);
  }

  @override
  Future<void> stop() async {
    if (native != null) await native!.closeChannel();
  }
}
