import 'dart:convert';
import 'dart:math';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// 每账号独立的随机数据库密钥（32 字节，hex 编码作 SQLCipher raw key）。
/// 根密钥保护经 flutter_secure_storage：iOS Keychain（this-device）、
/// Android Keystore（encryptedSharedPreferences）、Windows DPAPI
/// （flutter_secure_storage Windows 实现走 DPAPI）。
/// 普通登出不删密钥；删密钥是显式销毁动作，不在本接口。
abstract interface class DbKeyStore {
  /// 已有文件必须传 create: false，缺失密钥时拒绝开库。
  Future<String> keyFor(String accountId, {bool create = true});
}

String _storageKey(String accountId) =>
    'vexo.db.key.v1.${base64Url.encode(utf8.encode(accountId))}';

String generateDbKeyHex([Random? random]) {
  final rng = random ?? Random.secure();
  final bytes = List<int>.generate(32, (_) => rng.nextInt(256));
  return bytes.map((b) => b.toRadixString(16).padLeft(2, '0')).join();
}

bool isValidDbKeyHex(String value) => RegExp(r'^[0-9a-f]{64}$').hasMatch(value);

class SecureDbKeyStore implements DbKeyStore {
  SecureDbKeyStore(this._storage);
  final FlutterSecureStorage _storage;

  @override
  Future<String> keyFor(String accountId, {bool create = true}) async {
    final key = _storageKey(accountId);
    final existing = await _storage.read(key: key);
    if (existing != null && isValidDbKeyHex(existing)) return existing;
    if (existing != null) {
      // 已有但形态损坏：fail-closed，不静默换钥（换钥等于丢库）。
      throw StateError('数据库密钥损坏，拒绝静默换钥');
    }
    if (!create) throw StateError('DB_KEY_MISSING');
    final created = generateDbKeyHex();
    await _storage.write(key: key, value: created);
    return created;
  }
}

/// 测试用内存密钥仓。
class InMemoryDbKeyStore implements DbKeyStore {
  final Map<String, String> _keys = {};

  @override
  Future<String> keyFor(String accountId, {bool create = true}) async {
    if (!create && !_keys.containsKey(accountId)) {
      throw StateError('DB_KEY_MISSING');
    }
    return _keys.putIfAbsent(accountId, generateDbKeyHex);
  }

  /// 测试注入固定/错误密钥。
  void seed(String accountId, String keyHex) => _keys[accountId] = keyHex;
}
