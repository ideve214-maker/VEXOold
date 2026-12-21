import 'dart:convert';
import 'dart:ffi';
import 'dart:io';

import 'package:client/core/data/drift/db_key_store.dart';
import 'package:client/core/data/drift/drift_app_database.dart';
import 'package:client/features/chat/data/stage5/integration/database.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqlite3/open.dart';

import 'database_probe.dart';

import 'native_probe.dart';

void main() {
  final cipher = Platform.environment['VEXO_TEST_SQLCIPHER'];
  if (cipher != null) {
    open.overrideFor(OperatingSystem.linux, () => DynamicLibrary.open(cipher));
  }
  final path = Platform.environment['VEXO_TEST_BRIDGE'];
  test(
    'The encrypted 11-table client v1 file upgrades in place to 15 tables',
    () async {
      // sqlite_master DDL exported from the unmodified be8dfaa Drift database.
      final ddl =
          jsonDecode(
                await File('test/fixtures/drift_v1_schema.json').readAsString(),
              )
              as List;
      expect(ddl, hasLength(11));
      final dir = await Directory.systemTemp.createTemp('vexo-v1-');
      final keys = InMemoryDbKeyStore();
      final host = DriftAppDatabase(keyStore: keys, directory: () async => dir);
      addTearDown(() async {
        await host.closeAll();
        await dir.delete(recursive: true);
      });
      const account = 'synthetic-account';
      final name = base64Url.encode(utf8.encode(account));
      final file = File('${dir.path}/vexo_databases/vexo_db_$name.db');
      await file.parent.create(recursive: true);
      final v1 = ProbeDb(file, 1, await keys.keyFor(account));
      try {
        for (final sql in ddl.cast<String>()) {
          await v1.customStatement(sql);
        }
        await v1.customStatement('INSERT INTO kv_entries VALUES (?,?)', [
          'cursor',
          '{"offset":42}',
        ]);
        await v1.customStatement(
          'INSERT INTO encrypted_history VALUES (?,?,?,?)',
          ['c', 'm', 'old-sealed-history', 1],
        );
        await v1.customStatement(
          'INSERT INTO encrypted_drafts VALUES (?,?,?)',
          ['c', 'old-sealed-draft', 1],
        );
      } finally {
        await v1.close();
      }
      expect(await host.getKv(account, 'cursor'), {'offset': 42});
      expect(
        await host.getCiphertext(
          accountId: account,
          conversationId: 'c',
          messageId: 'm',
        ),
        'old-sealed-history',
      );
      expect(
        await host.getDraftCiphertext(accountId: account, conversationId: 'c'),
        'old-sealed-draft',
      );
      await host.withStage5Database(account, (db) async {
        final actual = await db
            .customSelect(
              "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
            )
            .get();
        expect(actual, hasLength(15));
        expect(
          actual.map((row) => row.data['name']),
          unorderedEquals(db.allTables.map((t) => t.actualTableName)),
        );
        final version = await db
            .customSelect('PRAGMA user_version')
            .getSingle();
        expect(version.data.values.single, 2);
      });
      final stores = AccountStores(
        account,
        host.withStage5Database,
        () => true,
      );
      expect(await stores.read(account), isNull);
      expect(await stores.compareAndSet(account, null, 'sealed-v2'), isTrue);
      await host.closeAccount(account);
      expect(await stores.read(account), 'sealed-v2');
      expect(await host.getKv(account, 'cursor'), {'offset': 42});
    },
    skip: cipher == null && path == null ? 'Supply SQLCipher' : false,
  );

  test(
    'Host database keeps account state on logout and clears all four tables atomically',
    () async {
      final dir = await Directory.systemTemp.createTemp('vexo-host-');
      final keys = InMemoryDbKeyStore();
      final db = DriftAppDatabase(keyStore: keys, directory: () async => dir);
      addTearDown(() async {
        await db.closeAll();
        await dir.delete(recursive: true);
      });
      expect(db.schemaVersion, 2);
      final a = AccountStores(
        'a',
        db.withStage5Database,
        () => true,
        pushBinding: 'binding',
      );
      final b = AccountStores('b', db.withStage5Database, () => true);
      await db.putKv('a', 'old', {'v': 1});
      expect(
        await a.compareAndSet(
          'a',
          null,
          's',
          receiptId: 'r',
          sealedReceipt: 'sr',
        ),
        isTrue,
      );
      expect(await b.compareAndSet('b', null, 'other'), isTrue);
      expect(await a.claim('binding', 'e', 'open'), isTrue);
      await db.withStage5Database('a', (handle) async {
        expect(handle.allTables.length, 15);
        await handle.customStatement(
          "INSERT INTO vexo_private_outbox VALUES ('a','id','synthetic',0)",
        );
      });
      await db.closeAccount('a');
      expect(await a.read('a'), 's');
      expect(await a.readReceipt('a', 'r'), 'sr');
      await db.withStage5Database(
        'a',
        (handle) => handle.customStatement(
          "CREATE TRIGGER block_erase BEFORE DELETE ON vexo_push_seen BEGIN SELECT RAISE(ABORT,'rollback'); END",
        ),
      );
      await expectLater(db.clearAccount('a'), throwsA(anything));
      await expectLater(db.endStage5Session('a'), throwsA(anything));
      expect(await a.read('a'), 's');
      expect(await db.getKv('a', 'old'), {'v': 1});
      await db.withStage5Database(
        'a',
        (handle) => handle.customStatement('DROP TRIGGER block_erase'),
      );
      await db.endStage5Session('a');
      await db.withStage5Database('a', (handle) async {
        for (final name in [
          'olm_state',
          'olm_receipt',
          'private_outbox',
          'push_seen',
        ]) {
          expect(
            await handle.customSelect('SELECT * FROM vexo_$name').get(),
            isEmpty,
          );
        }
      });
      expect(await b.read('b'), 'other');
      expect(await db.getKv('a', 'old'), {'v': 1});
      final active = AccountStores(
        'a',
        db.withActiveStage5Database,
        () => true,
      );
      expect(await active.read('a'), 's');
      expect(await active.readReceipt('a', 'r'), isNull);
      await db.endStage5Session('a');
      await db.clearAccount('a');
      expect(await active.read('a'), isNull);
      expect(await db.getKv('a', 'old'), isNull);
      expect(await a.read('a'), isNull);
      expect(await a.readReceipt('a', 'r'), isNull);
      expect(await a.find('id'), isNull);
      expect(await a.claim('binding', 'e', 'open'), isTrue);
      expect(await b.read('b'), 'other');
      await db.closeAll();
      final lost = InMemoryDbKeyStore();
      final reopened = DriftAppDatabase(
        keyStore: lost,
        directory: () async => dir,
      );
      await expectLater(reopened.getKv('b', 'old'), throwsStateError);
      await expectLater(lost.keyFor('b', create: false), throwsStateError);
      await reopened.closeAll();
    },
    skip: cipher == null && path == null ? 'Supply SQLCipher' : false,
  );
  test(
    'SQLCipher v1->v2 synthetic files',
    runDbProbe,
    skip: cipher == null && path == null ? 'Supply SQLCipher' : false,
  );
  test(
    'native FRB + SQLCipher, HTTP recorder only',
    () => runNativeProbe(path!),
    skip: path == null ? 'Set VEXO_TEST_BRIDGE and supply SQLCipher' : false,
  );
}
