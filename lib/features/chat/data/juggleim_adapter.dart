import 'dart:async';
import 'dart:convert';

import 'chat_dto.dart';

/// JuggleIM 适配接口抽象（阶段5）。不接真实 SDK。
///
/// 旧版语义（21_juggleim.js 实读）：
/// - SDK 只负责收，发送仍走 HTTP POST /api/conversations/:cid/messages；
/// - GET /api/im/token 未配置回 503 → 不启动，走 SSE 老路；
/// - 群聊 conversationId = 本站会话 id；单聊 = 对方用户 id；
/// - E2EE 密文原串透传，不解析不改写；
/// - 临时条目 id=jim:加jimMsgId，靠 jimMsgId/clientId 与 SSE 规范消息合并；
/// - 撤回按 jimMsgId 匹配。
///
/// TODO 阻断项：公开 Flutter 插件主要面向 Android/iOS，
/// Windows 原生接入（厂商 SDK/FFI/许可）未验证（规格 6.1）；
/// 不得以 SSE-only 冒充 Windows 原生接入完成。

enum JimConnectionState { disconnected, connecting, connected, failed }

/// SDK 原始消息的最小形态（jimToPubMsg 读取的字段）。
class JimRawMessage {
  const JimRawMessage({
    required this.messageId,
    this.conversationId,
    this.senderId,
    this.senderName = '',
    this.content,
    this.sentTime,
  });

  final String messageId;
  final String? conversationId;
  final String? senderId;
  final String senderName;

  /// String 或 {content,extra} Map（jimToPubMsg 两种形态都读）。
  final Object? content;
  final int? sentTime;
}

abstract interface class JuggleImAdapter {
  JimConnectionState get state;

  /// 用 /api/im/token 凭据连接；失败抛错由上层回退 SSE。
  Future<void> connect(ImCredentials credentials);
  Future<void> disconnect();

  Stream<JimRawMessage> get incoming;
  Stream<JimRawMessage> get recalled;
  Stream<JimConnectionState> get stateChanges;
}

/// 测试 fake：手动注入收件/撤回，不连任何服务器。
class FakeJuggleImAdapter implements JuggleImAdapter {
  JimConnectionState _state = JimConnectionState.disconnected;
  final _incoming = StreamController<JimRawMessage>.broadcast();
  final _recalled = StreamController<JimRawMessage>.broadcast();
  final _states = StreamController<JimConnectionState>.broadcast();
  ImCredentials? connectedWith;

  @override
  JimConnectionState get state => _state;

  void _setState(JimConnectionState s) {
    _state = s;
    _states.add(s);
  }

  @override
  Future<void> connect(ImCredentials credentials) async {
    _setState(JimConnectionState.connecting);
    connectedWith = credentials;
    _setState(JimConnectionState.connected);
  }

  @override
  Future<void> disconnect() async {
    connectedWith = null;
    _setState(JimConnectionState.disconnected);
  }

  @override
  Stream<JimRawMessage> get incoming => _incoming.stream;
  @override
  Stream<JimRawMessage> get recalled => _recalled.stream;
  @override
  Stream<JimConnectionState> get stateChanges => _states.stream;

  void emitIncoming(JimRawMessage msg) => _incoming.add(msg);
  void emitRecalled(JimRawMessage msg) => _recalled.add(msg);
}

/// 密文形态判定（jimIsCiphertext 实读：{v:1,envelopes:[非空]}）。
bool isCiphertextEnvelope(String? s) {
  if (s == null || s.isEmpty) return false;
  try {
    final o = jsonDecode(s);
    return o is Map &&
        o['v'] == 1 &&
        o['envelopes'] is List &&
        (o['envelopes'] as List).isNotEmpty;
  } on FormatException {
    return false;
  }
}

/// SDK 消息 → 本站会话匹配（jimConvOf 实读）：
/// 先按会话 id，再按单聊 peerId（conversationId 或 senderId）。
Conversation? jimConversationOf(
  JimRawMessage msg,
  List<Conversation> conversations,
) {
  final cid = msg.conversationId;
  if (cid != null && cid.isNotEmpty) {
    for (final c in conversations) {
      if (c.id == cid) return c;
    }
    for (final c in conversations) {
      if (!c.isGroup && c.peerId == cid) return c;
    }
  }
  final sid = msg.senderId;
  if (sid != null) {
    for (final c in conversations) {
      if (!c.isGroup && c.peerId == sid) return c;
    }
  }
  return null;
}

/// SDK 消息 → ChatMessage 临时条目（jimToPubMsg 实读）。
/// 密文只透传 ciphertext，plainText 恒 null；
/// 媒体先占位 {id,kind:file}，规范消息到达后合并替换。
ChatMessage? jimToChatMessage(
  JimRawMessage msg,
  Conversation conversation, {
  required String myId,
}) {
  if (msg.messageId.isEmpty) return null;
  var content = '';
  Map<String, dynamic>? extra;
  final raw = msg.content;
  Map<String, dynamic>? parseExtra(Object? v) {
    if (v is String && v.isNotEmpty) {
      try {
        final o = jsonDecode(v);
        return o is Map ? Map<String, dynamic>.from(o) : null;
      } on FormatException {
        return null;
      }
    }
    return v is Map ? Map<String, dynamic>.from(v) : null;
  }

  if (raw is Map) {
    content = raw['content']?.toString() ?? '';
    extra = parseExtra(raw['extra']);
  } else if (raw is String) {
    try {
      final o = jsonDecode(raw);
      if (o is Map && o['content'] is String) {
        content = o['content'] as String;
        extra = parseExtra(o['extra']);
      } else {
        content = raw;
      }
    } on FormatException {
      content = raw;
    }
  }
  final encrypted = isCiphertextEnvelope(content);
  final mediaId = extra?['mediaId']?.toString();
  final stickerRaw = extra?['sticker'];
  final replyToId = extra?['replyToId']?.toString();
  return ChatMessage(
    id: 'jim:${msg.messageId}',
    conversationId: conversation.id,
    authorId: msg.senderId ?? '',
    authorName: msg.senderName,
    mine: msg.senderId != null && msg.senderId == myId,
    kind: stickerRaw is Map
        ? MessageKind.sticker
        : (mediaId != null ? MessageKind.file : MessageKind.text),
    plainText: encrypted ? null : content,
    encrypted: encrypted,
    ciphertext: encrypted ? content : null,
    sticker: stickerRaw is Map
        ? StickerRef.fromJson(Map<String, dynamic>.from(stickerRaw))
        : null,
    media: mediaId == null
        ? null
        : MessageMedia(id: mediaId, kind: MessageKind.file),
    replyTo: replyToId == null ? null : ReplyRef(id: replyToId, state: 'ok'),
    jimMsgId: msg.messageId,
    clientId: extra?['clientId']?.toString(),
    createdAt: msg.sentTime,
    status: '已发送',
  );
}
