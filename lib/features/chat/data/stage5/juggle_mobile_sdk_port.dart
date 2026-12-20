import '../chat_dto.dart';
import 'dart:async';
import 'dart:io';
import 'package:juggle_im/juggle_im.dart';
import 'package:juggle_im/juggle_const.dart';
import 'package:juggle_im/model/connection_listener.dart';
import 'package:juggle_im/model/message.dart';
import 'jim_event_projection.dart';
import 'juggle_native_port.dart';

final class MobileJimCredentials {
  final String appKey, token;
  final List<String> servers;
  const MobileJimCredentials(this.appKey, this.token, this.servers);
}

/// SDK calls checked against juggle_im 0.10.72 archive. Exact VEXO content
/// registration and SDK persistence/log behavior still require device validation.
final class MobileJuggleSdkPort
    implements JuggleNativePort, ConnectionListener {
  final MobileJimCredentials Function(ImCredentials) mapCredentials;
  final JimEventProjection? Function(Message, bool isRecall) projectEncrypted;
  final bool verified;
  static MobileJuggleSdkPort? _owner;
  final _sdk = JuggleIm.instance;
  final _events = StreamController<JimEventProjection>.broadcast();
  bool _active = false;
  MobileJuggleSdkPort({
    required this.mapCredentials,
    required this.projectEncrypted,
    this.verified = false,
  });
  @override
  Stream<JimEventProjection> get events => _events.stream;
  @override
  Future<void> connect(ImCredentials credentials) async {
    if (!verified || (!Platform.isAndroid && !Platform.isIOS)) {
      throw StateError('JUGGLE_MOBILE_SDK_NOT_VERIFIED');
    }
    if (_owner != null && _owner != this) {
      throw StateError('JUGGLE_SDK_ALREADY_OWNED');
    }
    final c = mapCredentials(credentials);
    if (c.appKey.isEmpty || c.token.isEmpty || c.servers.isEmpty) {
      throw StateError('IM_CREDENTIALS_INVALID');
    }
    for (final server in c.servers) {
      final uri = Uri.tryParse(server);
      // Only TLS. Vendor may require server host instead of URL; confirm before enabling.
      if (uri == null ||
          (uri.scheme != 'https' && uri.scheme != 'wss') ||
          uri.host.isEmpty ||
          uri.userInfo.isNotEmpty ||
          uri.hasQuery ||
          uri.hasFragment) {
        throw StateError('IM_SERVER_NOT_TLS');
      }
    }
    _owner = this;
    _active = true;
    try {
      await _sdk.setServers(c.servers);
      await _sdk.init(c.appKey);
      _sdk.addConnectionListener('vexo-stage5', this);
      _sdk.onMessageReceive = (message) => _project(message, false);
      _sdk.onMessageRecall = (message) => _project(message, true);
      await _sdk.connect(c.token);
    } catch (_) {
      try {
        await disconnect();
      } catch (_) {}
      throw StateError('JUGGLE_CONNECT_FAILED');
    }
  }

  void _project(Message message, bool recall) {
    if (!_active) return;
    try {
      // TODO exact custom content code/encoding from production synthetic sample.
      // Return null for any unverified/plain private content. Never log message.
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
  Future<void> disconnect() async {
    if (_owner != this) return;
    _active = false;
    _sdk.removeConnectionListener('vexo-stage5');
    _sdk.onMessageReceive = null;
    _sdk.onMessageRecall = null;
    try {
      await _sdk.disconnect(false);
    } catch (_) {
      throw StateError('JUGGLE_DISCONNECT_FAILED');
    } finally {
      _owner = null;
    }
  }

  Future<void> dispose() async {
    await disconnect();
    await _events.close();
  }
}
