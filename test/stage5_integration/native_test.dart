import 'dart:ffi';
import 'package:client/core/data/drift/db_key_store.dart';
import 'package:client/core/data/drift/drift_app_database.dart';
import 'package:client/features/chat/data/stage5/integration/database.dart';
import 'package:sqlite3/open.dart';
import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'native_probe.dart';
import 'database_probe.dart';

void main() {
  final cipher = Platform.environment['VEXO_TEST_SQLCIPHER'];
  if (cipher != null) {
    open.overrideFor(OperatingSystem.linux, () => DynamicLibrary.open(cipher));
  }
  final path = Platform.environment['VEXO_TEST_BRIDGE'];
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
      expect(await a.read('a'), 's');
      expect(await db.getKv('a', 'old'), {'v': 1});
      await db.withStage5Database(
        'a',
        (handle) => handle.customStatement('DROP TRIGGER block_erase'),
      );
      await db.clearAccount('a');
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
