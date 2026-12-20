import '../chat_dto.dart';
import 'dart:async';
import '../juggleim_adapter.dart';
import '../events_client.dart';
import 'jim_event_projection.dart';
import 'jim_adapter_codec.dart';

/// Windows transitional receive-only implementation. This is not native JuggleIM.
/// HTTP send remains in the existing conversation repository; this adapter never sends.
final class SseHttpJuggleImAdapter implements JuggleImAdapter {
  final EventsClient eventsClient;
  final JimAdapterCodec codec;
  final bool ownsEventsLifecycle;
  final _messages = StreamController<JimRawMessage>.broadcast();
  final _recalls = StreamController<JimRawMessage>.broadcast();
  final _states = StreamController<JimConnectionState>.broadcast();
  final _dedup = JimDedup();
  StreamSubscription<ServerEvent>? _subscription;
  late JimConnectionState _state = codec.disconnected;
  int _epoch = 0;
  bool _closed = false;
  SseHttpJuggleImAdapter({
    required this.eventsClient,
    required this.codec,
    this.ownsEventsLifecycle = false,
  });
  @override
  JimConnectionState get state => _state;
  @override
  Stream<JimRawMessage> get incoming => _messages.stream;
  @override
  Stream<JimRawMessage> get recalled => _recalls.stream;
  @override
  Stream<JimConnectionState> get stateChanges => _states.stream;
  void _set(JimConnectionState next) {
    if (_state == next) return;
    _state = next;
    _states.add(next);
  }

  @override
  Future<void> connect(ImCredentials credentials) => startSseOnly();

  /// 503: existing SSE client can be used without ever fabricating IM credentials.
  Future<void> startSseOnly() async {
    // SSE authentication is owned by EventsClient. Never copy IM tokens to a URL.
    if (_closed) throw StateError('ADAPTER_CLOSED');
    await disconnect();
    final epoch = ++_epoch;
    _set(codec.connecting);
    _subscription = eventsClient.events.listen(
      (event) {
        if (epoch != _epoch) return;
        try {
          final e = codec.event(event);
          if (e == null) return;
          if (e.kind == JimEventKind.disconnected) {
            _set(codec.disconnected);
            return;
          }
          _set(codec.connected);
          if (e.kind == JimEventKind.connected) return;
          // SSE must carry canonical events, never make a speculative SDK item.
          if (!e.canonical || !_dedup.accept(e)) return;
          final raw = codec.raw(e);
          if (e.kind == JimEventKind.recall) {
            _recalls.add(raw);
          } else {
            _messages.add(raw);
          }
        } catch (_) {
          _set(codec.failed);
        }
      },
      onError: (Object _, StackTrace __) {
        if (epoch == _epoch) _set(codec.failed);
      },
      onDone: () {
        if (epoch == _epoch) _set(codec.disconnected);
      },
    );
    if (ownsEventsLifecycle) {
      try {
        await eventsClient.start();
      } catch (_) {
        if (epoch == _epoch) {
          await disconnect();
          _set(codec.failed);
        }
        rethrow;
      }
    }
    // Remain connecting until server traffic/connected projection proves liveness.
  }

  @override
  Future<void> disconnect() async {
    ++_epoch;
    await _subscription?.cancel();
    _subscription = null;
    if (ownsEventsLifecycle) eventsClient.stop();
    _dedup.clear();
    _set(codec.disconnected);
  }

  Future<void> dispose() async {
    if (_closed) return;
    await disconnect();
    _closed = true;
    await _messages.close();
    await _recalls.close();
    await _states.close();
  }
}
