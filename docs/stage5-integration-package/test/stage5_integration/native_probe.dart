import 'dart:convert';
import 'dart:io';
import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';
import 'package:vexo_native/features/chat/data/e2ee_engine.dart';
import 'package:vexo_native/features/chat/data/stage5/generated/frb_generated.dart';
import 'package:vexo_native/features/chat/data/stage5/generated/api/olm.dart'
    as api;
import 'package:vexo_native/features/chat/data/stage5/integration/account_engine.dart';
import 'package:vexo_native/features/chat/data/stage5/integration/database.dart';
import 'package:vexo_native/features/chat/data/stage5/olm_bridge.dart';
import 'package:vexo_native/features/chat/data/stage5/olm_core.dart';
import 'package:vexo_native/features/chat/data/stage5/olm_state_store.dart';
import 'package:vexo_native/features/chat/data/stage5/ciphertext_transport.dart';
import 'package:vexo_native/features/chat/data/stage5/private_ciphertext_client.dart';
import 'package:vexo_native/features/chat/data/stage5/private_wire.dart';
import 'database_probe.dart' show ProbeDb, check, rejected, secret;

/// Test-only ephemeral key holder. Encryption and all Olm operations are native.
class _Keys implements BindingKeys {
  final String key;
  _Keys(this.key);
  @override
  Future<String> activeKeyId(String accountId) async => 'one';
  @override
  Future<String> requireKey(String accountId, String keyId) async => key;
}

class _DropFirst implements CiphertextTransport {
  final requests = <String>[];
  @override
  Future<JsonMap> post(String path, JsonMap body) async {
    check(path == '/api/message-requests');
    requests.add(jsonEncode(body));
    if (requests.length == 1) throw StateError('SYNTHETIC_TIMEOUT');
    return {};
  }
}

Future<void> runNativeProbe(String path) async {
  if (!File(path).isAbsolute || !File(path).existsSync())
    throw StateError('NATIVE_PATH_REQUIRED');
  await VexoRustLib.init(externalLibrary: ExternalLibrary.open(path));
  final rust = RustOlmBridge((s) => api.olmCall(request: s));
  final dir = await Directory.systemTemp.createTemp('vexo-olm-probe-');
  final a = ProbeDb(File('${dir.path}/a.db'), 2, secret()),
      b = ProbeDb(File('${dir.path}/b.db'), 2, secret());
  final sa = AccountStores('a', <T>(id, run) => run(a), () => true),
      sb = AccountStores('b', <T>(id, run) => run(b), () => true);
  final directory = <String, ClaimedDeviceKey>{};
  Future<AccountEngine> create(String account, AccountStores store) async {
    final key = requiredString((await rust.call('randomKey'))['key']);
    return AccountEngine(
      account: account,
      rust: rust,
      storage: SealedOlmStateStore(store, _Keys(key), rust),
      directory: (peer) async => [directory[peer]!],
      activation: const OlmActivation.verifiedForThisBuild(),
      canSend: true,
      canMigrate: true,
    );
  }

  final alice = await create('a', sa), bob = await create('b', sb);
  try {
    Future<DeviceIdentity> enroll(AccountEngine e, String id) async {
      final device = await e.confirmFresh(
        'device$id',
        noPriorDeviceConfirmed: true,
      );
      final uploaded = await e.prepareKeyUpload();
      final oneTime = (asMap(asMap(uploaded.$1)['curve25519'])).values.first;
      directory[id] = ClaimedDeviceKey(
        deviceId: device.deviceId,
        identityKey: Map<String, dynamic>.from(device.toJson()),
        oneTimeKey: {'key': oneTime},
        fallbackKey: uploaded.$2 == null
            ? null
            : Map<String, dynamic>.from(uploaded.$2!),
      );
      await e.markKeysPublished();
      return device;
    }

    final da = await enroll(alice, 'a'), db = await enroll(bob, 'b');
    final before = await sa.read('a');
    await rejected(
      () => alice.confirmImport(
        sealed: {},
        handoffKey: 'invalid',
        independentIdentity: da,
        authenticated: true,
        oldWriterStopped: true,
      ),
    );
    check(
      (await alice.ensureDevice()).ed25519 == da.ed25519 &&
          before == await sa.read('a'),
    );
    final http = _DropFirst();
    final client = PrivateCiphertextClient(
      alice,
      http,
      outbox: sa,
      flags: const PrivateFeatureFlags(messageRequests: true),
    );
    const marker = 'synthetic-only-54f9';
    Future<JsonMap> send() => client.requestMessage(
      userId: 'b',
      peerKeys: [directory['b']!],
      payload: E2eePayload.text(marker),
      clientId: 'same',
    );
    final change = alice.identityKeyChanges.first;
    await rejected(send);
    check(
      (await change.timeout(const Duration(seconds: 3))).newEd25519 ==
          db.ed25519,
    );
    await rejected(send);
    check(http.requests.isEmpty && before == await sa.read('a'));
    await alice.trustIdentity('b', db.deviceId, db.ed25519);
    final frozen = await sa.read('a');
    await a.customStatement(
      "CREATE TRIGGER block_send BEFORE INSERT ON vexo_private_outbox BEGIN SELECT RAISE(ABORT,'stop'); END",
    );
    await rejected(send);
    check(
      http.requests.isEmpty &&
          await sa.read('a') == frozen &&
          await sa.find('same') == null,
    );
    await a.customStatement('DROP TRIGGER block_send');
    await rejected(send);
    check(http.requests.length == 1);
    final after = await sa.read('a');
    check(after != frozen && after != null && !after.contains(marker));
    await send();
    check(
      http.requests.length == 2 &&
          http.requests.first == http.requests.last &&
          await sa.read('a') == after,
    );
    check(!http.requests.first.contains(marker));
    final originalTarget = directory['b']!;
    directory['b'] = directory['a']!;
    await rejected(send);
    check(http.requests.length == 2 && after == await sa.read('a'));
    directory['b'] = originalTarget;
    final ciphertext = requiredString(
      asMap(jsonDecode(http.requests.first))['ciphertext'],
    );
    Future<E2eePayload> receive() =>
        bob.decrypt(senderId: 'a', ciphertext: ciphertext);
    await rejected(receive);
    await bob.trustIdentity('a', da.deviceId, da.ed25519);
    final original = await sb.read('b');
    await b.customStatement(
      "CREATE TRIGGER block_receipt BEFORE INSERT ON vexo_olm_receipt BEGIN SELECT RAISE(ABORT,'stop'); END",
    );
    await rejected(receive);
    check(await sb.read('b') == original);
    await b.customStatement('DROP TRIGGER block_receipt');
    check((await receive()).toPlainJson()['text'] == marker);
    final committed = await sb.read('b');
    check(
      committed != original &&
          (await receive()).toPlainJson()['text'] == marker &&
          await sb.read('b') == committed,
    );
    print(
      'PASS real FRB + SQLCipher: explicit trust, invalid import, send/receipt abort, byte-identical retry, decrypt and replay',
    );
  } finally {
    await alice.close();
    await bob.close();
    await a.close();
    await b.close();
    await dir.delete(recursive: true);
    VexoRustLib.dispose();
  }
}
