import 'dart:io';
import 'package:flutter/services.dart';
import 'windows_wns_push.dart';

/// Application-owned method channel ABI. NOT a Microsoft SDK interface.
/// Default disabled; the WinRT native counterpart is a separate verification gate.
final class WnsMethodChannelPort implements WnsNativePort {
  static const _method = MethodChannel('vexo/stage5/wns');
  static const _events = EventChannel('vexo/stage5/wns/events');
  final bool nativeVerified;
  WnsMethodChannelPort({this.nativeVerified = false});
  void _gate() {
    if (!nativeVerified || !Platform.isWindows) {
      throw StateError('WNS_NATIVE_NOT_VERIFIED');
    }
  }

  Future<T?> _invoke<T>(String method) async {
    _gate();
    try {
      return await _method.invokeMethod<T>(method);
    } catch (_) {
      throw StateError('WNS_NATIVE_UNAVAILABLE');
    }
  }

  late final Stream<dynamic> _stream = _events
      .receiveBroadcastStream()
      .asBroadcastStream();
  Stream<Map<String, Object?>> _of(String kind) {
    _gate();
    return _stream
        .where((e) => e is Map && e['kind'] == kind && e['payload'] is Map)
        .map((e) => Map<String, Object?>.from((e as Map)['payload'] as Map));
  }

  @override
  Future<bool> requestPermission() async =>
      await _invoke<bool>('requestPermission') == true;
  @override
  Future<String?> channelUri() => _invoke<String>('channelUri');
  @override
  Stream<String> get channelChanges =>
      _of('channel').map((m) => m['uri']).whereTypeString();
  @override
  Stream<Map<String, Object?>> get notifications => _of('notification');
  @override
  Stream<Map<String, Object?>> get activations => _of('activation');
  @override
  Future<Map<String, Object?>?> initialActivation() async {
    final m = await _invoke<Map<Object?, Object?>>('initialActivation');
    return m == null ? null : Map<String, Object?>.from(m);
  }

  @override
  Future<void> closeChannel() async {
    await _invoke<void>('closeChannel');
  }
}

extension on Stream<Object?> {
  Stream<String> whereTypeString() => where((e) => e is String).cast<String>();
}
