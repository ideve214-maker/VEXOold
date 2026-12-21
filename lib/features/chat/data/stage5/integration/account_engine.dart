import 'dart:convert';
import 'dart:async';
import '../../e2ee_engine.dart';
import '../olm_bridge.dart';
import '../olm_core.dart';
import '../olm_state_store.dart';
import '../vodozemac_e2ee_engine.dart';
import '../legacy_migration.dart';
import 'contract_codec.dart';

/// FRB initialization is process-wide. Closing an account never unloads a
/// library still in use by another account or background task.
final class LazyNative {
  final Future<RustOlmBridge> Function() open;
  Future<RustOlmBridge>? _pending;
  LazyNative(this.open);
  late final RustOlmBridge bridge = RustOlmBridge(
    (s) async => (await (_pending ??= open())).invoke(s),
  );
}

final class AccountEngine implements E2eeEngine {
  final VodozemacE2eeEngine _delegate;
  final bool canSend;
  final bool canMigrate;
  bool _closed = false;
  AccountEngine({
    required String account,
    required RustOlmBridge rust,
    required SealedOlmStateStore storage,
    required Future<List<ClaimedDeviceKey>> Function(String) directory,
    OlmActivation activation = const OlmActivation.disabled(),
    this.canSend = false,
    this.canMigrate = false,
  }) : _delegate = VodozemacE2eeEngine(
         OlmCore(
           accountId: account,
           rust: rust,
           storage: storage,
           activation: activation,
           directory: (peer) async =>
               (await directory(peer)).map(mapClaimedDevice).toList(),
         ),
         vexoContractCodec(),
       );
  void _check() {
    if (_closed) throw E2eeException('ACCOUNT_CLOSED');
  }

  Future<T> _guard<T>(Future<T> Function() f) async {
    _check();
    final r = await f();
    _check();
    return r;
  }

  Future<void> close() async {
    if (!_closed) {
      _closed = true;
      await _delegate.core.close();
    }
  }

  @override
  Future<DeviceIdentity> ensureDevice() => _guard(_delegate.ensureDevice);
  @override
  Future<(Object?, Map<String, Object?>?)> prepareKeyUpload() =>
      _guard(_delegate.prepareKeyUpload);
  @override
  Future<void> markKeysPublished() => _guard(_delegate.markKeysPublished);
  @override
  Stream<IdentityKeyChanged> get identityKeyChanges =>
      _delegate.identityKeyChanges;
  @override
  Future<String> safetyNumber(String e) =>
      _guard(() => _delegate.safetyNumber(e));
  @override
  Future<void> trustIdentity(String p, String d, String e) =>
      _guard(() => _delegate.trustIdentity(p, d, e));
  Future<void> observePeerKeys(String p, List<ClaimedDeviceKey> keys) =>
      _guard(() => _delegate.observePeerKeys(p, keys));
  Future<void> reviewPeer(String peer) => _guard(() async {
    try {
      await _currentRecipients(peer);
    } on OlmFailure catch (e) {
      throw E2eeException(e.code);
    }
  });

  // Re-check current keys even on a saved outbox retry. Never re-encrypt a
  // stale record. A directory lookup must not claim or consume prekeys.
  Future<List<PeerDevice>> _currentRecipients(String peer) async {
    final core = _delegate.core;
    final query = core.directory;
    if (query == null) throw E2eeException('PEER_DIRECTORY_REQUIRED');
    final current = await query(peer);
    if (current.isEmpty) throw E2eeException('NO_PEER_KEYS');
    if (current.map((d) => d.deviceId).toSet().length != current.length) {
      throw E2eeException('DUPLICATE_DEVICE');
    }
    await core.observePeerKeys(peer, current);
    return current;
  }

