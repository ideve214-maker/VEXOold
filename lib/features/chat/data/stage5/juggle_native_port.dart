import '../chat_dto.dart';
import 'jim_event_projection.dart';

/// Our own port, not an assertion about third-party SDK API names.
abstract interface class JuggleNativePort {
  Future<void> connect(ImCredentials credentials);
  Future<void> disconnect();
  Stream<JimEventProjection> get events;
}

/// Vendor SDK/FFI or verified mobile binding must be explicitly injected.
final class UnavailableJuggleNativePort implements JuggleNativePort {
  final String reason;
  const UnavailableJuggleNativePort(this.reason);
  @override
  Future<void> connect(ImCredentials credentials) async =>
      throw StateError(reason);
  @override
  Future<void> disconnect() async {}
  @override
  Stream<JimEventProjection> get events => const Stream.empty();
}
