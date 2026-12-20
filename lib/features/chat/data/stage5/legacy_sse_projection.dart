import 'jim_event_projection.dart';
import 'olm_bridge.dart';
import 'olm_envelope_validation.dart';
export 'olm_envelope_validation.dart' show isLegacyOlmEnvelope;

enum ConversationPrivacy { private, nonPrivate, unknown }

String? _id(Object? value) {
  if (value is String && value.isNotEmpty) return value;
  if (value is int) return '$value';
  return null;
}

/// These event names and nested payload keys were observed in 2.1.7
/// src/21_juggleim.js and src/22_chat.js. The ServerEvent accessor is not guessed.
JimEventProjection? projectLegacySse(
  String event,
  JsonMap data,
  ConversationPrivacy Function(String conversationId) classify,
) {
  if (event != 'conversation.message' && event != 'conversation.recall') {
    return null;
  }
  final raw = data['message'];
  if (raw is! Map) return null;
  final m = asMap(raw);
  final cid = _id(data['conversationId']) ?? _id(m['conversationId']);
  if (cid == null) return null;
  final id = _id(m['id']),
      jim = _id(m['jimMsgId']),
      client = _id(m['clientId']);
  if (id == null && jim == null && client == null) return null;
  if (event == 'conversation.recall') {
    return JimEventProjection(
      kind: JimEventKind.recall,
      conversationId: cid,
      messageId: id,
      jimMsgId: jim,
      clientId: client,
    );
  }
  final a = m['author'] is Map ? asMap(m['author']) : <String, Object?>{};
  final privacy = classify(cid);
  Object? content;
  if (m['encrypted'] == true && m['ciphertext'] is String) {
    final c = m['ciphertext'] as String;
    if (!isLegacyOlmEnvelope(c)) return null;
    content = c; // byte-for-byte original string
  } else {
    if (privacy != ConversationPrivacy.nonPrivate) return null;
    // Public/group content remains existing semantics; never do this for DM.
    content = m['text'];
  }
  return JimEventProjection(
    kind: JimEventKind.message,
    conversationId: cid,
    messageId: id,
    jimMsgId: jim,
    clientId: client,
    senderId: _id(a['id']),
    senderName: a['displayName'] is String ? a['displayName'] as String : '',
    content: content,
    sentTime: m['createdAt'],
  );
}
