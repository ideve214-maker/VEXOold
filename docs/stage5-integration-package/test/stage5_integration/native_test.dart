import 'dart:io';
import 'package:flutter_test/flutter_test.dart';
import 'native_probe.dart';
import 'database_probe.dart';

void main() {
  final path = Platform.environment['VEXO_TEST_BRIDGE'];
  test(
    'SQLCipher v1->v2 synthetic files',
    runDbProbe,
    skip: path == null ? 'Set VEXO_TEST_BRIDGE and supply SQLCipher' : false,
  );
  test(
    'native FRB + SQLCipher, HTTP recorder only',
    () => runNativeProbe(path!),
    skip: path == null ? 'Set VEXO_TEST_BRIDGE and supply SQLCipher' : false,
  );
}
