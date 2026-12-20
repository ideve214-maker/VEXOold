import 'dart:convert';
import 'olm_bridge.dart';
import 'olm_core.dart';

/// Receives an AES-GCM-sealed record produced by legacy_export.mjs after authenticated
/// old-store decrypt and writer freeze. One-time 32-byte key stays in memory.
/// Does not read WebView files, does not try a blank pickle on failure.
final class LegacyMigration {
  final OlmCore core;
  final RustOlmBridge rust;
  LegacyMigration(this.core, this.rust);
  Future<JsonMap> importSealed({
    required JsonMap packet,
    required String oneTimeKey,
    required String expectedDeviceId,
    required String expectedCurve,
    required String expectedEd,
    required bool oldWriterStopped,
    required bool authenticatedHandoff,
    LegacyOutboundSessionProof? outboundProof,
  }) async {
    if (!oldWriterStopped || !authenticatedHandoff) {
      throw const OlmFailure('LEGACY_EXPORT_NOT_AUTHENTICATED_OR_FROZEN');
    }
    if (packet['v'] != 1 ||
        packet['accountId'] != core.accountId ||
        packet['deviceId'] != expectedDeviceId) {
      throw const OlmFailure('LEGACY_DEVICE_MISMATCH');
    }
    final aad = jsonEncode([
      'vexo-legacy-handoff',
      1,
      core.accountId,
      expectedDeviceId,
    ]);
    final r = await rust.call('localOpen', {
      'key': oneTimeKey,
      'aad': aad,
      'nonce': packet['nonce'],
      'ciphertext': packet['ciphertext'],
    });
    final record = asMap(jsonDecode(requiredString(r['plaintext'])));
    return core.importLegacy(
      record: record,
      expectedDeviceId: expectedDeviceId,
      expectedCurve: expectedCurve,
      expectedEd: expectedEd,
      oldWriterStopped: oldWriterStopped,
      authenticatedExport: authenticatedHandoff,
      outboundProof: outboundProof,
    );
  }
}
