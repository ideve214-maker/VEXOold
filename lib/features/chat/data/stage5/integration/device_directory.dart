import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../e2ee_engine.dart';
import 'providers.dart';

/// Only public identities live in the session cache. Never cache a prekey,
/// a trust decision or a response from a previous login.
final deviceDirectoryProvider = Provider<DeviceDirectory?>((ref) {
  final id = ref.watch(stage5AccountIdProvider);
  if (id == null) return null;
  final directory = DeviceDirectory(id, ref.watch(e2eeKeysRepositoryProvider));
  ref.onDispose(directory.close);
  return directory;
});

final myDevicesProvider = FutureProvider<List<DeviceIdentity>>((ref) async {
  final directory = ref.watch(deviceDirectoryProvider);
  if (directory == null) return const [];
  return directory.loadOwn();
});

final class DeviceDirectory {
  final String account;
  final E2eeKeysRepository _keys;
  final _cancel = CancelToken();
  final _cache = <String, List<DeviceIdentity>>{};
  DeviceDirectory(this.account, this._keys);

  List<DeviceIdentity>? cached(String id) => _cache[id];
  void close() {
    _cancel.cancel();
    _cache.clear();
  }

  void _check() {
    if (_cancel.isCancelled) throw const E2eeException('ACCOUNT_CLOSED');
  }

  List<DeviceIdentity> _remember(String id, List<Map<String, dynamic>> rows) {
    _check();
    final devices = <String>{};
    final result = <DeviceIdentity>[];
    for (final row in rows) {
      final raw = row['identityKey'];
      final device = ClaimedDeviceKey.fromJson(row).identityKey;
      if (raw is! Map ||
          raw['curve25519'] is! String ||
          raw['ed25519'] is! String ||
          row['deviceId'] is! String ||
          device.deviceId.trim() != device.deviceId ||
          device.deviceId.isEmpty ||
          !devices.add(device.deviceId) ||
          device.curve25519.trim().isEmpty ||
          device.ed25519.trim().isEmpty ||
          (raw['deviceId'] != null && raw['deviceId'] != device.deviceId)) {
        throw const E2eeException('INVALID_DEVICE_DIRECTORY');
      }
      result.add(device);
    }
    return _cache[id] = List.unmodifiable(result);
  }

  Future<List<DeviceIdentity>> loadOwn() async {
    _check();
    return _remember(account, await _keys.myDevices(cancel: _cancel));
  }

  /// Revalidate even on retry. Never authorize sending from a cached snapshot.
  Future<List<ClaimedDeviceKey>> freshPeer(String id) async {
    _check();
    _cache.remove(id);
    final rows = await _keys.peerDevices(id);
    return [
      for (final d in _remember(id, rows))
        ClaimedDeviceKey(deviceId: d.deviceId, identityKey: d),
    ];
  }
}
