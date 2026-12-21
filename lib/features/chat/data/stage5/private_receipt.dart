import '../e2ee_engine.dart';
import 'olm_bridge.dart';

/// A transport success never acknowledges an outbox record by itself.
/// Validate the exact saved string, never re-encode or normalize a receipt.
void verifyPrivateReceipt(
  JsonMap response, {
  required String target,
  required String clientId,
  required String senderDeviceId,
  required String ciphertext,
  bool request = false,
}) {
  const invalid = E2eeException('INVALID_ENCRYPTED_RESPONSE');
  final item = response[request ? 'request' : 'message'];
  if (item is! Map || response.containsKey(request ? 'message' : 'request')) {
    throw invalid;
  }
  for (final map in [response, item]) {
    if (map['error'] != null ||
        map['ok'] == false ||
        map['success'] == false ||
        map['deleted'] == true ||
        (map['text'] != null && map['text'] != '') ||
        const {
          'firstMessage',
          'lastMessage',
          'previews',
          'plaintext',
          'plain',
          'preview',
          'media',
          'mediaId',
          'sticker',
          'body',
        }.any((key) => map[key] != null)) {
      throw invalid;
    }
  }
  bool id(Object? v) => v is int || (v is String && v.trim().isNotEmpty);
  final recipient = item[request ? 'receiverId' : 'conversationId'];
  if (!id(item['id']) ||
      target.isEmpty ||
      !id(recipient) ||
      recipient.toString() != target ||
      item['encrypted'] != true ||
      item['clientId'] != clientId ||
      item['senderDeviceId'] != senderDeviceId ||
      item['ciphertext'] != ciphertext) {
    throw invalid;
  }
}
