import 'dart:convert';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/data/stage5/ciphertext_outbox.dart';
import 'package:client/features/chat/data/stage5/ciphertext_transport.dart';
import 'package:client/features/chat/data/stage5/olm_bridge.dart';
import 'package:client/features/chat/data/stage5/private_ciphertext_client.dart';
import 'package:client/features/chat/data/stage5/private_wire.dart';
import 'package:flutter_test/flutter_test.dart';

class _Box implements CiphertextOutbox {
  PreparedCiphertextRequest? saved;
  int acks = 0;
  @override
  Future<PreparedCiphertextRequest?> find(String id) async => saved;
  @override
  Future<PreparedCiphertextRequest> putIfAbsent(
    PreparedCiphertextRequest v,
  ) async => saved ??= v;
  @override
  Future<void> markAcknowledged(String id) async => acks++;
}

class _Recorder implements CiphertextTransport {
  final posts = <String>[];
  JsonMap Function(JsonMap) respond = (_) => {};
  @override
  Future<JsonMap> post(String path, JsonMap body) async {
    posts.add(jsonEncode([path, body]));
    return respond(body);
  }
}

class _Engine extends FakeE2eeEngine {
  int calls = 0;
  @override
  Future<EncryptedEnvelope> encrypt({
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
  }) async {
    final key = base64Encode(List.filled(32, ++calls));
    return EncryptedEnvelope(
      senderDeviceId: 'sender-1',
      ciphertext: jsonEncode({
        'v': 1,
        'envelopes': [
          {'deviceId': 'receiver-1', 'type': 0, 'body': key, 'sessionId': key},
        ],
      }),
    );
  }
}

void main() {
  const payload = E2eePayload.text('private-canary');
  const keys = [
    ClaimedDeviceKey(
      deviceId: 'receiver-1',
      identityKey: DeviceIdentity(
        deviceId: 'receiver-1',
        curve25519: 'c',
        ed25519: 'e',
      ),
    ),
  ];
  final invalid = throwsA(
    isA<E2eeException>().having(
      (e) => e.code,
      'code',
      'INVALID_ENCRYPTED_RESPONSE',
    ),
  );

  test('未单独核验请求契约时禁止加密、落库与请求', () async {
    final engine = _Engine(), http = _Recorder(), box = _Box();
    final client = PrivateCiphertextClient(
      engine,
      http,
      outbox: box,
      flags: const PrivateFeatureFlags(messageRequests: true),
    );
    await expectLater(
      client.requestMessage(
        userId: '7',
        peerKeys: keys,
        payload: payload,
        clientId: 'r',
      ),
      throwsA(isA<E2eeException>()),
    );
    expect(engine.calls, 0);
    expect(box.saved, isNull);
    expect(http.posts, isEmpty);
  });

  for (final kind in ['request', 'text', 'forward']) {
    test('$kind 拒绝旧明文、空回执、目标错配和改写的密文，原包重试后才确认', () async {
      final engine = _Engine(), http = _Recorder(), box = _Box();
      final client = PrivateCiphertextClient(
        engine,
        http,
        outbox: box,
        textEnabled: true,
        flags: const PrivateFeatureFlags(
          messageRequests: true,
          messageRequestContractVerified: true,
          encryptedForwards: true,
        ),
        isForwardableWithoutAttachments: (_) => true,
      );
      Future<JsonMap> send() => switch (kind) {
        'request' => client.requestMessage(
          userId: '7',
          peerKeys: keys,
          payload: payload,
          clientId: 'r',
        ),
        'text' => client.sendText(
          conversationId: '7',
          peerId: '8',
          clientId: 'r',
          claim: () async => keys,
          payload: payload,
        ),
        _ => client.forwardPrivate(
          originalMessageId: 'old',
          conversationId: '7',
          peerId: '8',
          peerKeys: keys,
          reencryptedPayload: payload,
          clientId: 'r',
        ),
      };
      final field = kind == 'request' ? 'request' : 'message';
      final target = kind == 'request' ? 'receiverId' : 'conversationId';
      JsonMap echo(JsonMap b) => {...b, 'id': 'server-id', target: '7'};
      await expectLater(send(), invalid);
      final saved = box.saved!.encode();
      final ct = box.saved!.body['ciphertext'] as String;
      final parsed = jsonDecode(ct) as Map;
      final reordered = jsonEncode({'envelopes': parsed['envelopes'], 'v': 1});
      expect(reordered, isNot(ct));
      for (final patch in <JsonMap>[
        {'clientId': null},
        {'senderDeviceId': 'someone-else'},
        {target: '8'},
        {'encrypted': false},
        {'text': 'private-canary'},
        {'firstMessage': 'preview'},
        {
          'previews': [
            {'text': 'preview'},
          ],
        },
        {'ciphertext': reordered},
        {'ciphertext': '$ct '},
        {'deleted': true},
      ]) {
        http.respond = (b) => {
          field: {...echo(b), ...patch},
        };
        await expectLater(send(), invalid);
        expect(box.acks, 0);
        expect(box.saved!.encode(), saved);
      }
      http.respond = (b) => {
        'error': {'code': 'BAD_TEXT'},
        field: echo(b),
      };
      await expectLater(send(), invalid);
      expect(box.acks, 0);
      http.respond = (b) => {field: echo(b), 'idempotent': true};
      await send();
      expect(box.acks, 1);
      expect(engine.calls, 1);
      expect(http.posts.toSet(), hasLength(1));
      expect(http.posts.first, isNot(contains('private-canary')));
      expect(saved, isNot(contains('private-canary')));
    });
  }
}
