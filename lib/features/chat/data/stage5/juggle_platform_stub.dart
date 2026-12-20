import 'juggle_native_port.dart';

JuggleNativePort platformJugglePort({
  JuggleNativePort? mobile,
  JuggleNativePort? windows,
}) => const UnavailableJuggleNativePort('JUGGLE_PLATFORM_UNSUPPORTED');
