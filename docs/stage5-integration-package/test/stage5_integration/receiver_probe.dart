import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:vexo_native/features/chat/data/events_client.dart';
import 'package:vexo_native/features/chat/data/stage5/integration/providers.dart';
import 'package:vexo_native/features/chat/data/stage5/integration/database.dart';
import 'package:vexo_native/features/chat/data/stage5/integration/runtime.dart';
import 'package:vexo_native/features/chat/data/stage5/integration/host_events.dart';
import 'package:vexo_native/features/chat/data/stage5/legacy_sse_projection.dart';
import 'package:vexo_native/features/chat/data/stage5/sse_http_juggle_im_adapter.dart';

/// Test-only event bus and database tripwire. No application auth/network.
final class ProbeBus implements EventsClient {
  final bus = StreamController<ServerEvent>.broadcast();
  int starts = 0, stops = 0, resets = 0;
  @override
  Stream<ServerEvent> get events => bus.stream;
  @override
  Future<void> start() async {
    starts++;
  }

  @override
  void stop() {
    stops++;
  }

  @override
  void resetCursor() {
    resets++;
  }

  @override
  dynamic noSuchMethod(Invocation call) =>
      throw StateError('UNEXPECTED_EVENTS_OPERATION');
}

final class _NoDb implements Stage5DatabaseOwner {
  @override
  dynamic noSuchMethod(Invocation call) =>
      throw StateError('DATABASE_NOT_ALLOWED');
}

void _verify(bool ok) {
  if (!ok) throw StateError('RECEIVER_ASSERT');
}

Future<void> exerciseReceiver(
  ProviderContainer c,
  ProbeBus bus,
  void Function() attach,
) async {
  final receiver = c.read(stage5ReceiverProvider)!;
  final rows = <Object?>[], recalls = <String>[];
  final a = receiver.adapter.incoming.listen((e) => rows.add(e.content));
  final b = receiver.adapter.recalled.listen((e) => recalls.add(e.messageId));
  try {
    _verify(receiver.adapter is SseHttpJuggleImAdapter);
    attach();
    await Future<void>.delayed(const Duration(milliseconds: 10));
    final vectors = jsonDecode(
      await File(
        'experiments/p0_1/vectors/synthetic_vectors.json',
      ).readAsString(),
    );
    final ct = jsonEncode({
      'v': 1,
      'envelopes': [
        {'deviceId': 'd', ...vectors['vectors'][0]['message'] as Map},
      ],
    });
    final item = {
      'id': 'm',
      'jimMsgId': 'j',
      'clientId': 'c',
      'author': {'id': 'u'},
      'encrypted': true,
      'ciphertext': ct,
    };
    void deliver(String event, Map<String, Object?> message) {
      bus.bus.add(
        ServerEvent(
          id: '1',
          event: event,
          data: {'conversationId': 'conv', 'message': message},
        ),
      );
    }

    deliver('unknown', item);
    deliver('conversation.message', {
      ...item,
      'id': 'mixed',
      'text': 'forbidden',
    });
    deliver('conversation.message', {'id': 'rejected', 'text': 'synthetic'});
    deliver('conversation.message', item);
    deliver('conversation.message', {...item, 'id': 'other'});
    deliver('conversation.recall', {'id': 'm', 'jimMsgId': 'j'});
    deliver('conversation.recall', {'id': 'm', 'jimMsgId': 'j'});
    await Future<void>.delayed(const Duration(milliseconds: 20));
    _verify(
      rows.length == 1 &&
          rows.single == ct &&
          recalls.length == 1 &&
          bus.starts == 1,
    );
    await receiver.close();
    deliver('conversation.recall', {'id': 'different'});
    await Future<void>.delayed(Duration.zero);
    _verify(bus.resets > 0 && bus.stops > 0 && recalls.length == 1);
  } finally {
    await a.cancel();
    await b.cancel();
  }
}

Future<void> runReceiverProbe() async {
  final bus = ProbeBus();
  final c = ProviderContainer(
    overrides: [
      stage5OwnerProvider.overrideWithValue(_NoDb()),
      stage5AccountIdProvider.overrideWithValue('synthetic'),
      stage5ServicesProvider.overrideWithValue(
        Stage5Services(
          flags: const Stage5Flags(sse: true),
          classify: (_) => ConversationPrivacy.private,
        ),
      ),
      stage5EventFactoriesProvider.overrideWithValue(hostEvents),
      stage5EventsClientProvider.overrideWithValue(bus),
    ],
  );
  int calls = 0, rows = 0, starts = 0;
  StreamSubscription<ServerEvent>? sub;
  try {
    await exerciseReceiver(c, bus, () {
      attachReceiver(
        c.read(stage5ReceiverProvider)!,
        (s) {
          calls++;
          sub = s.listen((_) => rows++);
        },
        () async {
          starts++;
        },
      );
    });
    _verify(calls == 1 && rows == 2 && starts == 0);
    print(
      'PASS receiver: single attach, canonical + recall, dedup, plaintext rejection, closed subscription',
    );
  } finally {
    await sub?.cancel();
    c.dispose();
    await bus.bus.close();
  }
}
