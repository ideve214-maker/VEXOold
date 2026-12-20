import '../../e2ee_engine.dart';
import '../olm_bridge.dart';
import '../olm_core.dart';
import '../vodozemac_e2ee_engine.dart';

// 2.1.7 src/26_e2ee.js 209-210: their.oneTimeKey.key / their.fallbackKey.key.
// An invalid supplied OTK must not silently switch to fallback.
String? claimedPublicKey(Object? raw) {
  if (raw == null) return null;
  if (raw is! Map || raw['key'] is! String) {
    throw E2eeException('INVALID_PREKEY');
  }
  final key = raw['key'] as String;
  if (key.isEmpty || key.trim() != key) throw E2eeException('INVALID_PREKEY');
  return key;
}

PeerDevice mapClaimedDevice(ClaimedDeviceKey d) {
  final identity = d.identityKey;
  if (identity.deviceId != d.deviceId) {
    throw const E2eeException('DEVICE_ID_MISMATCH');
  }
  return PeerDevice(
    requiredString(d.deviceId),
    requiredString(identity.curve25519),
    requiredString(identity.ed25519),
    oneTimeKey: claimedPublicKey(d.oneTimeKey),
    fallbackKey: claimedPublicKey(d.fallbackKey),
  );
}

E2eeContractCodec vexoContractCodec() => E2eeContractCodec(
  identity: (d, c, e) => DeviceIdentity(deviceId: d, curve25519: c, ed25519: e),
  envelope: (c, d) => EncryptedEnvelope(ciphertext: c, senderDeviceId: d),
  claimedKey: mapClaimedDevice,
  encode: (p) => asMap(p.toPlainJson()),
  decode: (m) => E2eePayload.fromPlainJson(Map<String, dynamic>.from(m)),
  identityChanged: (e) => IdentityKeyChanged(
    peerId: e.peerId,
    deviceId: e.deviceId,
    previousEd25519: e.previousEd25519,
    newEd25519: e.nextEd25519,
  ),
  keyUpload: (m) {
    final otk = m['oneTimeKeys'], fb = m['fallbackKey'];
    if (otk is! Map || otk['curve25519'] is! Map) {
      throw E2eeException('INVALID_UPLOAD');
    }
    if (fb != null) {
      claimedPublicKey(fb);
      requiredString(asMap(fb)['keyId']);
    }
    return (otk, fb == null ? null : asMap(fb));
  },
);
