import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'olm_bridge.dart';
import 'olm_state_store.dart';

/// One existing storage instance, scoped to the current OS user/device. Platform
/// persistence and backup policy must be verified before production activation.
final class SecureOlmBindingKeys implements BindingKeys {
  final FlutterSecureStorage storage;
  final RustOlmBridge rust;
  final Future<String> Function(String accountId) selectedKeyId;
  SecureOlmBindingKeys(this.storage, this.rust, this.selectedKeyId);
  String _name(String a, String k) =>
      'vexo.olm.binding.${base64UrlEncode(utf8.encode(jsonEncode([a, k])))}';
  @override
  Future<String> activeKeyId(String accountId) => selectedKeyId(accountId);
  @override
  Future<String> requireKey(String accountId, String keyId) async {
    final key = await storage.read(key: _name(accountId, keyId));
    if (key == null) throw const OlmFailure('DEVICE_BINDING_KEY_MISSING');
    if (base64Decode(key).length != 32) {
      throw const OlmFailure('DEVICE_BINDING_KEY_INVALID');
    }
    return key;
  }

  /// Only during explicit fresh provisioning or staged rotation on a single writer.
  Future<void> stageNewKey(
    String accountId,
    String keyId, {
    required bool explicitlyAuthorized,
  }) async {
    if (!explicitlyAuthorized || accountId.isEmpty || keyId.isEmpty) {
      throw const OlmFailure('KEY_PROVISIONING_NOT_AUTHORIZED');
    }
    final name = _name(accountId, keyId);
    if (await storage.read(key: name) != null) {
      throw const OlmFailure('KEY_ALREADY_EXISTS');
    }
    final key = requiredString((await rust.call('randomKey'))['key']);
    await storage.write(key: name, value: key);
    if (await requireKey(accountId, keyId) != key) {
      throw const OlmFailure('KEY_WRITE_UNVERIFIED');
    }
  }
}
