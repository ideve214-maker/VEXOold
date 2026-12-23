// Standalone offline tests: uses REAL Rust process for crypto. Fake storage and
// notification ports ONLY; never imported by production code.
import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';
import 'package:client/features/chat/data/stage5/olm_bridge.dart';
import 'package:client/features/chat/data/stage5/olm_state_store.dart';
import 'package:client/features/chat/data/stage5/olm_core.dart';
import 'package:client/features/chat/data/stage5/encrypted_attachment.dart';
import 'package:client/features/chat/data/stage5/private_wire.dart';
import 'package:client/features/chat/data/stage5/jim_event_projection.dart';
import 'package:client/features/chat/data/stage5/legacy_sse_projection.dart';
import 'package:client/features/chat/data/stage5/ciphertext_outbox.dart';
import 'package:client/features/chat/data/stage5/legacy_migration.dart';
import 'package:client/features/notifications/data/stage5/push_contract.dart';
import 'package:client/features/notifications/data/stage5/push_coordinator.dart';
import 'package:client/features/notifications/data/stage5/windows_wns_push.dart';

void expectTrue(bool result) {
  if (!result) throw StateError('assertion failed');
}

Future<void> expectFailure(FutureOr<Object?> Function() f, String code) async {
  try {
    await f();
  } catch (e) {
    expectTrue(e.toString().contains(code));
    return;
  }
  throw StateError('expected failure: $code');
}

final class MemoryCiphertextStore implements AtomicCiphertextStore {
  final rows = <String, String>{};
  final receiptRows = <String, String>{};
  bool rejectNext = false;
  String _key(String a, String id) => jsonEncode([a, id]);
  @override
  Future<String?> read(String accountId) async => rows[accountId];
  @override
  Future<String?> readReceipt(String accountId, String receiptId) async =>
      receiptRows[_key(accountId, receiptId)];
  @override
  Future<bool> replaceReceipt(
    String accountId,
    String receiptId,
    String expected,
    String next,
  ) async {
    final k = _key(accountId, receiptId);
    if (receiptRows[k] != expected) return false;
    receiptRows[k] = next;
    return true;
  }

  @override
  Future<bool> compareAndSet(
    String accountId,
    String? expected,
    String next, {
    String? receiptId,
    String? sealedReceipt,
  }) async {
    if (rejectNext) {
      rejectNext = false;
      return false;
    }
    if (rows[accountId] != expected) return false;
    if ((receiptId == null) != (sealedReceipt == null)) {
      throw StateError('receipt');
    }
    if (receiptId != null &&
        receiptRows.containsKey(_key(accountId, receiptId))) {
      return false;
    }
    rows[accountId] = next;
    if (receiptId != null) {
      receiptRows[_key(accountId, receiptId)] = sealedReceipt!;
    }
    return true;
  }
}

final class MemoryBindingKeys implements BindingKeys {
  final keys = <String, String>{};
  final selected = <String, String>{};
  @override
  Future<String> activeKeyId(String accountId) async => selected[accountId]!;
  @override
  Future<String> requireKey(String accountId, String keyId) async =>
      keys['$accountId/$keyId'] ??
      (throw const OlmFailure('DEVICE_BINDING_KEY_MISSING'));
}

final class MemoryAttachment implements OpaqueAttachmentPort {
  final blobs = <String, Uint8List>{};
  int writes = 0;
  @override
  Future<String> uploadCiphertext(Uint8List blob) async {
    final id = 'opaque-${++writes}';
    blobs[id] = Uint8List.fromList(blob);
    return id;
  }

  @override
  Future<Uint8List> downloadCiphertext(String opaqueId) async =>
      blobs[opaqueId]!;

  @override
  Future<void> grantTo(String opaqueId, String userId) async {}
}

