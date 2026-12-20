import 'dart:typed_data';
import 'integration/database.dart';
import 'integration/account_engine.dart';
import 'dart:convert';
import 'ciphertext_outbox.dart';
import 'olm_state_store.dart';
import '../e2ee_engine.dart';
import 'ciphertext_transport.dart';
import 'private_wire.dart';
import 'olm_bridge.dart';
import 'encrypted_attachment.dart';

/// All capabilities default off until server supports exactly the encrypted
/// contract. There is no fallback to legacy {userId,text} or clear media.
final class PrivateCiphertextClient {
  final E2eeEngine engine;
  final CiphertextTransport transport;
  final PrivateFeatureFlags flags;
  final EncryptedAttachmentClient? attachments;
  final CiphertextOutbox? outbox;
  // Must classify an authenticated local payload as having NO attachment secret.
  // Production allows only the known text payload shape here.
  final bool Function(E2eePayload)? isForwardableWithoutAttachments;
  final SerialQueue _queue = SerialQueue();
  PrivateCiphertextClient(
    this.engine,
    this.transport, {
    this.flags = const PrivateFeatureFlags(),
    this.attachments,
    this.outbox,
    this.isForwardableWithoutAttachments,
  });
  Future<JsonMap> _seal(
    String peer,
    List<ClaimedDeviceKey> keys,
    E2eePayload payload,
    String clientId, {
    String? replyToId,
  }) async {
    if (keys.isEmpty) throw E2eeException('NO_PEER_KEYS');
    final r = await engine.encrypt(
      peerId: peer,
      peerKeys: keys,
      payload: payload,
    );
    return privateEnvelopeFields(
      r.ciphertext,
      r.senderDeviceId,
      clientId,
      replyToId: replyToId,
    );
  }

  Future<JsonMap> _send(
    String path,
    String scope,
    String clientId,
    Future<JsonMap> Function() build,
  ) => _queue.run(() async {
    final box = outbox;
    if (box == null) throw E2eeException('CIPHERTEXT_OUTBOX_UNAVAILABLE');
    if (clientId.isEmpty) throw E2eeException('CLIENT_ID_REQUIRED');
    Future<PreparedCiphertextRequest> prepare() async =>
        PreparedCiphertextRequest(path, scope, clientId, await build());
    final record = box is AccountStores
        ? await box.prepareOnce(clientId, prepare)
        : await box.find(clientId) ?? await box.putIfAbsent(await prepare());
    if (record.path != path ||
        record.scope != scope ||
        record.clientId != clientId) {
      throw E2eeException('CLIENT_ID_SCOPE_CONFLICT');
    }
    final checked = PreparedCiphertextRequest.decode(record.encode());
    final target = jsonDecode(scope) as List;
    if ((target.first == 'request' && checked.body['userId'] != target[1]) ||
        (target.first == 'forward' &&
            checked.body['conversationId'] != target[1])) {
      throw E2eeException('OUTBOX_TARGET_MISMATCH');
    }
    if (box is AccountStores) {
      final bound = engine;
      if (bound is! AccountEngine) {
        throw E2eeException('ACCOUNT_ENGINE_REQUIRED');
      }
      final peer = target.first == 'request' ? target[1] : target[2];
      await bound.validatePrepared(requiredString(peer), checked.body);
    }
    final result = await transport.post(checked.path, checked.body);
    await box.markAcknowledged(clientId);
    return result;
  });
  Future<JsonMap> requestMessage({
    required String userId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
    required String clientId,
  }) async {
    if (!flags.messageRequests) {
      throw E2eeException('ENCRYPTED_MESSAGE_REQUEST_UNAVAILABLE');
    }
    return _send(
      '/api/message-requests',
      jsonEncode(['request', userId]),
      clientId,
      () async => {
        'userId': userId,
        ...await _seal(userId, peerKeys, payload, clientId),
      },
    );
  }

  Future<JsonMap> forwardPrivate({
    required String originalMessageId,
    required String conversationId,
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload reencryptedPayload,
    required String clientId,
  }) async {
    if (!flags.encryptedForwards) {
      throw E2eeException('ENCRYPTED_FORWARD_UNAVAILABLE');
    }
    if (isForwardableWithoutAttachments?.call(reencryptedPayload) != true) {
      throw E2eeException('FORWARD_ATTACHMENT_REENCRYPT_REQUIRED');
    }
    final path = '/api/messages/${safePathId(originalMessageId)}/forward';
    return _send(
      path,
      jsonEncode(['forward', conversationId, peerId]),
      clientId,
      () async => {
        'conversationId': conversationId,
        ...await _seal(peerId, peerKeys, reencryptedPayload, clientId),
      },
    );
  }

  Future<JsonMap> forwardAttachment({
    required String originalMessageId,
    required String conversationId,
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required AttachmentSecret original,
    AttachmentSecret? originalThumbnail,
    required String clientId,
    required E2eePayload Function(AttachmentSecret, AttachmentSecret?)
    buildPayload,
  }) async {
    if (!flags.encryptedForwards ||
        !flags.encryptedAttachments ||
        attachments == null) {
      throw E2eeException('ENCRYPTED_FORWARD_UNAVAILABLE');
    }
    if (peerKeys.isEmpty) throw E2eeException('NO_PEER_KEYS');
    final path = '/api/messages/${safePathId(originalMessageId)}/forward';
    return _send(
      path,
      jsonEncode(['forward', conversationId, peerId, 'attachment']),
      clientId,
      () async {
        final fresh = await attachments!.reencryptForForward(original);
        final thumb = originalThumbnail == null
            ? null
            : await attachments!.reencryptForForward(originalThumbnail);
        return {
          'conversationId': conversationId,
          ...await _seal(
            peerId,
            peerKeys,
            buildPayload(fresh, thumb),
            clientId,
          ),
        };
      },
    );
  }

  Future<JsonMap> sendAttachment({
    required String conversationId,
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required Uint8List bytes,
    Uint8List? thumbnail,
    required String fileName,
    required String mime,
    required String clientId,
    required E2eePayload Function(AttachmentSecret, AttachmentSecret?)
    buildPayload,
    String? replyToId,
  }) async {
    if (!flags.encryptedAttachments || attachments == null) {
      throw E2eeException('ENCRYPTED_ATTACHMENT_UNAVAILABLE');
    }
    if (peerKeys.isEmpty) throw E2eeException('NO_PEER_KEYS');
    final path = '/api/conversations/${safePathId(conversationId)}/messages';
    return _send(
      path,
      jsonEncode(['attachment', conversationId, peerId, replyToId]),
      clientId,
      () async {
        final secret = await attachments!.encryptAndUpload(
          bytes,
          fileName: fileName,
          mime: mime,
        );
        final thumb = thumbnail == null
            ? null
            : await attachments!.encryptAndUpload(
                thumbnail,
                fileName: 'thumbnail',
                mime: 'application/octet-stream',
              );
        return _seal(
          peerId,
          peerKeys,
          buildPayload(secret, thumb),
          clientId,
          replyToId: replyToId,
        );
      },
    );
  }
}
