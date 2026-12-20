import 'dart:convert';
import 'package:juggle_im/model/conversation.dart';
import 'package:juggle_im/model/message.dart';
import 'package:juggle_im/model/message/text_message.dart';
import 'jim_event_projection.dart';
import 'legacy_sse_projection.dart';

/// SDK jg:text was checked in the pinned archive. Only legacy Olm envelope is
/// accepted here; non-encrypted private SDK messages never reach app controllers.
/// Unsupported content types are blocked pending vendor samples.
JimEventProjection? projectVerifiedMobileMessage(
  Message m,
  bool recall, {
  required String? Function(String peerUserId) directConversationId,
}) {
  final type = m.conversation.conversationType;
  final rawId = m.conversation.conversationId;
  final cid = type == ConversationType.private
      ? directConversationId(rawId)
      : type == ConversationType.group
      ? rawId
      : null;
  if (cid == null || cid.isEmpty || m.messageId.isEmpty) return null;
  if (recall) {
    return JimEventProjection(
      kind: JimEventKind.recall,
      conversationId: cid,
      messageId: 'jim:${m.messageId}',
      jimMsgId: m.messageId,
      canonical: false,
    );
  }
  final content = m.content;
  if (content is! TextMessage || !isLegacyOlmEnvelope(content.content)) {
    return null;
  }
  String? clientId;
  try {
    final extra = jsonDecode(content.extra);
    if (extra is Map && extra['clientId'] is String) {
      clientId = extra['clientId'] as String;
    }
  } catch (_) {}
  return JimEventProjection(
    kind: JimEventKind.message,
    conversationId: cid,
    messageId: 'jim:${m.messageId}',
    jimMsgId: m.messageId,
    clientId: clientId,
    senderId: m.senderUserId,
    senderName: m.senderDisplayName,
    content: content.content,
    sentTime: m.timestamp,
    canonical: false,
  );
}