final class FakePushPlatform implements PushPlatformPort {
  final r = StreamController<PrivatePushHint>.broadcast();
  final o = StreamController<PrivatePushHint>.broadcast();
  final t = StreamController<PushCredential>.broadcast();
  @override
  Future<bool> requestPermission() async => true;
  @override
  Future<PushCredential?> credential() async =>
      const PushCredential(PushPlatform.androidFcm, 'synthetic-token');
  @override
  Stream<PushCredential> get refreshes => t.stream;
  @override
  Stream<PrivatePushHint> get received => r.stream;
  @override
  Stream<PrivatePushHint> get opened => o.stream;
  @override
  Future<PrivatePushHint?> initialOpen() async => null;
  @override
  Future<void> stop() async {}
  Future<void> dispose() async {
    await r.close();
    await o.close();
    await t.close();
  }
}

final class FakeRegistry implements PushRegistrationPort {
  int upserts = 0, unregisters = 0;
  @override
  Future<void> upsert({
    required String installationId,
    required PushCredential credential,
  }) async {
    upserts++;
  }

  @override
  Future<void> unregister({required String installationId}) async {
    unregisters++;
  }
}

final class FakeLocal implements PrivateLocalNotifications {
  int shows = 0, clears = 0;
  final taps = StreamController<PrivatePushHint>.broadcast();
  @override
  Stream<PrivatePushHint> get opened => taps.stream;
  @override
  Future<void> show(PrivatePushHint hint) async {
    shows++;
  }

  @override
  Future<void> clear() async {
    clears++;
  }
}

final class FakeDedup implements PushEventDedupStore {
  final claimed = <String>{};
  @override
  Future<bool> claim(
    String accountBinding,
    String eventId,
    String purpose,
  ) async => claimed.add(jsonEncode([accountBinding, eventId, purpose]));
}

RustOlmBridge processBridge(String bin) => RustOlmBridge((request) async {
  final p = await Process.start(bin, []);
  final output = p.stdout.transform(utf8.decoder).join();
  final errors = p.stderr.drain<void>();
  p.stdin.writeln(request);
  await p.stdin.close();
  final result = await output;
  await errors;
  if (await p.exitCode != 0) throw const OlmFailure('NATIVE_PROCESS_FAILED');
  return result;
});
PeerDevice peer(JsonMap identity, JsonMap upload) {
  final otk = asMap(asMap(upload['oneTimeKeys'])['curve25519']);
  return PeerDevice(
    requiredString(identity['deviceId']),
    requiredString(identity['curve25519']),
    requiredString(identity['ed25519']),
    oneTimeKey: otk.values.first as String,
  );
}

