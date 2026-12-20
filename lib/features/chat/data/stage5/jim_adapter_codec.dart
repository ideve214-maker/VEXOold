import '../juggleim_adapter.dart';
import '../events_client.dart';
import 'jim_event_projection.dart';

/// TODO merge: wire exact ServerEvent.kind/payload and JimRawMessage constructor
/// from the merged branch. No network field guesses are made here.
final class JimAdapterCodec {
  final JimEventProjection? Function(ServerEvent event) event;
  final JimRawMessage Function(JimEventProjection event) raw;
  final JimConnectionState disconnected, connecting, connected, failed;
  const JimAdapterCodec({
    required this.event,
    required this.raw,
    required this.disconnected,
    required this.connecting,
    required this.connected,
    required this.failed,
  });
}
