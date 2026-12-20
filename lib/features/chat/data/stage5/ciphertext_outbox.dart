import 'dart:convert';
import 'olm_bridge.dart';
import 'private_wire.dart';

final class PreparedCiphertextRequest {
  final String path, scope, clientId;
  final JsonMap body;
  const PreparedCiphertextRequest(
    this.path,
    this.scope,
    this.clientId,
    this.body,
  );
  String encode() => jsonEncode({
    'path': path,
    'scope': scope,
    'clientId': clientId,
    'body': body,
  });
  static PreparedCiphertextRequest decode(String encoded) {
    final m = asMap(jsonDecode(encoded)), body = asMap(m['body']);
    final wire = privateEnvelopeFields(
      requiredString(body['ciphertext']),
      requiredString(body['senderDeviceId']),
      requiredString(body['clientId']),
      replyToId: body['replyToId'] as String?,
    );
    if (body['encrypted'] != true ||
        body['clientId'] != m['clientId'] ||
        body.keys.any(
          (k) => !const {
            'userId',
            'conversationId',
            'encrypted',
            'ciphertext',
            'senderDeviceId',
            'clientId',
            'replyToId',
          }.contains(k),
        )) {
      throw const OlmFailure('OUTBOX_INVALID');
    }
    for (final e in wire.entries) {
      if (body[e.key] != e.value) throw const OlmFailure('OUTBOX_INVALID');
    }
    return PreparedCiphertextRequest(
      requiredString(m['path']),
      requiredString(m['scope']),
      requiredString(m['clientId']),
      body,
    );
  }
}

abstract interface class CiphertextOutbox {
  Future<PreparedCiphertextRequest?> find(String clientId);

  /// atomic put-if-absent, same account only; returns winning record.
  Future<PreparedCiphertextRequest> putIfAbsent(
    PreparedCiphertextRequest value,
  );

  /// Keep the durable record until acknowledgement retention window has elapsed.
  Future<void> markAcknowledged(String clientId);
}
