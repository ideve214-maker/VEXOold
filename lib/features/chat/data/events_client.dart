import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

/// SSE 事件客户端抽象（阶段5，GET /api/events）。
///
/// 旧版语义（22_chat.js startEvents/applyEvent 实读）：
/// - Authorization: Bearer 头 + Accept: text/event-stream，
///   token 永不进 URL；重连带 Last-Event-ID 补拉；
/// - 401/403 停连（登录态失效）；429 拉长重试（8s）；其他非 200 等 3s；
///   流断开后 2s 重连；心跳为服务端 `: ping` 注释行；
/// - 事件名：conversation.message / conversation.recall /
///   conversation.reaction / conversation.typing /
///   conversation.updated / conversation.dissolved / draft.sync /
///   friend.*（其余事件 TODO 待样本，透传不丢弃）。
///
/// 生产 transport 由 stage5/integration/host_events.dart 绑定。

@immutable
class ServerEvent {
  const ServerEvent({this.id, required this.event, required this.data});

  final String? id;
  final String event;

  /// JSON 解码后的 data；非 JSON 时为原始字符串。
  final Object? data;

  Map<String, dynamic>? get dataMap =>
      data is Map ? Map<String, dynamic>.from(data as Map) : null;

  @override
  bool operator ==(Object other) =>
      other is ServerEvent && other.id == id && other.event == event;

  @override
  int get hashCode => Object.hash(id, event);
}

/// SSE 文本解析器：按空行分帧，id:/event:/data: 行，
/// 注释行（: ping 心跳）忽略。多行 data 按旧版语义直接拼接
/// （旧版 data+=slice 不加换行，照此兼容）。
class SseParser {
  String _buffer = '';

  List<ServerEvent> addChunk(String chunk) {
    _buffer = (_buffer + chunk).replaceAll('\r\n', '\n');
    final events = <ServerEvent>[];
    while (true) {
      final sep = _buffer.indexOf('\n\n');
      if (sep < 0) break;
      final frame = _buffer.substring(0, sep);
      _buffer = _buffer.substring(sep + 2);
      final ev = _parseFrame(frame);
      if (ev != null) events.add(ev);
    }
    return events;
  }

  ServerEvent? _parseFrame(String frame) {
    String? id;
    String? event;
    var data = '';
    var hasData = false;
    for (final line in frame.split('\n')) {
      final l = line.endsWith('\r') ? line.substring(0, line.length - 1) : line;
      if (l.startsWith(':')) continue; // 心跳注释
      if (l.startsWith('id:')) {
        id = l.substring(3).trim();
      } else if (l.startsWith('event:')) {
        event = l.substring(6).trim();
      } else if (l.startsWith('data:')) {
        data += l.substring(5).trim();
        hasData = true;
      }
    }
    if (event == null || !hasData) return null;
    Object? decoded;
    try {
      decoded = jsonDecode(data);
    } on FormatException {
      decoded = data;
    }
    return ServerEvent(id: id, event: event, data: decoded);
  }
}

/// 一次 SSE 连接的结果：状态码 + 文本流（200 时）。
class SseConnection {
  const SseConnection(this.status, [this.body]);

  final int status;
  final Stream<String>? body;
}

/// 传输签名：headers 由客户端组装（Authorization/Accept/Last-Event-ID），
/// 实现只负责发请求。测试可注入 fake。
typedef SseTransport =
    Future<SseConnection> Function(String path, Map<String, String> headers);

enum EventsClientState { idle, connecting, connected, stopped, authFailed }

/// 带重连退避的 SSE 客户端。
///
/// 退避照旧版：429 → 8s，非 200 → 3s，流结束/异常 → 2s；
/// 401/403 → 停连并置 authFailed（等重新登录后由上层再 start）。
class EventsClient {
  EventsClient({
    required SseTransport transport,
    required String? Function() bearerOf,
    Future<void> Function(Duration)? sleeper,
    this.rateLimitDelay = const Duration(seconds: 8),
    this.errorDelay = const Duration(seconds: 3),
    this.reconnectDelay = const Duration(seconds: 2),
  }) : _transport = transport,
       _bearerOf = bearerOf,
       _sleep = sleeper ?? Future.delayed;

  final SseTransport _transport;
  final String? Function() _bearerOf;
  final Future<void> Function(Duration) _sleep;
  final Duration rateLimitDelay;
  final Duration errorDelay;
  final Duration reconnectDelay;

  final _events = StreamController<ServerEvent>.broadcast();
  EventsClientState _state = EventsClientState.idle;
  String? _lastEventId;
  bool _running = false;
  int _generation = 0;

  Stream<ServerEvent> get events => _events.stream;
  EventsClientState get state => _state;
  String? get lastEventId => _lastEventId;

  /// 账号切换时清游标，避免跨账号补拉（账号隔离）。
  void resetCursor() => _lastEventId = null;

  Future<void> start() async {
    if (_running) return;
    _running = true;
    final gen = ++_generation;
    while (_running && gen == _generation) {
      final token = _bearerOf();
      if (token == null || token.isEmpty) {
        _state = EventsClientState.authFailed;
        _running = false;
        return;
      }
      _state = EventsClientState.connecting;
      try {
        final conn = await _transport('/api/events', {
          'Authorization': 'Bearer $token',
          'Accept': 'text/event-stream',
          if (_lastEventId != null) 'Last-Event-ID': _lastEventId!,
        });
        if (!_running || gen != _generation) return;
        if (conn.status == 401 || conn.status == 403) {
          _state = EventsClientState.authFailed;
          _running = false;
          return;
        }
        if (conn.status == 429) {
          await _sleep(rateLimitDelay);
          continue;
        }
        if (conn.status != 200 || conn.body == null) {
          await _sleep(errorDelay);
          continue;
        }
        _state = EventsClientState.connected;
        final parser = SseParser();
        await for (final chunk in conn.body!) {
          if (!_running || gen != _generation) return;
          for (final ev in parser.addChunk(chunk)) {
            if (ev.id != null) _lastEventId = ev.id;
            _events.add(ev);
          }
        }
      } catch (_) {
        // 网络异常走重连退避；不记录异常内容（可能含请求头）。
        if (!_running || gen != _generation) return;
      }
      if (_running && gen == _generation) {
        _state = EventsClientState.connecting;
        await _sleep(reconnectDelay);
      }
    }
  }

  void stop() {
    _running = false;
    _generation++;
    if (_state != EventsClientState.authFailed) {
      _state = EventsClientState.stopped;
    }
  }

  Future<void> dispose() async {
    stop();
    await _events.close();
  }
}
