import 'dart:async';
import 'dart:convert';
import 'package:drift/drift.dart';
import '../../../../notifications/data/stage5/drift_push_dedup.dart';
import '../../../../notifications/data/stage5/push_contract.dart';
import '../drift_ciphertext_outbox.dart';
import '../drift_olm_state_store.dart';
import '../olm_state_store.dart';
import '../ciphertext_outbox.dart';
import '../olm_bridge.dart';

const _tables = [
  'vexo_olm_state',
  'vexo_olm_receipt',
  'vexo_private_outbox',
  'vexo_push_seen',
];
const _columns = [
  'account_id,sealed_blob',
  'account_id,receipt_id,sealed_blob',
  'account_id,client_id,wire_request,acknowledged',
  'account_binding,event_id,purpose,seen_at',
];
const _keys = [
  'account_id',
  'account_id,receipt_id',
  'account_id,client_id',
  'account_binding,event_id,purpose',
];

Future<void> installStage5Tables(GeneratedDatabase db) async {
  for (final sql in [
    olmStateMigrationSql,
    olmReceiptMigrationSql,
    ciphertextOutboxMigrationSql,
    pushDedupMigrationSql,
  ]) {
    await db.customStatement(sql);
  }
  for (var i = 0; i < _tables.length; i++) {
    final rows = await db
        .customSelect('PRAGMA table_info(${_tables[i]})')
        .get();
    final names = rows.map((r) => r.read<String>('name')).join(',');
    final pk = rows.where((r) => r.read<int>('pk') > 0).toList()
      ..sort((a, b) => a.read<int>('pk').compareTo(b.read<int>('pk')));
    if (names != _columns[i] ||
        pk.map((r) => r.read<String>('name')).join(',') != _keys[i] ||
        rows.any((r) => r.read<int>('notnull') != 1)) {
      throw StateError('STAGE5_SCHEMA_MISMATCH');
    }
  }
}

MigrationStrategy stage5Migration(GeneratedDatabase db) => MigrationStrategy(
  onCreate: (m) => db.transaction(() async {
    await m.createAll();
    await installStage5Tables(db);
  }),
  onUpgrade: (m, from, to) async {
    if (from != 1 || to != 2) throw StateError('UNSUPPORTED_SCHEMA_UPGRADE');
    await db.transaction(() => installStage5Tables(db));
  },
);

/// Only inside an account transaction, after parking sealed state for logout
/// or for explicit erasure. Never use for key loss or migration failure.
Future<void> eraseStage5Tables(GeneratedDatabase db) async {
  for (final name in _tables) {
    await db.customStatement('DELETE FROM $name');
  }
}

typedef AccountRun =
    Future<T> Function<T>(
      String account,
      Future<T> Function(GeneratedDatabase db) action,
    );

abstract interface class Stage5DatabaseOwner {
  Future<T> withStage5Database<T>(
    String accountId,
    Future<T> Function(GeneratedDatabase db) action,
  );
}

class _Mutation {
  final String? expected;
  final String next;
  _Mutation(this.expected, this.next);
}

class _Plan {
  final AccountStores owner;
  _Mutation? mutation;
  bool finished = false;
  _Plan(this.owner);
}

