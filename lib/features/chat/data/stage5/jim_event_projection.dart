import 'dart:convert';

/// Normalized local projection, not a server wire schema.
enum JimEventKind { message, recall, connected, disconnected }

final class JimEventProjection {
  final JimEventKind kind;
  final String? messageId, jimMsgId, clientId, conversationId, senderId;
  final String senderName;
  final Object? content, sentTime;
  final bool canonical;
  const JimEventProjection({
    required this.kind,
    this.messageId,
    this.jimMsgId,
    this.clientId,
    this.conversationId,
    this.senderId,
    this.senderName = '',
    this.content,
    this.sentTime,
    this.canonical = true,
  });
}

/// Deduplicates by aliases. A canonical message must still be emitted once after
/// a temporary JIM delivery; the caller's existing reducer merges the two.
final class JimDedup {
  final int limit;
  int _generation = 0;
  final Map<String, ({int group, bool canonical})> _seen = {};
  JimDedup({this.limit = 4096}) {
    if (limit < 8) throw ArgumentError('limit');
  }
  bool accept(JimEventProjection e) {
    final scope = e.conversationId ?? '';
    final prefix = e.kind == JimEventKind.recall ? 'r' : 'm';
    final keys = [
      if (e.messageId != null && e.messageId!.isNotEmpty)
        jsonEncode([prefix, scope, 'id', e.messageId]),
      if (e.jimMsgId != null && e.jimMsgId!.isNotEmpty)
        jsonEncode([prefix, scope, 'jim', e.jimMsgId]),
      if (e.clientId != null && e.clientId!.isNotEmpty)
        jsonEncode([prefix, scope, 'client', e.clientId]),
    ];
    if (keys.isEmpty) return false;
    final previous = keys
        .map((k) => _seen[k])
        .whereType<({int group, bool canonical})>()
        .toList();
    final wasCanonical = previous.any((x) => x.canonical);
    final accept = previous.isEmpty || (!wasCanonical && e.canonical);
    final group = previous.isEmpty ? ++_generation : previous.first.group;
    final merged = previous.map((p) => p.group).toSet();
    final update = (group: group, canonical: wasCanonical || e.canonical);
    for (final k in _seen.keys.toList()) {
      if (merged.contains(_seen[k]!.group)) _seen[k] = update;
    }
    for (final k in keys) {
      _seen.remove(k);
      _seen[k] = update;
    }
    while (_seen.length > limit) {
      _seen.remove(_seen.keys.first);
    }
    return accept;
  }

  void clear() => _seen.clear();
}
