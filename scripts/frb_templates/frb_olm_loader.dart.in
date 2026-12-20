// Activated only after successful real FRB generation.
import 'dart:io';
import 'package:flutter_rust_bridge/flutter_rust_bridge_for_generated.dart';
import 'generated/frb_generated.dart';
import 'generated/api/olm.dart' as native;
import 'olm_bridge.dart';

Future<RustOlmBridge> initializeVexoOlmBridge() async {
  final ExternalLibrary library;
  if (Platform.isAndroid) {
    library = ExternalLibrary.open('libvexo_olm_bridge.so');
  } else if (Platform.isIOS) {
    library = ExternalLibrary.process(iKnowHowToUseIt: true);
  } else if (Platform.isWindows) {
    // Load from executable directory, not untrusted current working directory.
    library = ExternalLibrary.open(
      '${File(Platform.resolvedExecutable).parent.path}\\vexo_olm_bridge.dll',
    );
  } else {
    throw const OlmFailure('RUST_PLATFORM_UNSUPPORTED');
  }
  await VexoRustLib.init(externalLibrary: library);
  return RustOlmBridge((request) => native.olmCall(request: request));
}
