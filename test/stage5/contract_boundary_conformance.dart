// Test-only ports. Call these with actual DTO instances/codecs from merged app.
import 'dart:async';
import 'dart:convert';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/data/events_client.dart';
import 'package:client/features/chat/data/stage5/olm_bridge.dart';
import 'package:client/features/chat/data/stage5/ciphertext_transport.dart';
import 'package:client/features/chat/data/stage5/ciphertext_outbox.dart';
import 'package:client/features/chat/data/stage5/private_wire.dart';
import 'package:client/features/chat/data/stage5/private_ciphertext_client.dart';
import 'package:client/features/chat/data/stage5/jim_adapter_codec.dart';
import 'package:client/features/chat/data/stage5/sse_http_juggle_im_adapter.dart';

void _check(bool b) {
  if (!b) throw StateError('CONTRACT_BOUNDARY_TEST_FAILED');
}

final class TestRecordingTransport implements CiphertextTransport {
  final requests = <String>[];
  bool failFirst = false;
  @override
  Future<JsonMap> post(String path, JsonMap body) async {
    requests.add(jsonEncode([path, body]));
    if (failFirst) {
      failFirst = false;
      throw StateError('synthetic timeout');
    }
    return {
      'request': {
        ...body,
        'id': 'synthetic-request',
        'receiverId': body['userId'],
      },
    };
  }
}

final class TestMemoryOutbox implements CiphertextOutbox {
  final entries = <String, PreparedCiphertextRequest>{};
  @override
  Future<PreparedCiphertextRequest?> find(String id) async => entries[id];
  @override
  Future<PreparedCiphertextRequest> putIfAbsent(
    PreparedCiphertextRequest v,
  ) async => entries.putIfAbsent(v.clientId, () => v);
  @override
  Future<void> markAcknowledged(String id) async {}
}

Future<void> _mustFail(Future<Object?> Function() op) async {
  try {
    await op();
  } catch (_) {
    return;
  }
  throw StateError('EXPECTED_REJECTION');
}

/// Pass the real synthetic E2eeEngine or an explicit test-only fixture engine.
/// No guessing of actual E2eePayload / ClaimedDeviceKey constructors.
Future<void> testPrivateRequestBoundary({
  required E2eeEngine engine,
  required E2eePayload payload,
  required List<ClaimedDeviceKey> keys,
  required String peer,
  required String plaintextCanary,
}) async {
  final transport = TestRecordingTransport(), outbox = TestMemoryOutbox();
  final blocked = PrivateCiphertextClient(engine, transport, outbox: outbox);
  await _mustFail(
    () => blocked.requestMessage(
      userId: peer,
      peerKeys: keys,
      payload: payload,
      clientId: 'test-c',
    ),
  );
  _check(transport.requests.isEmpty && outbox.entries.isEmpty);
  final verified = PrivateCiphertextClient(
    engine,
    transport,
    outbox: outbox,
    flags: const PrivateFeatureFlags(
      messageRequests: true,
      messageRequestContractVerified: true,
    ),
  );
  transport.failFirst = true;
  await _mustFail(
    () => verified.requestMessage(
      userId: peer,
      peerKeys: keys,
      payload: payload,
      clientId: 'test-c',
    ),
  );
  await verified.requestMessage(
    userId: peer,
    peerKeys: keys,
    payload: payload,
    clientId: 'test-c',
  );
  _check(
    transport.requests.length == 2 &&
        transport.requests[0] == transport.requests[1],
  );
  _check(!transport.requests.first.contains(plaintextCanary));
  _check(outbox.entries.length == 1);
}

final class TestEventsClient implements EventsClient {
  final bus = StreamController<ServerEvent>.broadcast();
  int starts = 0, stops = 0;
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
  void resetCursor() {}
  @override
  Duration get rateLimitDelay => Duration.zero;
  @override
  Duration get errorDelay => Duration.zero;
  @override
  Duration get reconnectDelay => Duration.zero;
  @override
  EventsClientState get state => EventsClientState.idle;
  @override
  String? get lastEventId => null;
  @override
  Future<void> dispose() async => bus.close();
}

/// Use actual canonical + recall events/codec from merged application fixtures.
Future<void> testSseReceiverBoundary({
  required JimAdapterCodec codec,
  required ServerEvent message,
  required ServerEvent recall,
}) async {
  final events = TestEventsClient(),
      adapter = SseHttpJuggleImAdapter(
        eventsClient: events,
        codec: codec,
        ownsEventsLifecycle: true,
      );
  int incoming = 0, recalled = 0;
  final s = adapter.incoming.listen((_) => incoming++);
  final r = adapter.recalled.listen((_) => recalled++);
  try {
    await adapter.startSseOnly();
    events.bus.add(message);
    events.bus.add(message);
    events.bus.add(recall);
    events.bus.add(recall);
    await Future<void>.delayed(const Duration(milliseconds: 30));
    _check(
      incoming == 1 &&
          recalled == 1 &&
          events.starts == 1 &&
          adapter.state == codec.connected,
    );
    await adapter.disconnect();
    _check(adapter.state == codec.disconnected);
  } finally {
    await s.cancel();
    await r.cancel();
    await adapter.dispose();
    await events.bus.close();
  }
}
