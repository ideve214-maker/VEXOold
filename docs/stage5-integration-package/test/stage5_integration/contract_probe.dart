import 'dart:convert';
import 'dart:io';
import 'package:vexo_native/features/chat/data/e2ee_engine.dart';
import 'package:vexo_native/features/chat/data/stage5/integration/contract_codec.dart';
import 'package:vexo_native/features/chat/data/stage5/olm_core.dart';
import 'package:vexo_native/features/chat/data/stage5/olm_bridge.dart';
import 'package:vexo_native/features/chat/data/stage5/integration/account_engine.dart';
import 'package:vexo_native/features/chat/data/stage5/olm_state_store.dart';
import 'package:vexo_native/features/chat/data/stage5/private_ciphertext_client.dart';
import 'package:vexo_native/features/chat/data/stage5/ciphertext_transport.dart';
import 'package:vexo_native/features/chat/data/stage5/encrypted_attachment.dart';
import 'dart:typed_data';

class NoHttp implements CiphertextTransport {
  int calls = 0;
  @override
  Future<JsonMap> post(String path, JsonMap body) async {
    calls++;
    throw StateError('NETWORK_FORBIDDEN');
  }
}

class NoStore implements AtomicCiphertextStore, BindingKeys {
  int calls = 0;
  @override
  dynamic noSuchMethod(Invocation invocation) {
    calls++;
    throw StateError('STORE_FORBIDDEN');
  }
}

void verify(bool ok) {
  if (!ok) throw StateError('CONTRACT_ASSERT');
}

Future<void> refuse(Future<Object?> Function() f) async {
  try {
    await f();
  } on E2eeException {
    return;
  }
  throw StateError('EXPECTED_GATE');
}

Future<void> runContractProbe() async {
  final codec = vexoContractCodec();
  final id = codec.identity('d', 'cv', 'ed');
  verify(
    id.deviceId == 'd' &&
        id.toJson()['curve25519'] == 'cv' &&
        !id.toJson().containsKey('deviceId'),
  );
  final wire = codec.envelope('cipher', 'd');
  verify(wire.ciphertext == 'cipher' && wire.senderDeviceId == 'd');
  final notification = codec.identityChanged(
    const KeyChange('p', 'd', 'old', 'new'),
  );
  verify(
    notification.peerId == 'p' &&
        notification.deviceId == 'd' &&
        notification.previousEd25519 == 'old' &&
        notification.newEd25519 == 'new',
  );
  final payload = E2eePayload.text('synthetic');
  verify(
    codec.encode(codec.decode(codec.encode(payload)))['text'] == 'synthetic',
  );
  final keys = {
    'curve25519': {'k': 'public'},
  };
  final tuple = codec.keyUpload({
    'oneTimeKeys': keys,
    'fallbackKey': {'keyId': 'f', 'key': 'public2'},
  });
  verify(
    identical(tuple.$1, keys) &&
        tuple.$2?['key'] == 'public2' &&
        codec.keyUpload({'oneTimeKeys': keys}).$2 == null,
  );
  verify(
    claimedPublicKey({'key': 'pub'}) == 'pub' && claimedPublicKey(null) == null,
  );
  await refuse(() async => claimedPublicKey({'value': 'unknown'}));
  final dir = asMap(
    jsonDecode(
      File(
        'experiments/p0_1/vectors/synthetic_vectors.json',
      ).readAsStringSync(),
    ),
  );
  verify((dir['vectors'] as List).isNotEmpty);
  final store = NoStore(), http = NoHttp();
  var loads = 0;
  final native = LazyNative(() async {
    loads++;
    throw StateError('NATIVE_FORBIDDEN');
  });
  final engine = AccountEngine(
    account: 'u',
    rust: native.bridge,
    storage: SealedOlmStateStore(store, store, native.bridge),
    directory: (_) async => [],
  );
  final client = PrivateCiphertextClient(engine, http);
  await refuse(engine.ensureDevice);
  await refuse(() => engine.confirmFresh('a', noPriorDeviceConfirmed: true));
  await refuse(
    () => engine.confirmImport(
      sealed: {},
      handoffKey: 'synthetic',
      independentIdentity: id,
      authenticated: true,
      oldWriterStopped: true,
    ),
  );
  await refuse(
    () => engine.encrypt(peerId: 'p', peerKeys: [], payload: payload),
  );
  await refuse(
    () => client.requestMessage(
      userId: 'p',
      peerKeys: [],
      payload: payload,
      clientId: 'c',
    ),
  );
  await refuse(
    () => client.sendAttachment(
      conversationId: 'cv',
      peerId: 'p',
      peerKeys: [],
      bytes: Uint8List(1),
      fileName: 'private',
      mime: 'application/octet-stream',
      clientId: 'c',
      buildPayload: (_, __) => payload,
    ),
  );
  await refuse(
    () => client.forwardPrivate(
      originalMessageId: 'm',
      conversationId: 'cv',
      peerId: 'p',
      peerKeys: [],
      reencryptedPayload: payload,
      clientId: 'c',
    ),
  );
  await refuse(
    () => client.forwardAttachment(
      originalMessageId: 'm',
      conversationId: 'cv',
      peerId: 'p',
      peerKeys: [],
      original: const AttachmentSecret(
        opaqueId: 'x',
        key: 'x',
        nonce: 'x',
        aad: 'x',
        fileName: 'x',
        mime: 'x',
        size: 1,
      ),
      clientId: 'c',
      buildPayload: (_, __) => payload,
    ),
  );
  verify(store.calls == 0 && http.calls == 0 && loads == 0);
  await engine.close();
  print(
    'PASS DTO / tuple / prekey / disabled engine, requests, attachments and forwards: zero IO',
  );
}

Future<void> main() => runContractProbe();
