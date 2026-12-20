import 'package:drift/drift.dart';
import 'push_contract.dart';

/// Apply on existing encrypted DB migration; no message body or push credential.
const pushDedupMigrationSql = '''
CREATE TABLE IF NOT EXISTS vexo_push_seen (
  account_binding TEXT NOT NULL,
  event_id TEXT NOT NULL,
  purpose TEXT NOT NULL,
  seen_at INTEGER NOT NULL,
  PRIMARY KEY (account_binding,event_id,purpose)
)
''';

final class DriftPushDedup implements PushEventDedupStore {
  final GeneratedDatabase db;
  DriftPushDedup(this.db);
  @override
  Future<bool> claim(
    String accountBinding,
    String eventId,
    String purpose,
  ) => db.transaction(() async {
    if (purpose != 'open' && purpose != 'display') {
      throw ArgumentError('purpose');
    }
    await db.customStatement(
      'INSERT OR IGNORE INTO vexo_push_seen VALUES (?,?,?,?)',
      [accountBinding, eventId, purpose, DateTime.now().millisecondsSinceEpoch],
    );
    final result = await db.customSelect('SELECT changes() AS n').getSingle();
    return result.read<int>('n') == 1;
  });

  /// TTL must be >= server event retry horizon.
  Future<void> pruneBefore(DateTime cutoff) => db.customStatement(
    'DELETE FROM vexo_push_seen WHERE seen_at < ?',
    [cutoff.millisecondsSinceEpoch],
  );
}
