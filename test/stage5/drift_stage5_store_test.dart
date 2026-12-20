import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'drift_store_selftest.dart';

void main() {
  final binary =
      Platform.environment['VEXO_OLM_EXPERIMENT'] ??
      'rust/target/debug/olm_experiment${Platform.isWindows ? '.exe' : ''}';
  test(
    'Drift CAS+receipt real SQLite transaction rollback, rotation, isolation and wire outbox',
    () => runDriftStoreSuite(binary),
    skip: File(binary).existsSync() ? false : 'Build Rust experiment first',
  );
}