Future<int> runOfflineSuite(
  String bin, {
  String vectorsDir = 'experiments/p0_1/vectors',
  RustOlmBridge? bridge,
}) async {
  final rust = bridge ?? processBridge(bin);
  int passes = 0;
  Future<void> test(String name, FutureOr<void> Function() run) async {
    await run();
    stdout.writeln('PASS $name');
    passes++;
  }

  final db = MemoryCiphertextStore(),
      keys = MemoryBindingKeys(),
      store = SealedOlmStateStore(db, keys, rust);
  Future<void> bind(String account, String kid) async {
    keys.keys['$account/$kid'] = requiredString(
      (await rust.call('randomKey'))['key'],
    );
    keys.selected[account] = kid;
  }

  await bind('a', 'k1');
  await bind('b', 'k1');
  final directory = <String, List<PeerDevice>>{};
  OlmCore core(String account, {bool enabled = true}) => OlmCore(
    accountId: account,
    rust: rust,
    storage: store,
    activation: enabled
        ? const OlmActivation.verifiedForThisBuild()
        : const OlmActivation.disabled(),
    directory: (p) async => directory[p] ?? [],
  );
  final a = core('a'), b = core('b');
  await test('default disabled; no state minted', () async {
    final disabled = core('a', enabled: false);
    await expectFailure(disabled.ensureDevice, 'E2EE_NOT_VERIFIED');
    expectTrue(db.rows.isEmpty);
    await disabled.close();
  });
  await test('missing identity never creates account', () async {
    await expectFailure(a.ensureDevice, 'DEVICE_PROVISIONING_REQUIRED');
    await expectFailure(
      () => a.provisionNew(deviceId: 'A', confirmedNoExistingIdentity: false),
      'NEW_DEVICE_NOT_AUTHORIZED',
    );
    expectTrue(db.rows.isEmpty);
  });
  late JsonMap ai, bi, au, bu;
  await test('explicit provisioning and key upload idempotency', () async {
    ai = await a.provisionNew(deviceId: 'A', confirmedNoExistingIdentity: true);
    bi = await b.provisionNew(deviceId: 'B', confirmedNoExistingIdentity: true);
    au = await a.prepareKeyUpload();
    bu = await b.prepareKeyUpload();
    expectTrue(jsonEncode(au) == jsonEncode(await a.prepareKeyUpload()));
    expectTrue((await a.ensureDevice())['curve25519'] == ai['curve25519']);
    await a.markKeysPublished();
    await b.markKeysPublished();
    await expectFailure(a.markKeysPublished, 'NO_PENDING_KEY_UPLOAD');
  });
  final pa = peer(ai, au), pb = peer(bi, bu);
  directory['alice'] = [pa];
  directory['bob'] = [pb];
  await test('no peer keys and first-contact explicit trust', () async {
    await expectFailure(
      () => a.encrypt('bob', [], {'text': 'synthetic'}),
      'NO_PEER_KEYS',
    );
    final change = a.changes.first;
    await expectFailure(
      () => a.encrypt('bob', [pb], {'text': 'synthetic'}),
      'IDENTITY_CONFIRMATION_REQUIRED',
    );
    expectTrue((await change).nextEd25519 == pb.ed25519);
    await a.trustIdentity('bob', 'B', pb.ed25519);
    await expectFailure(
      () => b.observePeerKeys('alice', [pa]),
      'IDENTITY_CONFIRMATION_REQUIRED',
    );
    await b.trustIdentity('alice', 'A', pa.ed25519);
  });
  late JsonMap envelope;
  const marker = 'PRIVATE_SYNTHETIC_明文_9c63';
  await test('real encrypted envelope and commit before return', () async {
    envelope = await a.encrypt('bob', [pb], {'t': 'text', 'text': marker});
    expectTrue(!requiredString(envelope['ciphertext']).contains(marker));
    expectTrue(
      db.rows.values.every(
        (v) => !v.contains(marker) && !v.contains('accountPickle'),
      ),
    );
    final wire = privateEnvelopeFields(
      requiredString(envelope['ciphertext']),
      requiredString(envelope['senderDeviceId']),
      'client1',
      replyToId: 'previous',
    );
    expectTrue(!wire.containsKey('text') && wire['replyToId'] == 'previous');
  });
  await test('wrong device rejected and no ratchet mutation', () async {
    final before = db.rows['a'];
    await expectFailure(
      () => a.decrypt('bob', requiredString(envelope['ciphertext'])),
      'NOT_FOR_DEVICE',
    );
    expectTrue(db.rows['a'] == before);
  });
  await test('receipt and ratchet atomic: failed commit then retry', () async {
    final before = db.rows['b'];
    db.rejectNext = true;
    await expectFailure(
      () => b.decrypt('alice', requiredString(envelope['ciphertext'])),
      'STATE_CONFLICT',
    );
    expectTrue(db.rows['b'] == before && db.receiptRows.isEmpty);
    final result = await b.decrypt(
      'alice',
      requiredString(envelope['ciphertext']),
    );
    expectTrue(result['text'] == marker && db.rows['b'] != before);
    final after = db.rows['b'];
    final repeated = await b.decrypt(
      'alice',
      requiredString(envelope['ciphertext']),
    );
    expectTrue(
      repeated['text'] == marker &&
          db.rows['b'] == after &&
          !after!.contains(marker) &&
          db.receiptRows.values.every((v) => !v.contains(marker)),
    );
  });
  await test('restart preserves ratchet and encrypted receipt', () async {
    final restarted = core('b');
    expectTrue((await restarted.ensureDevice())['ed25519'] == bi['ed25519']);
    expectTrue(
      (await restarted.decrypt(
            'alice',
            requiredString(envelope['ciphertext']),
          ))['text'] ==
          marker,
    );
    final reply = await restarted.encrypt('alice', [pa], {'text': 'reply'});
    expectTrue(
      (await a.decrypt('bob', requiredString(reply['ciphertext'])))['text'] ==
          'reply',
    );
    await restarted.close();
  });
  await test(
    'changed identity emits event, never mutates or trusts automatically',
    () async {
      final c = await rust.call('create'), id = asMap(c['identity']);
      final changed = PeerDevice(
        'B',
        id['curve25519'] as String,
        id['ed25519'] as String,
      );
      final before = db.rows['a'], event = a.changes.first;
      await expectFailure(
        () => a.encrypt('bob', [changed], {'text': 'must not send'}),
        'IDENTITY_CONFIRMATION_REQUIRED',
      );
      expectTrue(
        (await event).previousEd25519 == pb.ed25519 && db.rows['a'] == before,
      );
      await expectFailure(
        () => a.trustIdentity('bob', 'B', 'wrong'),
        'IDENTITY_NOT_OBSERVED',
      );
      final curveOnly = PeerDevice('B', changed.curve25519, pb.ed25519);
      await expectFailure(
        () => a.observePeerKeys('bob', [curveOnly]),
        'IDENTITY_CONFIRMATION_REQUIRED',
      );
      await expectFailure(
        () => a.trustIdentity('bob', 'B', pb.ed25519),
        'CURVE_CHANGED_WITHOUT_ED_PROOF',
      );
      expectTrue(db.rows['a'] == before);
    },
  );
  await test(
    'key rotation, old key retained, wrong key and cross-account fail',
    () async {
      final old = keys.keys['a/k1']!, before = db.rows['a'];
      await bind('a', 'k2');
      await store.rewrap('a');
      final ids = db.receiptRows.keys
          .map((k) => jsonDecode(k) as List)
          .where((v) => v[0] == 'a')
          .map((v) => v[1] as String)
          .toList();
      for (final id in ids) {
        await store.rewrapReceipt('a', id);
      }
      expectTrue(
        db.rows['a'] != before && (await a.ensureDevice())['deviceId'] == 'A',
      );
      final k2 = keys.keys['a/k2']!;
      keys.keys['a/k2'] = old;
      await expectFailure(a.ensureDevice, 'AEAD_AUTH_FAILED');
      keys.keys['a/k2'] = k2;
      final savedB = db.rows['b'];
      db.rows['b'] = db.rows['a']!;
      keys.keys['b/k2'] = k2;
      await expectFailure(b.ensureDevice, 'AEAD_AUTH_FAILED');
      db.rows['b'] = savedB!;
      expectTrue(
        db.rows.values.every(
          (v) => !v.contains(marker) && !v.contains('accountPickle'),
        ),
      );
    },
  );
  await test('authenticated legacy migration, fail-closed validation', () async {
    await bind('legacy', 'k1');
    final l = core('legacy');
    final record = asMap(
      jsonDecode(
        await File('$vectorsDir/synthetic_legacy_export.json').readAsString(),
      ),
    );
    final inspect = asMap(
      (await rust.call('inspect', {
        'accountPickle': record['accountPickle'],
      }))['identity'],
    );
    Future<JsonMap> import(JsonMap r, {bool stop = true, String? ed}) =>
        l.importLegacy(
          record: r,
          expectedDeviceId: 'synthetic-migrated',
          expectedCurve: inspect['curve25519'] as String,
          expectedEd: ed ?? (inspect['ed25519'] as String),
          oldWriterStopped: stop,
          authenticatedExport: true,
        );
    await expectFailure(
      () => import(record, stop: false),
      'LEGACY_EXPORT_NOT_AUTHENTICATED_OR_FROZEN',
    );
    await expectFailure(
      () => import(record, ed: 'wrong'),
      'LEGACY_IDENTITY_MISMATCH',
    );
    // Raw fixture lacks known identity by design. No guessing session peer binding.
    await expectFailure(
      () => import(record),
      'LEGACY_SESSION_BINDING_REQUIRED',
    );
    expectTrue(!db.rows.containsKey('legacy'));
    final vectors = asMap(
      jsonDecode(
        await File('$vectorsDir/synthetic_vectors.json').readAsString(),
      ),
    );
    final migration = (vectors['vectors'] as List)
        .map(asMap)
        .firstWhere((v) => v['name'] == 'migrated-account-session');
    final sender = asMap(migration['senderIdentity']);
    record['knownIdentities'] = {
      'synthetic-peer': {'deviceId': 'synthetic-device', ...sender},
    };
    final result = await import(record);
    expectTrue(result['ed25519'] == inspect['ed25519']);
    await expectFailure(() => import(record), 'DEVICE_ALREADY_EXISTS');
    await l.close();
    await bind('legacy-outbound', 'k1');
    final outboundCore = core('legacy-outbound');
    final origin = await rust.call('create'),
        target = await rust.call('create');
    final targetKeys = await rust.call('prepare', target);
    final localId = asMap(origin['identity']),
        remoteId = asMap(target['identity']);
    final otk = asMap(
      asMap(targetKeys['oneTimeKeys'])['curve25519'],
    ).values.first;
    final outgoing = await rust.call('encrypt', {
      'accountPickle': origin['accountPickle'],
      'peerCurve': remoteId['curve25519'],
      'oneTimeKey': otk,
      'plaintext': 'synthetic',
    });
    final outboundRecord = <String, Object?>{
      'deviceId': 'old-outbound',
      'accountPickle': origin['accountPickle'],
      'sessions': {'peer:device': outgoing['sessionPickle']},
      'knownIdentities': {
        'peer': {'deviceId': 'device', ...remoteId},
      },
      'verified': {},
    };
    Future<JsonMap> importOutbound({LegacyOutboundSessionProof? proof}) =>
        outboundCore.importLegacy(
          record: outboundRecord,
          expectedDeviceId: 'old-outbound',
          expectedCurve: requiredString(localId['curve25519']),
          expectedEd: requiredString(localId['ed25519']),
          oldWriterStopped: true,
          authenticatedExport: true,
          outboundProof: proof,
        );
    await expectFailure(importOutbound, 'LEGACY_OUTBOUND_PROVENANCE_REQUIRED');
    expectTrue(!db.rows.containsKey('legacy-outbound'));
    // The synthetic test retains trusted creation evidence, independent of mutable map.
    await importOutbound(
      proof: (sid, peer, device, curve, ed, key) async =>
          sid == outgoing['sessionId'] &&
          peer == 'peer' &&
          device == 'device' &&
          curve == remoteId['curve25519'] &&
          ed == remoteId['ed25519'] &&
          key == otk,
    );
    await outboundCore.close();
  });
  await test(
    'AEAD attachment gate, no filename or plaintext uploaded, fresh forward key',
    () async {
      final port = MemoryAttachment(),
          disabled = EncryptedAttachmentClient(rust, port);
      final bytes = Uint8List.fromList(utf8.encode(marker));
      await expectFailure(
        () => disabled.encryptAndUpload(
          bytes,
          fileName: 'secret.txt',
          mime: 'text/plain',
        ),
        'ENCRYPTED_ATTACHMENT_SERVER_UNAVAILABLE',
      );
      expectTrue(port.writes == 0);
      final c = EncryptedAttachmentClient(rust, port, enabled: true);
      final secret = await c.encryptAndUpload(
        bytes,
        fileName: 'secret.txt',
        mime: 'text/plain',
      );
      expectTrue(
        !base64Encode(
          port.blobs[secret.opaqueId]!,
        ).contains(base64Encode(bytes)),
      );
      expectTrue(utf8.decode(await c.decryptInMemory(secret)) == marker);
      final f = await c.reencryptForForward(secret);
      expectTrue(f.key != secret.key && f.opaqueId != secret.opaqueId);
      port.blobs[secret.opaqueId]![0] ^= 1;
      await expectFailure(() => c.decryptInMemory(secret), 'AEAD_AUTH_FAILED');
    },
  );
  await test(
    'private feature flags disabled and plaintext envelope rejected',
    () async {
      final flags = const PrivateFeatureFlags();
      expectTrue(
        !flags.messageRequests &&
            !flags.encryptedAttachments &&
            !flags.encryptedForwards,
      );
      await expectFailure(
        () => privateEnvelopeFields(
          '{"v":1,"envelopes":[],"text":"secret"}',
          'A',
          'c',
        ),
        'INVALID_ENCRYPTED_ENVELOPE',
      );
      await expectFailure(() => safePathId('../token?'), 'INVALID_ID');
    },
  );
  await test(
    'JIM transient/canonical alias merge, separate recall, repeat dedup',
    () {
      final d = JimDedup();
      const tmp = JimEventProjection(
        kind: JimEventKind.message,
        messageId: 'jim:j',
        jimMsgId: 'j',
        conversationId: 'cv',
        canonical: false,
      );
      const canonical = JimEventProjection(
        kind: JimEventKind.message,
        messageId: 'site',
        jimMsgId: 'j',
        clientId: 'c',
        conversationId: 'cv',
      );
      const repeat = JimEventProjection(
        kind: JimEventKind.message,
        clientId: 'c',
        conversationId: 'cv',
      );
      const recall = JimEventProjection(
        kind: JimEventKind.recall,
        jimMsgId: 'j',
        conversationId: 'cv',
      );
      expectTrue(
        d.accept(tmp) &&
            d.accept(canonical) &&
            !d.accept(repeat) &&
            d.accept(recall) &&
            !d.accept(recall),
      );
    },
  );
  await test(
    'SSE canonical ciphertext is byte-for-byte; DM plaintext rejected',
    () {
      final wire = requiredString(envelope['ciphertext']);
      final raw = {
        'conversationId': 3,
        'message': {
          'id': 12,
          'jimMsgId': 'j',
          'clientId': 'c',
          'author': {'id': 1, 'displayName': 'synthetic'},
          'createdAt': 123,
          'encrypted': true,
          'ciphertext': wire,
        },
      };
      final e = projectLegacySse(
        'conversation.message',
        raw,
        (_) => ConversationPrivacy.private,
      );
      expectTrue(
        e?.content == wire &&
            e?.conversationId == '3' &&
            e?.jimMsgId == 'j' &&
            e?.senderId == '1',
      );
      final plain = {
        'conversationId': 3,
        'message': {'id': 14, 'encrypted': false, 'text': marker},
      };
      expectTrue(
        projectLegacySse(
              'conversation.message',
              plain,
              (_) => ConversationPrivacy.private,
            ) ==
            null,
      );
      final recall = projectLegacySse('conversation.recall', {
        'conversationId': 3,
        'message': {'jimMsgId': 'j'},
      }, (_) => ConversationPrivacy.private);
      expectTrue(
        recall?.kind == JimEventKind.recall && recall?.content == null,
      );
    },
  );
  await test(
    'ciphertext outbox serialization rejects injected plaintext fields',
    () async {
      final wire = privateEnvelopeFields(
        requiredString(envelope['ciphertext']),
        requiredString(envelope['senderDeviceId']),
        'retry1',
      );
      final ready = PreparedCiphertextRequest(
        '/api/message-requests',
        'scope',
        'retry1',
        {'userId': 'bob', ...wire},
      );
      expectTrue(
        PreparedCiphertextRequest.decode(ready.encode()).body['ciphertext'] ==
            wire['ciphertext'],
      );
      final bad = PreparedCiphertextRequest(
        '/api/message-requests',
        'scope',
        'retry1',
        {'userId': 'bob', ...wire, 'text': marker},
      );
      await expectFailure(
        () => PreparedCiphertextRequest.decode(bad.encode()),
        'OUTBOX_INVALID',
      );
    },
  );
  await test(
    'sealed migration import refuses wrong account and no writer freeze',
    () async {
      await bind('synthetic-account', 'k1');
      final l = core('synthetic-account'), migration = LegacyMigration(l, rust);
      final f = asMap(
        jsonDecode(
          await File('$vectorsDir/synthetic_handoff.json').readAsString(),
        ),
      );
      final packet = asMap(f['packet']);
      Future<JsonMap> load(JsonMap p, bool frozen) => migration.importSealed(
        packet: p,
        oneTimeKey: requiredString(f['key']),
        expectedDeviceId: 'synthetic-migrated',
        expectedCurve: 'wrong',
        expectedEd: 'wrong',
        oldWriterStopped: frozen,
        authenticatedHandoff: true,
      );
      await expectFailure(
        () => load(packet, false),
        'LEGACY_EXPORT_NOT_AUTHENTICATED_OR_FROZEN',
      );
      await expectFailure(
        () => load({...packet, 'accountId': 'wrong'}, true),
        'LEGACY_DEVICE_MISMATCH',
      );
      // Correct GCM + wrong independent identity must still reject.
      await expectFailure(() => load(packet, true), 'LEGACY_IDENTITY_MISMATCH');
      expectTrue(!db.rows.containsKey('synthetic-account'));
      await l.close();
    },
  );
  await test(
    'private notification rejects body, account filters, duplicate taps and logout',
    () async {
      expectTrue(
        PrivatePushHint.parse({
              'kind': 'private_message',
              'eventId': 'e',
              'accountBinding': 'a',
              'text': 'secret',
            }) ==
            null,
      );
      final p = FakePushPlatform(), r = FakeRegistry(), local = FakeLocal();
      int opens = 0;
      final coordinator = PushCoordinator(
        platform: p,
        registry: r,
        local: local,
        dedup: FakeDedup(),
        openAuthorizedEvent: (_) async {
          opens++;
        },
        serverContractVerified: true,
      );
      await coordinator.start(accountBinding: 'a', installationId: 'device');
      const event = PrivatePushHint('e', 'a');
      p.r.add(event);
      p.r.add(event);
      p.r.add(const PrivatePushHint('x', 'b'));
      p.o.add(event);
      local.taps.add(event);
      await Future<void>.delayed(const Duration(milliseconds: 40));
      expectTrue(local.shows == 1 && opens == 1 && r.upserts == 1);
      await coordinator.stop();
      p.r.add(event);
      expectTrue(r.unregisters == 1 && local.clears == 1);
      await coordinator.dispose();
      await p.dispose();
      await local.taps.close();
    },
  );
  await test('push server and WNS default fail closed', () async {
    final p = FakePushPlatform(), r = FakeRegistry(), local = FakeLocal();
    final c = PushCoordinator(
      platform: p,
      registry: r,
      local: local,
      dedup: FakeDedup(),
      openAuthorizedEvent: (_) async {},
    );
    await expectFailure(
      () => c.start(accountBinding: 'a', installationId: 'device'),
      'PUSH_REGISTRATION_SERVER_UNAVAILABLE',
    );
    expectTrue(r.upserts == 0);
    await expectFailure(WindowsWnsPush().credential, 'WNS_NATIVE_NOT_VERIFIED');
    await c.dispose();
    await p.dispose();
    await local.taps.close();
  });
  await a.close();
  await b.close();
  return passes;
}

Future<void> main(List<String> args) async {
  final bin = args.isNotEmpty ? args[0] : 'rust/target/debug/olm_experiment';
  stdout.writeln('TOTAL ${await runOfflineSuite(bin)} PASS');
}
