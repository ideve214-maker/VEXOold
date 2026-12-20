/// Real generated FRB -> native Rust dynamic library, synthetic only.
library;
import 'dart:io';
import 'dart:convert';
import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';
import 'package:client/features/chat/data/stage5/generated/frb_generated.dart';
import 'package:client/features/chat/data/stage5/generated/api/olm.dart' as ffi;
import 'package:client/features/chat/data/stage5/olm_bridge.dart';
import '../../test/stage5/standalone_selftest.dart' show runOfflineSuite;

void check(bool ok) {
  if (!ok) throw StateError('FRB_SMOKE_FAILED');
}

Future<void> main(List<String> args) async {
  if (args.length != 1) {
    throw ArgumentError('Pass absolute native library path');
  }
  await VexoRustLib.init(externalLibrary: ExternalLibrary.open(args.single));
  try {
    final bridge = RustOlmBridge((req) => ffi.olmCall(request: req));
    final data = asMap(
      jsonDecode(
        await File(
          'experiments/p0_1/vectors/synthetic_vectors.json',
        ).readAsString(),
      ),
    );
    int n = 0;
    for (final v in (data['vectors'] as List).map(asMap)) {
      final m = asMap(v['message']), sender = asMap(v['senderIdentity']);
      final r = await bridge.call('decrypt', {
        'accountPickle': v['receiverAccountPickle'],
        'sessionPickle': v['receiverSessionPickle'],
        'peerCurve': sender['curve25519'],
        'sessionId': m['sessionId'],
        'message': {'type': m['type'], 'body': m['body']},
      });
      check(r['result'] == v['expected']);
      stdout.writeln('PASS generated FRB: ${v['name']}');
      n++;
    }
    try {
      await bridge.call('inspect', {'accountPickle': 'broken'});
      throw StateError('expected rejection');
    } on OlmFailure catch (e) {
      check(e.code == 'ACCOUNT_PICKLE_INVALID');
      stdout.writeln('PASS generated FRB: corrupt pickle rejected');
      n++;
    }
    stdout.writeln('VECTOR TOTAL $n PASS');
    final suite = await runOfflineSuite('', bridge: bridge);
    stdout.writeln('FULL FRB SUITE TOTAL $suite PASS');
  } finally {
    VexoRustLib.dispose();
  }
}
