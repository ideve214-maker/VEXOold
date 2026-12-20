import 'dart:io';
import 'juggle_native_port.dart';

/// TODO mobile: pin juggle_im 0.10.72; verify SDK server address, lifecycle,
/// callback removal, custom encrypted message payload and recall on device.
/// TODO Windows: vendor-signed DLL plus official ABI/header and redistribution terms.
JuggleNativePort platformJugglePort({
  JuggleNativePort? mobile,
  JuggleNativePort? windows,
}) {
  if (Platform.isAndroid || Platform.isIOS) {
    return mobile ??
        const UnavailableJuggleNativePort('JUGGLE_MOBILE_SDK_NOT_VERIFIED');
  }
  if (Platform.isWindows) {
    return windows ??
        const UnavailableJuggleNativePort('JUGGLE_WINDOWS_SSE_ONLY');
  }
  return const UnavailableJuggleNativePort('JUGGLE_PLATFORM_UNSUPPORTED');
}
