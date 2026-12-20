import '../chat_dto.dart';
import 'dart:async';
import '../juggleim_adapter.dart';
import 'jim_adapter_codec.dart';
import 'jim_event_projection.dart';
import 'juggle_native_port.dart';

/// Receive-only shim around a real injected platform port. Unavailable by default.
final class NativeJuggleImAdapter implements JuggleImAdapter {
  final JuggleNativePort port;
  final JimAdapterCodec codec;
  final _incoming = StreamController<JimRawMessage>.broadcast();
  final _recalled = StreamController<JimRawMessage>.broadcast();
  final _states = StreamController<JimConnectionState>.broadcast();
  final _dedup = JimDedup();
  StreamSubscription<JimEventProjection>? _sub;
  late JimConnectionState _state = codec.disconnected;
  int _epoch = 0;
  bool _closed = false;
  NativeJuggleImAdapter(this.port, this.codec);
  @override
  JimConnectionState get state => _state;
  @override
  Stream<JimRawMessage> get incoming => _incoming.stream;
  @override
  Stream<JimRawMessage> get recalled => _recalled.stream;
  @override
  Stream<JimConnectionState> get stateChanges => _states.stream;
  void _set(JimConnectionState next) {
    if (next != _state) {
      _state = next;
      _states.add(next);
    }
  }

  @override
  Future<void> connect(ImCredentials credentials) async {
    if (_closed) throw StateError('ADAPTER_CLOSED');
    await disconnect();
    final epoch = ++_epoch;
    _set(codec.connecting);
    _sub = port.events.listen(
      (e) {
        if (epoch != _epoch) return;
        if (e.kind == JimEventKind.connected) {
          _set(codec.connected);
          return;
        }
        if (e.kind == JimEventKind.disconnected) {
          _set(codec.disconnected);
          return;
        }
        if (!_dedup.accept(e)) return;
        try {
          final raw = codec.raw(e);
          if (e.kind == JimEventKind.recall) {
            _recalled.add(raw);
          } else {
            _incoming.add(raw);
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
    try {
      await port.connect(credentials);
    } catch (_) {
      await _sub?.cancel();
      _sub = null;
      _set(codec.failed);
      throw StateError('JUGGLE_CONNECT_FAILED');
    }
  }

  @override
  Future<void> disconnect() async {
    ++_epoch;
    await _sub?.cancel();
    _sub = null;
    try {
      await port.disconnect();
    } finally {
      _dedup.clear();
      _set(codec.disconnected);
    }
  }

  Future<void> dispose() async {
    if (_closed) return;
    await disconnect();
    _closed = true;
    await _incoming.close();
    await _recalled.close();
    await _states.close();
  }
}
