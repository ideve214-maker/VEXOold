import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'drift_store_selftest.dart' show auditNoPlaintextFiles;

/// Call from the existing DriftAppDatabase integration test with a temporary DB
/// and synthetic device key. This helper intentionally does not guess your
/// DriftAppDatabase constructor, encryption key service or rekey API.
/// Wrong-key callback MUST attempt a keyed read and throw, not just open handle.
void registerSqlCipherHistoryConformance({
  required Future<void> Function(String canary) writeDecryptAndClose,
  required Future<void> Function() openWithWrongKeyAndRead,
  required Future<void> Function(String canary) rotateAndVerifyCorrectKey,
  required Future<Iterable<File>> Function() databaseWalShmFiles,
}) {
  const canary = 'VEXO_SYNTHETIC_SQLCIPHER_B63C80B5';
  test(
    'real SQLCipher: wrong key cannot query, rekey preserves rows, no plaintext DB/WAL/SHM',
    () async {
      await writeDecryptAndClose(canary);
      await auditNoPlaintextFiles(await databaseWalShmFiles(), canary);
      await expectLater(openWithWrongKeyAndRead(), throwsA(anything));
      await rotateAndVerifyCorrectKey(canary);
      await auditNoPlaintextFiles(await databaseWalShmFiles(), canary);
    },
  );
}
