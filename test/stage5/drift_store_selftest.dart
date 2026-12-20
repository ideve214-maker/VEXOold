import 'dart:convert';
import 'dart:io';
import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:client/features/chat/data/stage5/drift_olm_state_store.dart';
import 'package:client/features/chat/data/stage5/drift_ciphertext_outbox.dart';
import 'package:client/features/chat/data/stage5/ciphertext_outbox.dart';
import 'package:client/features/notifications/data/stage5/drift_push_dedup.dart';
import 'standalone_selftest.dart';

/// Isolated SQL fixture only. NEVER use as production database, no assertion
/// about real SQLCipher build. Actual user DB remains unchanged.
final class Stage5SqlFixture extends GeneratedDatabase {
  Stage5SqlFixture(super.executor);
  @override
  int get schemaVersion => 1;
  @override
  Iterable<TableInfo> get allTables => const [];
}

Future<void> createStage5Tables(GeneratedDatabase db) async {
  for (final sql in [
    olmStateMigrationSql,
    olmReceiptMigrationSql,
    ciphertextOutboxMigrationSql,
    pushDedupMigrationSql,
  ]) {
    await db.customStatement(sql);
  }
}

bool containsBytes(List<int> haystack, List<int> needle) {
  if (needle.isEmpty) return true;
  for (var i = 0; i + needle.length <= haystack.length; i++) {
    var match = true;
    for (var j = 0; j < needle.length; j++) {
      if (haystack[i + j] != needle[j]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

Future<void> auditNoPlaintextFiles(Iterable<File> files, String canary) async {
  if (canary.isEmpty) throw StateError('empty canary');
  final needle = utf8.encode(canary);
  for (final file in files) {
    if (await file.exists()) {
      if (containsBytes(await file.readAsBytes(), needle)) {
        throw StateError('PLAINTEXT_ON_DISK');
      }
    }
  }
}

Future<void> runDriftStoreSuite(String binary) async {
  final dir = await Directory.systemTemp.createTemp('vexo-stage5-synthetic');
  final file = File('${dir.path}/fixture.sqlite');
  final db = Stage5SqlFixture(NativeDatabase(file));
  const marker = 'SYNTHETIC_PRIVATE_SQLITE_308df5dc';
  bool closed = false;
  try {
    await createStage5Tables(db);
    final store = DriftAtomicCiphertextStore(db);
    final dedup = DriftPushDedup(db);
    final rust = processBridge(binary);
    final key = (await rust.call('randomKey'))['key'];
    final first = await rust.call('localSeal', {
      'key': key,
      'aad': 'fixture',
      'plaintext': marker,
    });
    final state = jsonEncode(first);
    final second = await rust.call('localSeal', {
      'key': key,
      'aad': 'fixture2',
      'plaintext': marker,
    });
    final next = jsonEncode(second);
    checkEqual(await store.compareAndSet('account-a', null, state), true);
    checkEqual(await store.read('account-b'), null);
    checkEqual(await store.compareAndSet('account-a', 'bad', next), false);
    await db.customStatement('''
      CREATE TRIGGER reject_receipt BEFORE INSERT ON vexo_olm_receipt
      BEGIN SELECT RAISE(ABORT, 'synthetic rollback'); END
    ''');
    await checkThrows(
      store.compareAndSet(
        'account-a',
        state,
        next,
        receiptId: 'r',
        sealedReceipt: next,
      ),
    );
    checkEqual(await store.read('account-a'), state);
    checkEqual(await store.readReceipt('account-a', 'r'), null);
    await db.customStatement('DROP TRIGGER reject_receipt');
    checkEqual(
      await store.compareAndSet(
        'account-a',
        state,
        next,
        receiptId: 'r',
        sealedReceipt: state,
      ),
      true,
    );
    checkEqual(await store.read('account-a'), next);
    checkEqual(await store.readReceipt('account-a', 'r'), state);
    checkEqual(await store.readReceipt('account-b', 'r'), null);
    checkEqual(await store.replaceReceipt('account-a', 'r', state, next), true);
    checkEqual(await store.readReceipt('account-a', 'r'), next);
    checkEqual(await dedup.claim('a', 'event', 'display'), true);
    checkEqual(await dedup.claim('a', 'event', 'display'), false);
    checkEqual(await dedup.claim('a', 'event', 'open'), true);
    checkEqual(await dedup.claim('b', 'event', 'display'), true);
    // Real persisted Olm outbox entry from synthetic test vector only.
    final fixture =
        jsonDecode(
              await File(
                'experiments/p0_1/vectors/synthetic_vectors.json',
              ).readAsString(),
            )
            as Map;
    final vector = (fixture['vectors'] as List).first as Map;
    final m = vector['message'] as Map;
    final ct = jsonEncode({
      'v': 1,
      'envelopes': [
        {'deviceId': 'synthetic', ...m},
      ],
    });
    final prepared =
        PreparedCiphertextRequest('/api/message-requests', 'scope', 'c', {
          'userId': 'u',
          'encrypted': true,
          'senderDeviceId': 'a',
          'clientId': 'c',
          'ciphertext': ct,
        });
    final outbox = DriftCiphertextOutbox(db, 'account-a');
    final saved = await outbox.putIfAbsent(prepared);
    checkEqual(saved.body['ciphertext'], ct);
    checkEqual((await outbox.putIfAbsent(prepared)).encode(), saved.encode());
    checkEqual(await DriftCiphertextOutbox(db, 'account-b').find('c'), null);
    await outbox.markAcknowledged('c');
    await db.close();
    closed = true;
    await auditNoPlaintextFiles([
      file,
      File('${file.path}-wal'),
      File('${file.path}-shm'),
    ], marker);
  } finally {
    if (!closed) await db.close();
    await dir.delete(recursive: true);
  }
}

void checkEqual(Object? actual, Object? expected) {
  if (actual != expected) throw StateError('SQL_FIXTURE_ASSERTION');
}

Future<void> checkThrows(Future<Object?> operation) async {
  try {
    await operation;
  } catch (_) {
    return;
  }
  throw StateError('SQL_FIXTURE_EXPECTED_ROLLBACK');
}

Future<void> main(List<String> args) async {
  final binary = args.isNotEmpty
      ? args.first
      : 'rust/target/debug/olm_experiment${Platform.isWindows ? '.exe' : ''}';
  await runDriftStoreSuite(binary);
  stdout.writeln(
    'PASS real SQLite transaction rollback, state+receipt commit, rotation, isolation, outbox, push dedup and raw file scan',
  );
}
