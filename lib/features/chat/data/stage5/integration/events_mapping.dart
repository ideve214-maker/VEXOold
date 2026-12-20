import 'dart:convert';
import '../../events_client.dart';
import '../../juggleim_adapter.dart';
import '../jim_adapter_codec.dart';
import '../jim_event_projection.dart';
import '../legacy_sse_projection.dart';

JimEventProjection? projectServerEvent(
  ServerEvent event,
  ConversationPrivacy Function(String) classify,
) {
  if (event.event != 'conversation.message' &&
      event.event != 'conversation.recall') {
    return null;
  }
  try {
    final Object? data = event.data;
    final raw = data is String ? jsonDecode(data) : data;
    if (raw is! Map) return null;
    final message = raw['message'];
    if (message is! Map) return null;
    final cid = raw['conversationId'] ?? message['conversationId'];
    if (cid == null || cid.toString().isEmpty) return null;
    if (message['conversationId'] != null &&
        message['conversationId'].toString() != cid.toString()) {
      return null;
    }
    // attachEvents receives the original event. Reject mixed plaintext fields,
    // including in recall events, before handing it to the controller.
    if (classify(cid.toString()) != ConversationPrivacy.nonPrivate ||
        message['encrypted'] == true) {
      for (final part in [raw, message]) {
        for (final key in const [
          'text',
          'body',
          'media',
          'mediaMeta',
          'replyTo',
          'forwardFrom',
          'source',
          'attachment',
          'attachments',
          'sticker',
          'preview',
          'content',
          'replyText',
          'fileName',
          'thumbnail',
        ]) {
          final value = part[key];
          if (value != null &&
              value != '' &&
              !(value is List && value.isEmpty)) {
            return null;
          }
        }
      }
    }
    return projectLegacySse(
      event.event,
      Map<String, Object?>.from(raw),
      classify,
    );
  } catch (_) {
    return null;
  }
}

JimAdapterCodec eventCodec({
  required ConversationPrivacy Function(String) classify,
  required JimConnectionState disconnected,
  required JimConnectionState connecting,
  required JimConnectionState connected,
  required JimConnectionState failed,
  required JimRawMessage Function(JimEventProjection) raw,
}) => JimAdapterCodec(
  disconnected: disconnected,
  connecting: connecting,
  connected: connected,
  failed: failed,
  event: (e) => projectServerEvent(e, classify),
  raw: raw,
);
Stream<ServerEvent> canonicalChatEvents(
  EventsClient source,
  JimAdapterCodec codec,
  bool Function() active,
) {
  final seen = JimDedup();
  return source.events.where((e) {
    if (!active()) return false;
    // Keep the host's non-message reducers. Private draft handling stays in
    // ChatController, which ignores the draft body for all non-group chats.
    if (const {
          'conversation.typing',
          'conversation.reaction',
          'conversation.updated',
          'conversation.dissolved',
          'draft.sync',
        }.contains(e.event) ||
        e.event.startsWith('friend.')) {
      return e.data is Map<String, dynamic>;
    }
    final value = codec.event(e);
    return value != null && value.canonical && seen.accept(value);
  });
}