/// The existing account queue owns the SQLCipher connection. No handle escapes it.
final class AccountStores
    implements AtomicCiphertextStore, CiphertextOutbox, PushEventDedupStore {
  final String account;
  final AccountRun run;
  final bool Function() active;
  final String? pushBinding;
  final Object _zoneKey = Object();
  AccountStores(this.account, this.run, this.active, {this.pushBinding});
  void _check(String id) {
    if (!active() || id != account || id.isEmpty) {
      throw const OlmFailure('ACCOUNT_SCOPE_MISMATCH');
    }
  }

  Future<T> _use<T>(Future<T> Function(GeneratedDatabase db) action) async {
    _check(account);
    final result = await run<T>(account, (db) async {
      _check(account);
      return action(db);
    });
    _check(account);
    return result;
  }

  @override
  Future<String?> read(String a) {
    _check(a);
    return _use((db) => DriftAtomicCiphertextStore(db).read(a));
  }

  @override
  Future<String?> readReceipt(String a, String id) {
    _check(a);
    return _use((db) => DriftAtomicCiphertextStore(db).readReceipt(a, id));
  }

  @override
  Future<bool> replaceReceipt(
    String a,
    String id,
    String expected,
    String next,
  ) {
    _check(a);
    return _use(
      (db) =>
          DriftAtomicCiphertextStore(db).replaceReceipt(a, id, expected, next),
    );
  }

  @override
  Future<bool> compareAndSet(
    String a,
    String? expected,
    String next, {
    String? receiptId,
    String? sealedReceipt,
  }) async {
    _check(a);
    final plan = Zone.current[_zoneKey] as _Plan?;
    if (plan != null) {
      if (plan.finished ||
          plan.owner != this ||
          plan.mutation != null ||
          receiptId != null ||
          sealedReceipt != null ||
          expected == null) {
        throw const OlmFailure('INVALID_SEND_MUTATION');
      }
      plan.mutation = _Mutation(expected, next);
      return true;
    }
    return _use(
      (db) => DriftAtomicCiphertextStore(db).compareAndSet(
        a,
        expected,
        next,
        receiptId: receiptId,
        sealedReceipt: sealedReceipt,
      ),
    );
  }

  /// Only used by the sealed private client's internal builder. It must never
  /// publish a result or make the HTTP message request until this future returns.
  Future<PreparedCiphertextRequest> prepareOnce(
    String id,
    Future<PreparedCiphertextRequest> Function() build,
  ) async {
    final saved = await find(id);
    if (saved != null) return saved;
    final plan = _Plan(this);
    late final PreparedCiphertextRequest value;
    try {
      value = await runZoned(build, zoneValues: {_zoneKey: plan});
    } finally {
      plan.finished = true;
    }
    final op = plan.mutation;
    if (op == null || value.clientId != id) {
      throw const OlmFailure('MISSING_RATCHET_UPDATE');
    }
    return _use(
      (db) => db.transaction(() async {
        final box = DriftCiphertextOutbox(db, account);
        final prior = await box.find(id);
        if (prior != null) return prior;
        if (!await DriftAtomicCiphertextStore(
          db,
        ).compareAndSet(account, op.expected, op.next)) {
          throw const OlmFailure('STATE_CONFLICT');
        }
        final stored = await box.putIfAbsent(value);
        if (stored.encode() != value.encode()) {
          throw const OlmFailure('OUTBOX_CONFLICT');
        }
        _check(account);
        return stored;
      }),
    );
  }

  @override
  Future<PreparedCiphertextRequest?> find(String id) =>
      _use((db) => DriftCiphertextOutbox(db, account).find(id));
  @override
  Future<PreparedCiphertextRequest> putIfAbsent(PreparedCiphertextRequest v) =>
      _use((db) => DriftCiphertextOutbox(db, account).putIfAbsent(v));
  @override
  Future<void> markAcknowledged(String id) =>
      _use((db) => DriftCiphertextOutbox(db, account).markAcknowledged(id));
  Future<PreparedCiphertextRequest?> pendingText(
    String cid,
    String peer,
  ) => _use((db) async {
    final rows = await db
        .customSelect(
          'SELECT wire_request FROM vexo_private_outbox WHERE account_id=? AND acknowledged=0 ORDER BY rowid',
          variables: [Variable<String>(account)],
        )
        .get();
    for (final row in rows) {
      final request = PreparedCiphertextRequest.decode(
        row.read<String>('wire_request'),
      );
      final scope = jsonDecode(request.scope);
      if (scope is List &&
          scope.length == 4 &&
          scope.first == 'text' &&
          scope[1] == cid &&
          scope[2] == peer) {
        return request;
      }
    }
    return null;
  });

  Future<void> completeText(PreparedCiphertextRequest sent) => _use((db) async {
    final count = await db.customUpdate(
      'DELETE FROM vexo_private_outbox WHERE account_id=? AND client_id=? AND wire_request=?',
      variables: [
        Variable<String>(account),
        Variable<String>(sent.clientId),
        Variable<String>(sent.encode()),
      ],
    );
    if (count != 1) throw const OlmFailure('OUTBOX_CONFLICT');
  });

  @override
  Future<bool> claim(String binding, String id, String purpose) {
    if (binding != pushBinding || binding.isEmpty) {
      throw const OlmFailure('PUSH_ACCOUNT_MISMATCH');
    }
    return _use((db) => DriftPushDedup(db).claim(binding, id, purpose));
  }
}
