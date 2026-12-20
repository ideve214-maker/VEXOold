import 'dart:convert';

import '../../events_client.dart';
import '../../juggleim_adapter.dart';
import 'events_mapping.dart';
import 'providers.dart';

int? _millis(Object? value) => switch (value) {
  int n => n,
  DateTime d => d.millisecondsSinceEpoch,
  String s => int.tryParse(s) ?? DateTime.tryParse(s)?.millisecondsSinceEpoch,
  _ => null,
};

final hostEvents = EventFactories(
  (status, bytes, close, headers) =>
      SseConnection(status, status == 200 ? utf8.decoder.bind(bytes) : null),
  (transport, account) =>
      EventsClient(transport: transport, bearerOf: account.syncBearer),
  (classify) => eventCodec(
    classify: classify,
    disconnected: JimConnectionState.disconnected,
    connecting: JimConnectionState.connecting,
    connected: JimConnectionState.connected,
    failed: JimConnectionState.failed,
    raw: (e) => JimRawMessage(
      // jimToChatMessage adds the temporary "jim:" prefix itself.
      messageId:
          e.jimMsgId ??
          e.messageId ??
          (throw StateError('MESSAGE_ID_REQUIRED')),
      conversationId: e.conversationId,
      senderId: e.senderId,
      senderName: e.senderName,
      content: e.content,
      sentTime: _millis(e.sentTime),
    ),
  ),
);
