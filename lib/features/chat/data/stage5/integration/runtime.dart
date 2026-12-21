import 'dart:async';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../../e2ee_engine.dart';
import '../ciphertext_transport.dart';
import '../encrypted_attachment.dart';
import '../frb_olm_loader.dart';
import '../olm_core.dart';
import '../olm_state_store.dart';
import '../private_ciphertext_client.dart';
import '../private_wire.dart';
import '../proposed_opaque_attachment_port.dart';
import '../secure_olm_binding_keys.dart';
import 'account_engine.dart';
import 'database.dart';

final class Stage5Flags {
  final bool olm,
      send,
      migration,
      sse,
      mobileJim,
      push,
      privateContractVerified;
  final PrivateFeatureFlags private;
  const Stage5Flags({
    this.olm = false,
    this.send = false,
    this.privateContractVerified = false,
    this.migration = false,
    this.sse = false,
    this.mobileJim = false,
    this.push = false,
    this.private = const PrivateFeatureFlags(),
  });
}

final class AccountConfig {
  final String id;
  final String? Function(String account)? readToken;
  final AccountRun run;
  final Future<String> Function(String account) accessToken, selectedKeyId;
  final Future<List<ClaimedDeviceKey>> Function(String account, String peer)
  directory;
  final bool Function(String account) isCurrent;
  final Stage5Flags flags;
  final FlutterSecureStorage secure;
  final String? pushBinding;
  final ({String upload, String download})? attachmentPaths;
  const AccountConfig({
    required this.id,
    this.readToken,
    required this.run,
    required this.accessToken,
    required this.selectedKeyId,
    required this.directory,
    required this.isCurrent,
    required this.secure,
    this.flags = const Stage5Flags(),
    this.pushBinding,
    this.attachmentPaths,
  });
}

final _native = LazyNative(initializeVexoOlmBridge);

final class Stage5Account {
  final AccountConfig config;
  bool _closed = false;
  bool get active => !_closed && config.isCurrent(config.id);
  Stage5Account(this.config) {
    if (config.id.isEmpty) throw StateError('ACCOUNT_REQUIRED');
  }
  String syncBearer() {
    if (!active) throw StateError('ACCOUNT_CLOSED');
    final t = config.readToken?.call(config.id);
    if (t == null || t.isEmpty || RegExp(r'\s').hasMatch(t) || !active) {
      throw StateError('AUTH_REQUIRED');
    }
    return t;
  }

  Future<String> bearer() async {
    if (!active) throw StateError('ACCOUNT_CLOSED');
    final t = await config.accessToken(config.id);
    if (!active || t.isEmpty || RegExp(r'\s').hasMatch(t)) {
      throw StateError('AUTH_REQUIRED');
    }
    return t;
  }

  late final stores = AccountStores(
    config.id,
    config.run,
    () => active,
    pushBinding: config.pushBinding,
  );
  late final binding = SecureOlmBindingKeys(
    config.secure,
    _native.bridge,
    config.selectedKeyId,
  );
  AccountEngine? _engine;
  AccountEngine get engine {
    if (!active) throw StateError('ACCOUNT_CLOSED');
    return _engine ??= AccountEngine(
      account: config.id,
      rust: _native.bridge,
      storage: SealedOlmStateStore(stores, binding, _native.bridge),
      activation: config.flags.olm
          ? const OlmActivation.verifiedForThisBuild()
          : const OlmActivation.disabled(),
      canSend: config.flags.olm && config.flags.send,
      canMigrate: config.flags.olm && config.flags.migration,
      directory: (peer) async {
        if (!active) throw StateError('ACCOUNT_CLOSED');
        final keys = await config.directory(config.id, peer);
        if (!active) throw StateError('ACCOUNT_CLOSED');
        return keys;
      },
    );
  }

  VexoCiphertextTransport? _http;
  VexoCiphertextTransport get http {
    if (!active) throw StateError('ACCOUNT_CLOSED');
    return _http ??= VexoCiphertextTransport(bearer);
  }

  late final privateClient = _privateClient();
  PrivateCiphertextClient _privateClient() {
    final f = config.flags;
    final allow = f.send && f.olm && f.privateContractVerified;
    final paths = config.attachmentPaths;
    final files = allow && f.private.encryptedAttachments && paths != null;
    return PrivateCiphertextClient(
      engine,
      http,
      outbox: stores,
      textEnabled: allow,
      flags: PrivateFeatureFlags(
        messageRequests: allow && f.private.messageRequests,
        messageRequestContractVerified:
            allow && f.private.messageRequestContractVerified,
        encryptedForwards: allow && f.private.encryptedForwards,
        encryptedAttachments: files,
      ),
      attachments: files
          ? EncryptedAttachmentClient(
              _native.bridge,
              ProposedOpaqueAttachmentPort(
                http,
                uploadPath: paths.upload,
                downloadPath: paths.download,
                confirmed: true,
              ),
              enabled: true,
            )
          : null,
      isForwardableWithoutAttachments: (p) {
        final m = p.toPlainJson();
        return m['v'] == 1 &&
            m['t'] == 'text' &&
            m['text'] is String &&
            m.keys.every((k) => const {'v', 't', 'text'}.contains(k));
      },
    );
  }

  Future<void> close() async {
    _closed = true;
    _http?.close();
    await _engine?.close();
  }
}
