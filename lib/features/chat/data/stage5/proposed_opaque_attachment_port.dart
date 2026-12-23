import 'dart:convert';
import 'dart:typed_data';
import 'ciphertext_transport.dart';
import 'encrypted_attachment.dart';
import 'olm_bridge.dart';

/// Proposed dedicated encrypted-media API, not a discovered production endpoint.
/// Enable only after an authenticated server contract sample is accepted.
final class ProposedOpaqueAttachmentPort implements OpaqueAttachmentPort {
  final CiphertextTransport transport;
  final String uploadPath, downloadPath;
  final bool confirmed;
  const ProposedOpaqueAttachmentPort(
    this.transport, {
    required this.uploadPath,
    required this.downloadPath,
    this.confirmed = false,
  });
  void _gate() {
    if (!confirmed) {
      throw const OlmFailure('ENCRYPTED_ATTACHMENT_SERVER_UNAVAILABLE');
    }
  }

  @override
  Future<String> uploadCiphertext(Uint8List blob) async {
    _gate();
    if (blob.length < 16 || blob.length > 16 * 1024 * 1024 + 16) {
      throw const OlmFailure('ATTACHMENT_SIZE_UNSUPPORTED');
    }
    final response = await transport.post(uploadPath, {
      'ciphertextBase64': base64Encode(blob),
    });
    return requiredString(response['opaqueId']);
  }

  @override
  Future<void> grantTo(String opaqueId, String userId) async {
    _gate();
    await transport.post('/api/e2ee/attachments/grant', {
      'opaqueId': opaqueId,
      'userId': int.tryParse(userId) ?? userId,
    });
  }

  @override
  Future<Uint8List> downloadCiphertext(String opaqueId) async {
    _gate();
    final response = await transport.post(downloadPath, {'opaqueId': opaqueId});
    final encoded = requiredString(response['ciphertextBase64']);
    if (encoded.length > 24 * 1024 * 1024) {
      throw const OlmFailure('ATTACHMENT_SIZE_UNSUPPORTED');
    }
    final bytes = base64Decode(encoded);
    if (bytes.length < 16 || bytes.length > 16 * 1024 * 1024 + 16) {
      throw const OlmFailure('ATTACHMENT_SIZE_UNSUPPORTED');
    }
    return bytes;
  }
}
