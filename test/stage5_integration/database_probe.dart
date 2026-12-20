import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:client/features/chat/data/stage5/integration/database.dart';
import 'package:client/features/chat/data/stage5/ciphertext_outbox.dart';
import 'package:client/features/chat/data/stage5/private_wire.dart';
import '../stage5/drift_store_selftest.dart' show auditNoPlaintextFiles;

class ProbeDb extends GeneratedDatabase {
  final int version;
  ProbeDb(File f, this.version, String secret)
    : super(
        NativeDatabase(
          f,
          setup: (db) {
            db.execute("PRAGMA key = \"x'$secret'\"");
            if (db.select('PRAGMA cipher_version').isEmpty) {
              throw StateError('SQLCIPHER_REQUIRED');
            }
            db.select('SELECT count(*) FROM sqlite_master');
          },
        ),
      );
  @override
  int get schemaVersion => version;
  @override
  Iterable<TableInfo> get allTables => const [];
  @override
  MigrationStrategy get migration =>
      version == 2 ? stage5Migration(this) : MigrationStrategy();
}

void check(bool ok) {
  if (!ok) throw StateError('INTEGRATION_ASSERT');
}

Future<void> rejected(Future<Object?> Function() f) async {
  try {
    await f();
  } catch (_) {
    return;
  }
  throw StateError('FAILURE_REQUIRED');
}

String secret() => List.generate(
  32,
  (_) => Random.secure().nextInt(256).toRadixString(16).padLeft(2, '0'),
).join();
Future<void> runDbProbe() async {
  final tmp = await Directory.systemTemp.createTemp('vexo-synthetic-');
  final file = File('${tmp.path}/account.sqlite'),
      bad = File('${tmp.path}/invalid.sqlite');
  final k = secret(), next = secret();
  const marker = 'SYNTHETIC_CANARY_C000386';
  Future<void> open(ProbeDb db) async {
    await db.customSelect('SELECT count(*) FROM sqlite_master').get();
  }

  try {
    var db = ProbeDb(file, 1, k);
    await db.customStatement('CREATE TABLE old_history (value TEXT)');
    await db.customStatement('INSERT INTO old_history VALUES (?)', [marker]);
    stdout.writeln(
      'SQLCipher ${(await db.customSelect("PRAGMA cipher_version").getSingle()).data.values.first}',
    );
    await db.close();
    db = ProbeDb(file, 2, secret());
    await rejected(() => open(db));
    await db.close();
    db = ProbeDb(file, 2, k);
    await open(db);
    check(
      (await db.customSelect('SELECT value FROM old_history').getSingle())
              .data['value'] ==
          marker,
    );
    check(
      (await db.customSelect('pragma user_version').getSingle())
              .data
              .values
              .first ==
          2,
    );
    stdout.writeln('PASS wrong key rejected + v1 to v2 retains old data');
    final account = AccountStores(
      'a',
      <T>(a, fn) => fn(db),
      () => true,
      pushBinding: 'b',
    );
    check(await account.compareAndSet('a', null, 'sealed0'));
    await rejected(() => account.read('wrong'));
    await db.customStatement(
      "CREATE TRIGGER reject_r BEFORE INSERT ON vexo_olm_receipt BEGIN SELECT RAISE(ABORT,'rollback'); END",
    );
    await rejected(
      () => account.compareAndSet(
        'a',
        'sealed0',
        'sealed1',
        receiptId: 'r',
        sealedReceipt: 'sealedR',
      ),
    );
    check(
      await account.read('a') == 'sealed0' &&
          await account.readReceipt('a', 'r') == null,
    );
    await db.customStatement('DROP TRIGGER reject_r');
    check(
      await account.compareAndSet(
        'a',
        'sealed0',
        'sealed1',
        receiptId: 'r',
        sealedReceipt: 'sealedR',
      ),
    );
    check(!await account.compareAndSet('a', 'sealed0', 'stale'));
    stdout.writeln('PASS CAS + receipt rollback + account scope');
    final vectors = jsonDecode(
      await File(
        'experiments/p0_1/vectors/synthetic_vectors.json',
      ).readAsString(),
    );
    final ct = jsonEncode({
      'v': 1,
      'envelopes': [
        {'deviceId': 'd', ...vectors['vectors'][0]['message'] as Map},
      ],
    });
    var builds = 0;
    Future<PreparedCiphertextRequest> build() async {
      builds++;
      check(await account.compareAndSet('a', 'sealed1', 'sealed2'));
      return PreparedCiphertextRequest(
        '/api/message-requests',
        'scope',
        'c',
        privateEnvelopeFields(ct, 'd', 'c'),
      );
    }

    await db.customStatement(
      "CREATE TRIGGER reject_o BEFORE INSERT ON vexo_private_outbox BEGIN SELECT RAISE(ABORT,'rollback'); END",
    );
    await rejected(() => account.prepareOnce('c', build));
    check(
      await account.read('a') == 'sealed1' && await account.find('c') == null,
    );
    await db.customStatement('DROP TRIGGER reject_o');
    final sent = await account.prepareOnce('c', build);
    check(
      (await account.prepareOnce('c', build)).encode() == sent.encode() &&
          builds == 2,
    );
    check(await account.read('a') == 'sealed2');
    check(
      await account.claim('b', 'id', 'display') &&
          !await account.claim('b', 'id', 'display'),
    );
    await rejected(() => account.claim('wrong', 'id', 'display'));
    stdout.writeln(
      'PASS outbox and ratchet rollback + same clientId retry + push dedup',
    );
    await db.transaction(() => eraseStage5Tables(db));
    check(
      await account.read('a') == null &&
          await account.find('c') == null &&
          await account.readReceipt('a', 'r') == null &&
          await account.claim('b', 'id', 'display'),
    );
    await db.customStatement("PRAGMA rekey = \"x'$next'\"");
    await db.close();
    db = ProbeDb(file, 2, k);
    await rejected(() => open(db));
    await db.close();
    db = ProbeDb(file, 2, next);
    await open(db);
    check(
      (await db.customSelect('SELECT value FROM old_history').getSingle())
              .data['value'] ==
          marker,
    );
    await db.close();
    await auditNoPlaintextFiles([
      file,
      File('${file.path}-wal'),
      File('${file.path}-shm'),
    ], marker);
    stdout.writeln(
      'PASS explicit erasure + rekey + old key refusal + file scan',
    );
    db = ProbeDb(bad, 1, k);
    await db.customStatement(
      'CREATE TABLE vexo_private_outbox (unexpected TEXT)',
    );
    await db.close();
    db = ProbeDb(bad, 2, k);
    await rejected(() => open(db));
    await db.close();
    db = ProbeDb(bad, 1, k);
    check(
      (await db
              .customSelect(
                "SELECT name FROM sqlite_master WHERE name='vexo_olm_state'",
              )
              .get())
          .isEmpty,
    );
    check(
      (await db.customSelect('pragma user_version').getSingle())
              .data
              .values
              .first ==
          1,
    );
    await db.close();
    stdout.writeln('PASS failed migration rolled back, v1 intact');
    db = ProbeDb(File('${tmp.path}/fresh.sqlite'), 2, k);
    await open(db);
    check(
      (await db
                  .customSelect(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'vexo_%'",
                  )
                  .get())
              .length ==
          4,
    );
    await db.close();
    stdout.writeln('PASS clean v2 installation');
  } finally {
    await tmp.delete(recursive: true);
  }
}

Future<void> main() => runDbProbe();
