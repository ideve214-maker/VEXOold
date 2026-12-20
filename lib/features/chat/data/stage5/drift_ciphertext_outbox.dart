import 'package:drift/drift.dart';
import 'ciphertext_outbox.dart';
import 'olm_bridge.dart';

const ciphertextOutboxMigrationSql = '''
CREATE TABLE IF NOT EXISTS vexo_private_outbox (
  account_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  wire_request TEXT NOT NULL,
  acknowledged INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY(account_id,client_id)
)
''';

final class DriftCiphertextOutbox implements CiphertextOutbox {
  final GeneratedDatabase db;
  final String accountId;
  DriftCiphertextOutbox(this.db, this.accountId) {
    if (accountId.isEmpty) throw ArgumentError('accountId');
  }
  @override
  Future<PreparedCiphertextRequest?> find(String clientId) async {
    final row = await db
        .customSelect(
          'SELECT wire_request FROM vexo_private_outbox WHERE account_id=? AND client_id=?',
          variables: [Variable<String>(accountId), Variable<String>(clientId)],
        )
        .getSingleOrNull();
    return row == null
        ? null
        : PreparedCiphertextRequest.decode(row.read<String>('wire_request'));
  }

  @override
  Future<PreparedCiphertextRequest> putIfAbsent(
    PreparedCiphertextRequest v,
  ) => db.transaction(() async {
    // Decode strictly before writing: no unknown plaintext fields.
    final encoded = v.encode();
    PreparedCiphertextRequest.decode(encoded);
    await db.customStatement(
      'INSERT OR IGNORE INTO vexo_private_outbox(account_id,client_id,wire_request) VALUES(?,?,?)',
      [accountId, v.clientId, encoded],
    );
    return await find(v.clientId) ??
        (throw const OlmFailure('OUTBOX_COMMIT_FAILED'));
  });
  @override
  Future<void> markAcknowledged(String clientId) => db.customStatement(
    'UPDATE vexo_private_outbox SET acknowledged=1 WHERE account_id=? AND client_id=?',
    [accountId, clientId],
  );
}
