import 'package:drift/drift.dart';
import 'olm_state_store.dart';

/// Add these SQL statements to the existing SQLCipher migration (no new DB).
const olmStateMigrationSql = '''
CREATE TABLE IF NOT EXISTS vexo_olm_state (
  account_id TEXT PRIMARY KEY NOT NULL,
  sealed_blob TEXT NOT NULL
)
''';
const olmReceiptMigrationSql = '''
CREATE TABLE IF NOT EXISTS vexo_olm_receipt (
  account_id TEXT NOT NULL,
  receipt_id TEXT NOT NULL,
  sealed_blob TEXT NOT NULL,
  PRIMARY KEY(account_id,receipt_id)
)
''';

/// Pass existing encrypted DriftAppDatabase. Only sealed AEAD blobs enter SQL.
final class DriftAtomicCiphertextStore implements AtomicCiphertextStore {
  final GeneratedDatabase db;
  DriftAtomicCiphertextStore(this.db);
  @override
  Future<String?> read(String accountId) async {
    final row = await db
        .customSelect(
          'SELECT sealed_blob FROM vexo_olm_state WHERE account_id=?',
          variables: [Variable<String>(accountId)],
        )
        .getSingleOrNull();
    return row?.read<String>('sealed_blob');
  }

  @override
  Future<String?> readReceipt(String accountId, String receiptId) async {
    final row = await db
        .customSelect(
          'SELECT sealed_blob FROM vexo_olm_receipt WHERE account_id=? AND receipt_id=?',
          variables: [Variable<String>(accountId), Variable<String>(receiptId)],
        )
        .getSingleOrNull();
    return row?.read<String>('sealed_blob');
  }

  Future<int> _changes() async =>
      (await db.customSelect('SELECT changes() AS n').getSingle()).read<int>(
        'n',
      );
  @override
  Future<bool> compareAndSet(
    String accountId,
    String? expected,
    String next, {
    String? receiptId,
    String? sealedReceipt,
  }) => db.transaction(() async {
    if ((receiptId == null) != (sealedReceipt == null)) {
      throw StateError('RECEIPT_INVALID');
    }
    final actual = await read(accountId);
    if (actual != expected) return false;
    if (receiptId != null && await readReceipt(accountId, receiptId) != null) {
      return false;
    }
    if (actual == null) {
      await db.customStatement(
        'INSERT INTO vexo_olm_state(account_id,sealed_blob) VALUES(?,?)',
        [accountId, next],
      );
    } else {
      await db.customStatement(
        'UPDATE vexo_olm_state SET sealed_blob=? WHERE account_id=? AND sealed_blob=?',
        [next, accountId, expected],
      );
      if (await _changes() != 1) throw StateError('OLM_STATE_CAS_FAILED');
    }
    // Any failure rolls back the preceding ratchet mutation.
    if (receiptId != null) {
      await db.customStatement(
        'INSERT INTO vexo_olm_receipt(account_id,receipt_id,sealed_blob) VALUES(?,?,?)',
        [accountId, receiptId, sealedReceipt],
      );
    }
    return true;
  });
  @override
  Future<bool> replaceReceipt(
    String accountId,
    String receiptId,
    String expected,
    String next,
  ) => db.transaction(() async {
    await db.customStatement(
      'UPDATE vexo_olm_receipt SET sealed_blob=? WHERE account_id=? AND receipt_id=? AND sealed_blob=?',
      [next, accountId, receiptId, expected],
    );
    return await _changes() == 1;
  });
  Future<List<String>> receiptIds(String accountId) async {
    final rows = await db
        .customSelect(
          'SELECT receipt_id FROM vexo_olm_receipt WHERE account_id=?',
          variables: [Variable<String>(accountId)],
        )
        .get();
    return rows.map((r) => r.read<String>('receipt_id')).toList();
  }
}