  Future<void> validatePrepared(
    String peer,
    Map<String, Object?> body,
  ) => _guard(() async {
    if (!canSend) throw E2eeException('PRIVATE_SEND_DISABLED');
    try {
      final core = _delegate.core;
      final current = await _currentRecipients(peer);
      final snap = await core.storage.read(core.accountId);
      if (snap.state == null ||
          snap.state!['deviceId'] != body['senderDeviceId']) {
        throw E2eeException('OUTBOX_DEVICE_CHANGED');
      }
      final sessions = asMap(snap.state!['sessions']);
      final items =
          (asMap(jsonDecode(requiredString(body['ciphertext'])))['envelopes']
                  as List)
              .map(asMap)
              .toList();
      if (items.length != current.length) {
        throw E2eeException('OUTBOX_DEVICE_CHANGED');
      }
      for (final d in current) {
        final entries = items.where((x) => x['deviceId'] == d.deviceId);
        if (entries.length != 1) throw E2eeException('OUTBOX_DEVICE_CHANGED');
        final v = asMap(sessions[entries.single['sessionId']]);
        if (v['peer'] != peer ||
            v['device'] != d.deviceId ||
            v['curve'] != d.curve25519 ||
            v['ed'] != d.ed25519) {
          throw E2eeException('OUTBOX_DEVICE_CHANGED');
        }
      }
    } on E2eeException {
      rethrow;
    } on OlmFailure catch (e) {
      throw E2eeException(e.code);
    } catch (_) {
      throw E2eeException('OUTBOX_VALIDATION_FAILED');
    }
  });
  @override
  Future<EncryptedEnvelope> encrypt({
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
  }) async {
    if (peerKeys.isEmpty) throw E2eeException('NO_PEER_KEYS');
    if (!canSend) throw E2eeException('PRIVATE_SEND_DISABLED');
    final frozen = List<ClaimedDeviceKey>.unmodifiable(peerKeys);
    await observePeerKeys(peerId, frozen);
    try {
      final current = await _currentRecipients(peerId);
      if (current.length != frozen.length ||
          !frozen
              .map(mapClaimedDevice)
              .every(
                (p) => current.any(
                  (v) =>
                      v.deviceId == p.deviceId &&
                      v.ed25519 == p.ed25519 &&
                      v.curve25519 == p.curve25519,
                ),
              )) {
        throw E2eeException('RECIPIENT_DIRECTORY_MISMATCH');
      }
    } on E2eeException {
      rethrow;
    } on OlmFailure catch (e) {
      throw E2eeException(e.code);
    } catch (_) {
      throw E2eeException('PEER_DIRECTORY_UNAVAILABLE');
    }
    return _guard(
      () =>
          _delegate.encrypt(peerId: peerId, peerKeys: frozen, payload: payload),
    );
  }

  @override
  Future<E2eePayload> decrypt({
    required String senderId,
    required String ciphertext,
  }) => _guard(
    () => _delegate.decrypt(senderId: senderId, ciphertext: ciphertext),
  );
  Future<DeviceIdentity> confirmFresh(
    String device, {
    required bool noPriorDeviceConfirmed,
  }) async {
    if (!canMigrate || !noPriorDeviceConfirmed) {
      throw E2eeException('NEW_DEVICE_NOT_AUTHORIZED');
    }
    return _guard(
      () => _delegate.provisionFresh(device, confirmedNoExistingIdentity: true),
    );
  }

  Future<DeviceIdentity> confirmImport({
    required JsonMap sealed,
    required String handoffKey,
    required DeviceIdentity independentIdentity,
    required bool authenticated,
    required bool oldWriterStopped,
    LegacyOutboundSessionProof? proof,
  }) async {
    if (!canMigrate || !authenticated || !oldWriterStopped) {
      throw E2eeException('MIGRATION_NOT_AUTHORIZED');
    }
    return _guard(() async {
      final core = _delegate.core;
      try {
        final r = await LegacyMigration(core, core.rust).importSealed(
          packet: sealed,
          oneTimeKey: handoffKey,
          expectedDeviceId: independentIdentity.deviceId,
          expectedCurve: independentIdentity.curve25519,
          expectedEd: independentIdentity.ed25519,
          oldWriterStopped: oldWriterStopped,
          authenticatedHandoff: authenticated,
          outboundProof: proof,
        );
        return _delegate.codec.identity(
          requiredString(r['deviceId']),
          requiredString(r['curve25519']),
          requiredString(r['ed25519']),
        );
      } on OlmFailure catch (e) {
        throw E2eeException(e.code);
      } catch (_) {
        throw E2eeException('LEGACY_IMPORT_FAILED');
      }
    });
  }
}
