import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'standalone_selftest.dart';

void main() {
  final path =
      Platform.environment['VEXO_OLM_EXPERIMENT'] ??
      'rust/target/debug/olm_experiment${Platform.isWindows ? '.exe' : ''}';
  test(
    'P0-1/P0-2/P0-3/P0-4/P1 stage5 offline suite (real native crypto)',
    () async {
      expect(await runOfflineSuite(path), 19);
    },
    skip: File(path).existsSync()
        ? false
        : 'Build Rust experiment first; no fake crypto used.',
  );
}
