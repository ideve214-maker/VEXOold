import '../e2ee_engine.dart';
import 'olm_bridge.dart';
import 'olm_core.dart';

/// Existing contract constructors / payload DTO shape are supplied by the actual
/// vexo_native composition root. These typed factories avoid inventing fields.
final class E2eeContractCodec {
  final DeviceIdentity Function(
    String deviceId,
    String curve25519,
    String ed25519,
  )
  identity;
  final EncryptedEnvelope Function(String ciphertext, String senderDeviceId)
  envelope;
  final PeerDevice Function(ClaimedDeviceKey key) claimedKey;
  final JsonMap Function(E2eePayload payload) encode;
  final E2eePayload Function(JsonMap payload) decode;
  final IdentityKeyChanged Function(KeyChange change) identityChanged;
  // TODO actual caller: confirm tuple element semantics in merged e2ee_engine.dart.
  // body is exact 2.1.7 POST /api/e2ee/keys object. No guessed tuple convention.
  final (Object?, Map<String, Object?>?) Function(JsonMap body) keyUpload;
  const E2eeContractCodec({
    required this.identity,
    required this.envelope,
    required this.claimedKey,
    required this.encode,
    required this.decode,
    required this.identityChanged,
    required this.keyUpload,
  });
}

final class VodozemacE2eeEngine implements E2eeEngine {
  final OlmCore core;
  final E2eeContractCodec codec;
  VodozemacE2eeEngine(this.core, this.codec);
  Future<T> _guard<T>(Future<T> Function() op) async {
    try {
      return await op();
    } on E2eeException {
      rethrow;
    } on OlmFailure catch (e) {
      throw E2eeException(e.code);
    } catch (_) {
      throw E2eeException('E2EE_OPERATION_FAILED');
    }
  }

  DeviceIdentity _identity(JsonMap id) => codec.identity(
    requiredString(id['deviceId']),
    requiredString(id['curve25519']),
    requiredString(id['ed25519']),
  );
  @override
  Future<DeviceIdentity> ensureDevice() =>
      _guard(() async => _identity(await core.ensureDevice()));
  @override
  Future<(Object?, Map<String, Object?>?)> prepareKeyUpload() =>
      _guard(() async => codec.keyUpload(await core.prepareKeyUpload()));
  @override
  Future<void> markKeysPublished() => _guard(core.markKeysPublished);
  @override
  Future<EncryptedEnvelope> encrypt({
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
  }) => _guard(() async {
    if (peerKeys.isEmpty) throw E2eeException('NO_PEER_KEYS');
    final r = await core.encrypt(
      peerId,
      peerKeys.map(codec.claimedKey).toList(),
      codec.encode(payload),
    );
    return codec.envelope(
      requiredString(r['ciphertext']),
      requiredString(r['senderDeviceId']),
    );
  });
  @override
  Future<E2eePayload> decrypt({
    required String senderId,
    required String ciphertext,
  }) => _guard(
    () async => codec.decode(await core.decrypt(senderId, ciphertext)),
  );
  @override
  Stream<IdentityKeyChanged> get identityKeyChanges =>
      core.changes.map(codec.identityChanged);
  @override
  Future<void> trustIdentity(String peerId, String deviceId, String ed25519) =>
      _guard(() => core.trustIdentity(peerId, deviceId, ed25519));
  @override
  Future<String> safetyNumber(String peerEd25519) =>
      _guard(() => core.safetyNumber(peerEd25519));

  Future<void> observePeerKeys(String peerId, List<ClaimedDeviceKey> keys) =>
      _guard(
        () => core.observePeerKeys(peerId, keys.map(codec.claimedKey).toList()),
      );
  Future<DeviceIdentity> provisionFresh(
    String deviceId, {
    required bool confirmedNoExistingIdentity,
  }) => _guard(
    () async => _identity(
      await core.provisionNew(
        deviceId: deviceId,
        confirmedNoExistingIdentity: confirmedNoExistingIdentity,
      ),
    ),
  );
  Future<DeviceIdentity> importAuthenticatedLegacy({
    required JsonMap decryptedRecord,
    required String expectedDeviceId,
    required String expectedCurve,
    required String expectedEd,
    required bool oldWriterStopped,
    required bool authenticatedExport,
    LegacyOutboundSessionProof? outboundProof,
  }) => _guard(
    () async => _identity(
      await core.importLegacy(
        record: decryptedRecord,
        expectedDeviceId: expectedDeviceId,
        expectedCurve: expectedCurve,
        expectedEd: expectedEd,
        oldWriterStopped: oldWriterStopped,
        authenticatedExport: authenticatedExport,
        outboundProof: outboundProof,
      ),
    ),
  );
}
