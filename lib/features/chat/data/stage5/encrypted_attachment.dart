import 'dart:convert';
import 'dart:typed_data';
import 'olm_bridge.dart';

/// Proposal only: this port must upload/download opaque ciphertext bytes to the
/// dedicated authenticated media path. No public media URL, filename or MIME.
abstract interface class OpaqueAttachmentPort {
  Future<String> uploadCiphertext(Uint8List blob);
  Future<Uint8List> downloadCiphertext(String opaqueId);
  Future<void> grantTo(String opaqueId, String userId);
}

/// Local in-memory descriptor: never send as an HTTP JSON body. Only pass to Olm.
final class AttachmentSecret {
  final String opaqueId, key, nonce, aad, fileName, mime;
  final int size;
  const AttachmentSecret({
    required this.opaqueId,
    required this.key,
    required this.nonce,
    required this.aad,
    required this.fileName,
    required this.mime,
    required this.size,
  });
  JsonMap toOlmPayloadMetadata() => {
    'opaqueId': opaqueId,
    'key': key,
    'nonce': nonce,
    'aad': aad,
    'fileName': fileName,
    'mime': mime,
    'size': size,
  };
}

final class EncryptedAttachmentClient {
  final RustOlmBridge rust;
  final OpaqueAttachmentPort storage;
  final bool enabled;
  EncryptedAttachmentClient(this.rust, this.storage, {this.enabled = false});
  void _gate() {
    if (!enabled) {
      throw const OlmFailure('ENCRYPTED_ATTACHMENT_SERVER_UNAVAILABLE');
    }
  }

  Future<AttachmentSecret> encryptAndUpload(
    Uint8List bytes, {
    required String fileName,
    required String mime,
  }) async {
    _gate();
    if (bytes.isEmpty || bytes.length > 16 * 1024 * 1024) {
      throw const OlmFailure('ATTACHMENT_SIZE_UNSUPPORTED');
    }
    final unique = requiredString((await rust.call('randomKey'))['key']);
    final aad = jsonEncode(['vexo-attachment', 1, unique]);
    final f = await rust.call('fileEncrypt', {
      'bytes': base64Encode(bytes),
      'aad': aad,
    });
    final blob = base64Decode(requiredString(f['ciphertext']));
    final id = await storage.uploadCiphertext(blob);
    if (id.isEmpty) throw const OlmFailure('ATTACHMENT_ID_MISSING');
    return AttachmentSecret(
      opaqueId: id,
      key: requiredString(f['key']),
      nonce: requiredString(f['nonce']),
      aad: aad,
      fileName: fileName,
      mime: mime,
      size: bytes.length,
    );
  }

  Future<void> grantTo(AttachmentSecret secret, String userId) async {
    _gate();
    await storage.grantTo(secret.opaqueId, userId);
  }

  Future<Uint8List> decryptInMemory(AttachmentSecret secret) async {
    _gate();
    if (secret.size <= 0 || secret.size > 16 * 1024 * 1024) {
      throw const OlmFailure('ATTACHMENT_SIZE_UNSUPPORTED');
    }
    final blob = await storage.downloadCiphertext(secret.opaqueId);
    if (blob.length != secret.size + 16) {
      throw const OlmFailure('ATTACHMENT_SIZE_MISMATCH');
    }
    final result = await rust.call('fileDecrypt', {
      'ciphertext': base64Encode(blob),
      'key': secret.key,
      'nonce': secret.nonce,
      'aad': secret.aad,
    });
    final bytes = base64Decode(requiredString(result['bytes']));
    if (bytes.length != secret.size) {
      throw const OlmFailure('ATTACHMENT_SIZE_MISMATCH');
    }
    return bytes;
  }

  /// A forwarded attachment gets independent key, nonce, and opaque storage id.
  Future<AttachmentSecret> reencryptForForward(AttachmentSecret source) async {
    _gate();
    final bytes = await decryptInMemory(source);
    try {
      return await encryptAndUpload(
        bytes,
        fileName: source.fileName,
        mime: source.mime,
      );
    } finally {
      bytes.fillRange(0, bytes.length, 0);
    }
  }
}
