import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:juggle_im/juggle_im.dart';
import 'package:juggle_im/juggle_const.dart';
import 'package:juggle_im/model/connection_listener.dart';
import 'package:juggle_im/model/init_config.dart';
import 'package:juggle_im/model/message.dart';
import '../chat_dto.dart';
import 'ciphertext_transport.dart';
import 'jim_event_projection.dart';
import 'juggle_native_port.dart';
import 'olm_state_store.dart';

final class MobileJimCredentials {
  final String appKey, token;
  final List<String> servers;
  const MobileJimCredentials(this.appKey, this.token, this.servers);
  factory MobileJimCredentials.fromHost(ImCredentials credentials) =>
      MobileJimCredentials(credentials.appKey, credentials.token, [
        credentials.wsUrl,
      ]);

  void validate() {
    if (appKey.trim().isEmpty ||
        token.isEmpty ||
        token.contains(RegExp(r'\s')) ||
        servers.isEmpty) {
      throw StateError('IM_CREDENTIALS_INVALID');
    }
    for (final server in servers) {
      // No path/query credentials. Do not translate a vendor wss URL to HTTPS.
      if ((server != VexoCiphertextTransport.origin &&
              server != '${VexoCiphertextTransport.origin}/') ||
          server.contains(token)) {
        throw StateError('IM_SERVER_NOT_HTTPS');
      }
    }
  }
}

/// juggle_im 0.10.72 has a process-wide singleton and global message callbacks.
/// TODO iOS JuggleIMFlutterWrapper.m disconnect omits result(nil). Keep closed
/// until the plugin acknowledges disconnect and the native contract is verified.
final class MobileJuggleSdkPort
    implements JuggleNativePort, ConnectionListener {
  final MobileJimCredentials Function(ImCredentials) mapCredentials;
  final JimEventProjection? Function(Message, bool isRecall) projectEncrypted;
  final bool verified;
  static MobileJuggleSdkPort? _owner;
  final _sdk = JuggleIm.instance;
  final _events = StreamController<JimEventProjection>.broadcast();
  final _queue = SerialQueue();
  bool _active = false, _disposed = false;
  int _epoch = 0;
  MobileJuggleSdkPort({
    required this.mapCredentials,
    required this.projectEncrypted,
    this.verified = false,
  });
  @override
  Stream<JimEventProjection> get events => _events.stream;
  void _receive(Message message) => _project(message, false);
  void _recall(Message message) => _project(message, true);

  @override
  Future<void> connect(ImCredentials credentials) {
    final epoch = _epoch;
    return _queue.run(() async {
      void check() {
        if (!verified ||
            _disposed ||
            epoch != _epoch ||
            kIsWeb ||
            defaultTargetPlatform != TargetPlatform.android) {
          throw StateError('JUGGLE_MOBILE_SDK_NOT_VERIFIED');
        }
      }

      check();
      if (_owner != null ||
          _sdk.onMessageReceive != null ||
          _sdk.onMessageRecall != null) {
        throw StateError('JUGGLE_SDK_ALREADY_OWNED');
      }
      final c = mapCredentials(credentials)..validate();
      _owner = this;
      try {
        await _sdk.setServers(c.servers).timeout(const Duration(seconds: 10));
        check();
        final config = InitConfig()
          ..logConfig = (LogConfig()
            ..consoleLevel = LogLevel.none
            ..writeLevel = LogLevel.none);
        await _sdk.init(c.appKey, config).timeout(const Duration(seconds: 10));
        check();
        if (_sdk.onMessageReceive != null || _sdk.onMessageRecall != null) {
          throw StateError('JUGGLE_CALLBACK_BUSY');
        }
        _sdk.addConnectionListener('vexo-stage5', this);
        _sdk.onMessageReceive = _receive;
        _sdk.onMessageRecall = _recall;
        _active = true;
        await _sdk.connect(c.token).timeout(const Duration(seconds: 10));
        check();
      } catch (_) {
        await _disconnect();
        throw StateError('JUGGLE_CONNECT_FAILED');
      }
    });
  }

  void _project(Message message, bool recall) {
    if (!_active) return;
    try {
      final projected = projectEncrypted(message, recall);
      if (projected != null) _events.add(projected);
    } catch (_) {
      _events.addError(StateError('JUGGLE_MESSAGE_REJECTED'));
    }
  }

  @override
  void onConnectionStatusChange(int status, int code, String extra) {
    if (!_active) return;
    if (status == ConnectionStatus.connected) {
      _events.add(const JimEventProjection(kind: JimEventKind.connected));
    } else if (status == ConnectionStatus.disconnected ||
        status == ConnectionStatus.failure) {
      _events.add(const JimEventProjection(kind: JimEventKind.disconnected));
    }
  }

  @override
  void onDbOpen() {}
  @override
  void onDbClose() {}
  @override
  Future<void> disconnect() {
    ++_epoch;
    _active = false;
    return _queue.run(_disconnect);
  }

  Future<void> _disconnect() async {
    if (_owner != this) return;
    _active = false;
    _sdk.removeConnectionListener('vexo-stage5');
    if (_sdk.onMessageReceive == _receive) _sdk.onMessageReceive = null;
    if (_sdk.onMessageRecall == _recall) _sdk.onMessageRecall = null;
    try {
      await _sdk.disconnect(false).timeout(const Duration(seconds: 10));
      _owner = null;
    } catch (_) {
      // An unconfirmed disconnect cannot transfer SDK ownership to another login.
      throw StateError('JUGGLE_DISCONNECT_FAILED');
    }
  }

  Future<void> dispose() async {
    _disposed = true;
    try {
      await disconnect();
    } finally {
      await _events.close();
    }
  }
}
