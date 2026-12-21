import 'dart:convert';
import 'dart:io';
import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/data/stage5/generated/frb_generated.dart';
import 'package:client/features/chat/data/stage5/generated/api/olm.dart' as api;
import 'package:client/features/chat/data/stage5/integration/account_engine.dart';
import 'package:client/features/chat/data/stage5/integration/database.dart';
import 'package:client/features/chat/data/stage5/olm_bridge.dart';
import 'package:client/features/chat/data/stage5/olm_core.dart';
import 'package:client/features/chat/data/stage5/olm_state_store.dart';
import 'package:client/features/chat/data/stage5/ciphertext_transport.dart';
import 'package:client/features/chat/data/stage5/private_ciphertext_client.dart';
import 'package:client/features/chat/data/stage5/private_wire.dart';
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
    if (requests.length == 2) {
      return {
        'error': {'code': 'BAD_TEXT'},
      };
    }
    return {
      'request': {
        ...body,
        'id': 'synthetic-request',
        'receiverId': body['userId'],
      },
    };
  }
}

class _TextTransport implements CiphertextTransport {
  final AccountStores stores;
  _TextTransport(this.stores);
  final posts = <String>[];
  @override
  Future<JsonMap> post(String path, JsonMap body) async {
    check(path == '/api/conversations/c1/messages');
    final saved = await stores.find('text-id');
    check(saved != null && jsonEncode(saved.body) == jsonEncode(body));
    posts.add(jsonEncode(body));
    if (posts.length == 1) throw StateError('TIMEOUT');
    return {
      'message': {
        ...body,
        'id': 'm',
        'conversationId': 'c1',
        if (posts.length == 2) 'clientId': 'wrong',
        if (posts.length == 3) 'ciphertext': 'wrong',
      },
    };
  }
}

Future<void> runNativeProbe(String path) async {
  if (!File(path).isAbsolute || !File(path).existsSync()) {
    throw StateError('NATIVE_PATH_REQUIRED');
  }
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
        identityKey: device,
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
      flags: const PrivateFeatureFlags(
        messageRequests: true,
        messageRequestContractVerified: true,
      ),
    );
    const marker = 'synthetic-only-54f9';
    var requestClaims = 0;
    Future<JsonMap> send() => client.requestMessage(
      userId: 'b',
      claim: () async {
        requestClaims++;
        return [directory['b']!];
      },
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
    Future<int> ack() async =>
        (await a
                .customSelect(
                  "SELECT acknowledged FROM vexo_private_outbox WHERE account_id='a' AND client_id='same'",
                )
                .getSingle())
            .read<int>('acknowledged');
    final frozenClaims = requestClaims;
    await rejected(
      send,
    ); // BAD_TEXT must never trigger a second plaintext POST.
    check(http.requests.length == 2 && await ack() == 0);
    await send();
    check(
      http.requests.length == 3 &&
          http.requests.toSet().length == 1 &&
          requestClaims == frozenClaims &&
          await ack() == 1 &&
          await sa.read('a') == after,
    );
    check(!http.requests.first.contains(marker));
    final originalTarget = directory['b']!;
    directory['b'] = directory['a']!;
    await rejected(send);
    check(http.requests.length == 3 && after == await sa.read('a'));
    directory['b'] = originalTarget;
    final ciphertext = requiredString(
      asMap(jsonDecode(http.requests.first))['ciphertext'],
    );
    // Reproduce the historical server field order, not a mock echo.
    final envelopes = asMap(jsonDecode(ciphertext))['envelopes'] as List;
    check(
      jsonEncode({
            'v': 1,
            'envelopes': [
              for (final e in envelopes)
                {
                  'deviceId': e['deviceId'],
                  'type': e['type'],
                  'body': e['body'],
                  'sessionId': e['sessionId'],
                },
            ],
          }) ==
          ciphertext,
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
    final transport = _TextTransport(sa);
    PrivateCiphertextClient reconnect() => PrivateCiphertextClient(
      alice,
      transport,
      outbox: sa,
      textEnabled: true,
    );
    var claims = 0;
    Future<JsonMap> text() => reconnect().sendText(
      conversationId: 'c1',
      peerId: 'b',
      clientId: 'text-id',
      replyToId: 'r',
      claim: () async {
        claims++;
        return [originalTarget];
      },
      payload: E2eePayload.text(marker),
    );
    await rejected(text);
    final advanced = await sa.read('a');
    check(advanced != after && transport.posts.length == 1);
    check((await sa.pendingText('c1', 'b'))?.clientId == 'text-id');
    check(await sa.pendingText('c1', 'other') == null);
    await rejected(text);
    check(claims == 1 && transport.posts.length == 2);
    Future<JsonMap> retry() => reconnect().retryText('c1', 'b', 'text-id', 'r');
    await rejected(() => reconnect().retryText('c1', 'b', 'text-id', 'wrong'));
    directory['b'] = directory['a']!;
    await rejected(retry);
    check(transport.posts.length == 2);
    directory['b'] = originalTarget;
    await rejected(retry);
    check(await sa.find('text-id') != null);
    await retry();
    check(await sa.find('text-id') == null && await sa.read('a') == advanced);
    await rejected(retry);
    check(
      transport.posts.length == 4 &&
          transport.posts.toSet().length == 1 &&
          !transport.posts.first.contains(marker),
    );
    stdout.writeln(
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
