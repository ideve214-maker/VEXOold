import 'dart:convert';
import 'olm_bridge.dart';
import 'olm_envelope_validation.dart';

final class PrivateFeatureFlags {
  final bool messageRequests, encryptedAttachments, encryptedForwards;
  // Separate approval: the legacy request route requires a plaintext preview.
  final bool messageRequestContractVerified;
  bool get canSendRequests => messageRequests && messageRequestContractVerified;
  const PrivateFeatureFlags({
    this.messageRequestContractVerified = false,
    this.messageRequests = false,
    this.encryptedAttachments = false,
    this.encryptedForwards = false,
  });
}

/// Wire envelope validation is structural, not an authentication result.
/// Only the real E2eeEngine may produce ciphertext passed to this builder.
JsonMap privateEnvelopeFields(
  String ciphertext,
  String senderDeviceId,
  String clientId, {
  String? replyToId,
}) {
  if (!isLegacyOlmEnvelope(ciphertext)) {
    throw const OlmFailure('INVALID_ENCRYPTED_ENVELOPE');
  }
  final parsed = asMap(jsonDecode(ciphertext));
  final list = parsed['envelopes'];
  if (parsed['v'] != 1 ||
      list is! List ||
      list.isEmpty ||
      senderDeviceId.isEmpty ||
      clientId.isEmpty) {
    throw const OlmFailure('INVALID_ENCRYPTED_ENVELOPE');
  }
  final devices = <String>{};
  for (final item in list) {
    final e = asMap(item);
    if (!devices.add(requiredString(e['deviceId'])) ||
        (e['type'] != 0 && e['type'] != 1) ||
        requiredString(e['body']).isEmpty ||
        requiredString(e['sessionId']).isEmpty) {
      throw const OlmFailure('INVALID_ENCRYPTED_ENVELOPE');
    }
    // Do not allow a second plaintext field to piggyback in the envelope.
    if (e.keys.any(
      (k) => !const {'deviceId', 'type', 'body', 'sessionId'}.contains(k),
    )) {
      throw const OlmFailure('INVALID_ENCRYPTED_ENVELOPE');
    }
  }
  if (parsed.keys.any((k) => k != 'v' && k != 'envelopes')) {
    throw const OlmFailure('INVALID_ENCRYPTED_ENVELOPE');
  }
  return {
    'encrypted': true,
    'ciphertext': ciphertext,
    'senderDeviceId': senderDeviceId,
    'clientId': clientId,
    if (replyToId != null && replyToId.isNotEmpty) 'replyToId': replyToId,
  };
}

String safePathId(String id) {
  if (!RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(id)) {
    throw const OlmFailure('INVALID_ID');
  }
  return id;
}
