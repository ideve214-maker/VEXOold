import 'dart:convert';
import 'dart:async';
import 'olm_bridge.dart';

/// CAS + receipt insertion MUST be one durable account-scoped DB transaction.
abstract interface class AtomicCiphertextStore {
  Future<String?> read(String accountId);
  Future<bool> compareAndSet(
    String accountId,
    String? expected,
    String next, {
    String? receiptId,
    String? sealedReceipt,
  });
  Future<String?> readReceipt(String accountId, String receiptId);
  Future<bool> replaceReceipt(
    String accountId,
    String receiptId,
    String expected,
    String next,
  );
}

/// Key returned from device-bound key storage; never derive from login token.
/// A missing key on an existing installation is a fatal error.
abstract interface class BindingKeys {
  Future<String> activeKeyId(String accountId);
  Future<String> requireKey(String accountId, String keyId);
}

final class OlmSnapshot {
  final String? stored;
  final JsonMap? state;
  const OlmSnapshot(this.stored, this.state);
}

/// State and receipt are separate AEAD blobs committed in the SAME transaction.
/// No unbounded message history inside the ratchet pickle state.
final class SealedOlmStateStore {
  final AtomicCiphertextStore blobs;
  final BindingKeys keys;
  final RustOlmBridge rust;
  SealedOlmStateStore(this.blobs, this.keys, this.rust);
  String _aad(String account, [String? receipt]) => jsonEncode(
    receipt == null
        ? ['vexo-olm-state', 1, account]
        : ['vexo-olm-receipt', 1, account, receipt],
  );
  Future<JsonMap> _open(
    String account,
    String stored, {
    String? receiptId,
  }) async {
    final wrapper = asMap(jsonDecode(stored));
    if (wrapper['v'] != 1) throw const OlmFailure('STATE_VERSION');
    final opened = await rust.call('localOpen', {
      'key': await keys.requireKey(account, requiredString(wrapper['keyId'])),
      'aad': _aad(account, receiptId),
      'nonce': requiredString(wrapper['nonce']),
      'ciphertext': requiredString(wrapper['ciphertext']),
    });
    final value = asMap(jsonDecode(requiredString(opened['plaintext'])));
    if (value['accountId'] != account ||
        value['v'] != 1 ||
        (receiptId != null && value['receiptId'] != receiptId)) {
      throw const OlmFailure('ACCOUNT_SCOPE_MISMATCH');
    }
    return value;
  }

  Future<String> _seal(
    String account,
    String kid,
    String key,
    JsonMap value, {
    String? receiptId,
  }) async {
    final sealed = await rust.call('localSeal', {
      'key': key,
      'aad': _aad(account, receiptId),
      'plaintext': jsonEncode(value),
    });
    return jsonEncode({'v': 1, 'keyId': kid, ...sealed});
  }

  Future<OlmSnapshot> read(String account) async {
    final stored = await blobs.read(account);
    return stored == null
        ? const OlmSnapshot(null, null)
        : OlmSnapshot(stored, await _open(account, stored));
  }

  Future<JsonMap?> readReceipt(String account, String receiptId) async {
    final stored = await blobs.readReceipt(account, receiptId);
    if (stored == null) return null;
    return asMap(
      (await _open(account, stored, receiptId: receiptId))['payload'],
    );
  }

  /// Stage/select the new key first. Retain old key until state, every retained
  /// receipt, database/history and drafts have been verified after rewrap.
  Future<void> rewrap(String account) async {
    final prior = await read(account);
    if (prior.state == null) {
      throw const OlmFailure('DEVICE_PROVISIONING_REQUIRED');
    }
    await commit(account, prior, prior.state!);
    await read(account);
  }

  Future<void> rewrapReceipt(String account, String receiptId) async {
    final before = await blobs.readReceipt(account, receiptId);
    if (before == null) throw const OlmFailure('RECEIPT_NOT_FOUND');
    final value = await _open(account, before, receiptId: receiptId);
    final kid = await keys.activeKeyId(account),
        key = await keys.requireKey(account, kid);
    final sealed = await _seal(account, kid, key, value, receiptId: receiptId);
    if (!await blobs.replaceReceipt(account, receiptId, before, sealed)) {
      throw const OlmFailure('STATE_CONFLICT');
    }
    await readReceipt(account, receiptId);
  }

  Future<void> commit(
    String account,
    OlmSnapshot previous,
    JsonMap next, {
    String? receiptId,
    JsonMap? receiptPayload,
  }) async {
    if (next['accountId'] != account || next['v'] != 1) {
      throw const OlmFailure('ACCOUNT_SCOPE_MISMATCH');
    }
    if ((receiptId == null) != (receiptPayload == null)) {
      throw const OlmFailure('RECEIPT_INVALID');
    }
    final kid = await keys.activeKeyId(account),
        key = await keys.requireKey(account, kid);
    final record = await _seal(account, kid, key, next);
    final receipt = receiptId == null
        ? null
        : await _seal(account, kid, key, {
            'v': 1,
            'accountId': account,
            'receiptId': receiptId,
            'payload': receiptPayload,
          }, receiptId: receiptId);
    if (!await blobs.compareAndSet(
      account,
      previous.stored,
      record,
      receiptId: receiptId,
      sealedReceipt: receipt,
    )) {
      throw const OlmFailure('STATE_CONFLICT');
    }
  }
}

/// Single Dart isolate serialization; storage CAS is still mandatory.
final class SerialQueue {
  Future<void> _tail = Future.value();
  Future<T> run<T>(Future<T> Function() work) {
    final done = Completer<void>(), previous = _tail;
    _tail = done.future;
    return previous.then((_) => work()).whenComplete(() => done.complete());
  }
}
