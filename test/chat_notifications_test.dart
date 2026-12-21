import 'dart:async';
import 'dart:convert';
import 'package:client/features/chat/data/stage5/ciphertext_transport.dart';
import 'package:client/features/chat/data/stage5/private_ciphertext_client.dart';
import 'stage5/contract_boundary_conformance.dart' show TestMemoryOutbox;

import 'package:client/core/network/api_client.dart';
import 'package:client/core/network/authenticated_client.dart';
import 'package:client/features/chat/data/chat_dto.dart';
import 'package:client/features/chat/data/chat_repository.dart';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/data/events_client.dart';
import 'package:client/features/chat/data/juggleim_adapter.dart';
import 'package:client/features/chat/state/chat_controller.dart';
import 'package:client/features/notifications/data/notification_dto.dart';
import 'package:client/features/notifications/data/notification_repository.dart';
import 'package:client/features/notifications/state/notification_controller.dart';
import 'package:flutter_test/flutter_test.dart';

import 'feed_fakes.dart';

// fixtures 说明：mock 按旧源码字段手工构造（22_chat adoptCv/adoptMsg、
// 21_juggleim、26_e2ee、18_stk、23_notif adoptNotif），
// 见 test/fixtures/chat_contract.json，非生产真实响应，
// 不含真实 token/私聊明文；密文为 FakeE2eeEngine 信封形态。

AuthenticatedClient clientWith(FakeTransport transport) => AuthenticatedClient(
  transport.call,
  AuthSessionBinding(bearerOf: () => 'test-token'),
  sleeper: (_) async {},
);

Map<String, dynamic> fixture(String key) {
  final all = loadFixture('chat_contract.json');
  return Map<String, dynamic>.from(all[key] as Map);
}

// Structural wire fixture only. Real Olm round trips run in native_probe.
class _WireEngine extends FakeE2eeEngine {
  @override
  Future<EncryptedEnvelope> encrypt({
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
  }) async {
    final b64 = base64Encode(List.filled(32, 1));
    return EncryptedEnvelope(
      senderDeviceId: deviceId,
      ciphertext: jsonEncode({
        'v': 1,
        'envelopes': [
          {
            'deviceId': peerKeys.single.deviceId,
            'type': 0,
            'body': b64,
            'sessionId': b64,
          },
        ],
      }),
    );
  }
}

class _Echo implements CiphertextTransport {
  final AuthenticatedClient client;
  _Echo(this.client);
  @override
  Future<Map<String, Object?>> post(
    String path,
    Map<String, Object?> body,
  ) async {
    final response = await client.post(path, body: body);
    if (!response.ok) throw StateError('POST_FAILED');
    return {
      'message': {
        ...response.json['message'] as Map,
        'conversationId': 'cv1',
        'senderDeviceId': body['senderDeviceId'],
        'ciphertext': body['ciphertext'],
      },
    };
  }
}

ChatController controllerWith(
  FakeTransport transport, {
  FakeE2eeEngine? engine,
  FakeJuggleImAdapter? jim,
  InMemoryEncryptedHistoryStore? store,
}) {
  final client = clientWith(transport);
  final e = engine ?? _WireEngine();
  var seq = 0;
  return ChatController(
    accountId: '1',
    repository: HttpChatRepository(client, myIdOf: () => '1'),
    e2ee: e,
    privateClient: PrivateCiphertextClient(
      e,
      _Echo(client),
      textEnabled: true,
      outbox: TestMemoryOutbox(),
    ),
    keysRepository: HttpE2eeKeysRepository(client),
    historyStore: store ?? InMemoryEncryptedHistoryStore(),
    jimAdapter: jim,
    clientIdGen: () => 'c-test-${seq++}',
  );
}

Map<String, dynamic> convJson(
  String id, {
  bool pinned = false,
  bool muted = false,
  int unread = 0,
  String kind = 'dm',
}) => {
  'id': id,
  'kind': kind,
  if (kind == 'group') 'name': '群$id',
  'members': [
    {'id': 1, 'displayName': '我', 'username': 'me'},
    {'id': 2, 'displayName': '小满', 'username': 'xiaoman'},
  ],
  'unread': unread,
  'muted': muted,
  'pinned': pinned,
  'jim': {'enabled': true},
};

Map<String, dynamic> msgJson(
  String id, {
  String? jimMsgId,
  String? clientId,
  bool encrypted = false,
  int at = 1700000000000,
}) => {
  'id': id,
  'author': {'id': 2, 'displayName': '小满', 'username': 'xiaoman'},
  if (encrypted) ...{
    'encrypted': true,
    'ciphertext':
        '{"v":1,"envelopes":[{"deviceId":"dv_fake0001",'
        '"type":0,"body":"Zm9v","sessionId":"s1"}]}',
  } else
    'text': '消息$id',
  if (jimMsgId != null) 'jimMsgId': jimMsgId,
  if (clientId != null) 'clientId': clientId,
  'createdAt': at,
};

void main() {
  group('会话 DTO 与排序/未读', () {
    test('adoptCv 字段：私聊标题/peerId/E2EE、群成员角色', () {
      final dm = Conversation.fromJson(fixture('dmConversation'), myId: '1');
      expect(dm.isE2ee, isTrue);
      expect(dm.peerId, '2');
      expect(dm.titleFor('1'), '小满');
      expect(dm.unread, 3);
      expect(dm.jim.enabled, isTrue);
      // 私聊 lastMessage 只持密文，明文为 null。
      expect(dm.lastMessage!.encrypted, isTrue);
      expect(dm.lastMessage!.plainText, isNull);
      expect(dm.lastMessage!.ciphertext, contains('envelopes'));

      final group = Conversation.fromJson(
        fixture('groupConversation'),
        myId: '1',
      );
      expect(group.isGroup, isTrue);
      expect(group.ownerId, '1');
      expect(group.adminIds, ['2']);
      expect(group.members[2].label, '哲哥');
      expect(group.badgeUnread, 0, reason: '静音不计角标');
    });

    test('置顶排序稳定 + 角标 = 非静音未读 + 请求数', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [
            convJson('a', unread: 2),
            convJson('b', pinned: true, unread: 1),
            convJson('c', muted: true, unread: 9),
            convJson('d', pinned: true),
          ],
        }),
        ApiReply(200, {'requests': [], 'pendingCount': 4}),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      expect(chat.conversations.map((c) => c.id), ['b', 'd', 'a', 'c']);
      await chat.loadRequests();
      expect(chat.badgeCount, 2 + 1 + 0 + 0 + 4);
    });

    test('置顶乐观 patch 失败回滚原顺序', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('a'), convJson('b')],
        }),
        ApiReply(500, {
          'error': {'code': 'BOOM'},
        }),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      expect(await chat.setPinned('b', true), isFalse);
      expect(chat.conversations.map((c) => c.id), ['a', 'b']);
      expect(chat.conversationById('b')!.pinned, isFalse);
    });

    test('隐藏为本机标记，刷新后保留', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('a', unread: 3), convJson('b')],
        }),
        ApiReply(200, {
          'conversations': [convJson('a', unread: 3), convJson('b')],
        }),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      chat.setHidden('a', true);
      expect(chat.visibleConversations.map((c) => c.id), ['b']);
      expect(chat.badgeCount, 0, reason: '隐藏不计角标');
      await chat.loadConversations();
      expect(chat.hiddenConversations.map((c) => c.id), ['a']);
    });
  });

  group('消息合并去重/撤回/分页', () {
    test('jim 临时条目被 SSE 规范消息原位替换，重复到达忽略', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1')],
        }),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      chat.setOpenConversation('cv1');

      final jimMsg = jimToChatMessage(
        const JimRawMessage(
          messageId: 'j1',
          conversationId: '2',
          senderId: '2',
          content: '{"content":"你好","extra":"{\\"clientId\\":\\"cx1\\"}"}',
          sentTime: 1700000001000,
        ),
        chat.conversationById('cv1')!,
        myId: '1',
      )!;
      expect(jimMsg.id, 'jim:j1');
      expect(chat.mergeMessage('cv1', jimMsg), MergeOutcome.added);

      final canonical = ChatMessage.fromJson(
        msgJson('m100', jimMsgId: 'j1', clientId: 'cx1'),
        myId: '1',
        conversationId: 'cv1',
      );
      expect(
        chat.mergeMessage('cv1', canonical),
        MergeOutcome.replacedTemporary,
      );
      expect(chat.messagesOf('cv1').length, 1);
      expect(chat.messagesOf('cv1').single.id, 'm100');

      // 同一条再经 SSE 到达：duplicate，不重复、不加未读。
      expect(chat.mergeMessage('cv1', canonical), MergeOutcome.duplicate);
      expect(chat.messagesOf('cv1').length, 1);
    });

    test('未打开会话新消息未读+1 并移到最前；打开中不加', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('a'), convJson('b', unread: 1)],
        }),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      chat.mergeMessage(
        'b',
        ChatMessage.fromJson(msgJson('m1'), myId: '1', conversationId: 'b'),
      );
      expect(chat.conversations.first.id, 'b');
      expect(chat.conversationById('b')!.unread, 2);

      chat.setOpenConversation('b');
      chat.mergeMessage(
        'b',
        ChatMessage.fromJson(msgJson('m2'), myId: '1', conversationId: 'b'),
      );
      expect(chat.conversationById('b')!.unread, 2);
    });

    test('撤回按 jimMsgId 匹配，正文清空', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1')],
        }),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      chat.mergeMessage(
        'cv1',
        ChatMessage.fromJson(
          msgJson('m5', jimMsgId: 'j5'),
          myId: '1',
          conversationId: 'cv1',
        ),
      );
      chat.applyServerEvent(
        const ServerEvent(
          event: 'conversation.recall',
          data: {
            'conversationId': 'cv1',
            'message': {'id': 'jim:j5', 'jimMsgId': 'j5'},
          },
        ),
      );
      final m = chat.messagesOf('cv1').single;
      expect(m.deleted, isTrue);
      expect(m.plainText, isNull);

      // DTO 层：deleted 消息即使带 text 也不读入。
      final recalled = ChatMessage.fromJson(
        fixture('recalledMessage'),
        myId: '1',
      );
      expect(recalled.deleted, isTrue);
      expect(recalled.plainText, isNull);
    });

    test('cursor 上翻前置拼接去重；after 补拉', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1')],
        }),
        ApiReply(200, {
          'messages': [msgJson('m3'), msgJson('m4')],
          'nextCursor': 'cur1',
        }),
        ApiReply(200, {
          'messages': [msgJson('m1'), msgJson('m2'), msgJson('m3')],
          'nextCursor': null,
        }),
        ApiReply(200, {
          'messages': [msgJson('m5')],
        }),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      await chat.loadMessages('cv1');
      expect(chat.hasMoreMessages('cv1'), isTrue);
      await chat.loadMoreMessages('cv1');
      expect(chat.messagesOf('cv1').map((m) => m.id), ['m1', 'm2', 'm3', 'm4']);
      expect(chat.hasMoreMessages('cv1'), isFalse);
      // 上翻请求带 cursor+limit。
      expect(transport.calls[2].query['cursor'], 'cur1');
      expect(transport.calls[2].query['limit'], 50);

      await chat.catchUpMessages('cv1');
      expect(chat.messagesOf('cv1').last.id, 'm5');
      expect(transport.calls[3].query['after'], 'm4');
    });
  });

  group('私聊密文发送与明文拒绝', () {
    test('sendDmPayload：claim→encrypt→只发密文，请求体无明文', () async {
      final engine = _WireEngine();
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1')],
        }),
        // claim
        ApiReply(200, {
          'keys': [
            {
              'deviceId': 'dv_peer01',
              'identityKey': {'curve25519': 'pk-c', 'ed25519': 'pk-e'},
              'oneTimeKey': {'keyId': 'k1', 'key': 'otk'},
            },
          ],
        }),
        // send
        ApiReply(200, {
          'message': msgJson('m200', encrypted: true, clientId: 'c-test-0'),
        }),
      ]);
      final chat = controllerWith(transport, engine: engine);
      await chat.loadConversations();
      final sent = await chat.sendDmPayload(
        'cv1',
        const E2eePayload.text('秘密内容不要明文'),
      );
      expect(sent.encrypted, isTrue);
      final body = transport.calls[2].body as Map;
      expect(body['encrypted'], isTrue);
      expect(body.containsKey('text'), isFalse);
      expect(body.containsKey('sticker'), isFalse);
      expect(body.containsKey('mediaId'), isFalse);
      expect(body['senderDeviceId'], 'dv_fake0001');
      expect(body.toString(), isNot(contains('秘密内容')));
      // claim 请求形态
      expect(transport.calls[1].path, '/api/e2ee/keys/claim');
      expect((transport.calls[1].body as Map)['myDeviceId'], 'dv_fake0001');
    });

    test('对方无密钥时 fail closed，不发发送请求', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1')],
        }),
        ApiReply(200, {'keys': []}),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      await expectLater(
        chat.sendDmPayload('cv1', const E2eePayload.text('hi')),
        throwsA(
          isA<E2eeException>().having((e) => e.code, 'code', 'NO_PEER_KEYS'),
        ),
      );
      expect(transport.calls.length, 2, reason: '只有列表+claim，无发送');
    });

    test('fake 引擎往返 + 非本设备密文拒绝 + 密钥变化事件', () async {
      final engine = FakeE2eeEngine();
      final envelope = await engine.encrypt(
        peerId: '2',
        peerKeys: const [
          ClaimedDeviceKey(
            deviceId: 'dv_fake0001',
            identityKey: DeviceIdentity(
              deviceId: 'dv_fake0001',
              curve25519: 'c',
              ed25519: 'e',
            ),
          ),
        ],
        payload: const E2eePayload.text('往返测试'),
      );
      expect(envelope.ciphertext, isNot(contains('往返测试')));
      final back = await engine.decrypt(
        senderId: '2',
        ciphertext: envelope.ciphertext,
      );
      expect(back.text, '往返测试');

      await expectLater(
        engine.decrypt(
          senderId: '2',
          ciphertext:
              '{"v":1,"envelopes":[{"deviceId":"dv_other","type":0,'
              '"body":"Zm9v","sessionId":"s"},{"deviceId":"dv_other2",'
              '"type":0,"body":"Zm9v","sessionId":"s"}]}',
        ),
        throwsA(
          isA<E2eeException>().having((e) => e.code, 'code', 'NOT_FOR_DEVICE'),
        ),
      );

      final changed = engine.identityKeyChanges.first;
      engine.simulateKeyChange('2', 'dv_peer01', 'new-ed');
      expect((await changed).newEd25519, 'new-ed');
      // fake 不冒充安全码
      await expectLater(
        engine.safetyNumber('x'),
        throwsA(isA<E2eeException>()),
      );
    });

    test('本地历史只存密文：明文包拒绝、账号隔离', () async {
      final store = InMemoryEncryptedHistoryStore();
      await expectLater(
        store.putCiphertext(
          accountId: '1',
          conversationId: 'cv1',
          messageId: 'm1',
          ciphertext: '{"v":1,"t":"text","text":"明文"}',
        ),
        throwsArgumentError,
      );
      await store.putCiphertext(
        accountId: '1',
        conversationId: 'cv1',
        messageId: 'm1',
        ciphertext: '{"v":1,"envelopes":[{"deviceId":"d","body":"x"}]}',
      );
      expect(
        await store.getCiphertext(
          accountId: '2',
          conversationId: 'cv1',
          messageId: 'm1',
        ),
        isNull,
        reason: '换号不可读',
      );
      await store.clearAccount('1');
      expect(
        await store.getCiphertext(
          accountId: '1',
          conversationId: 'cv1',
          messageId: 'm1',
        ),
        isNull,
      );
    });

    test('草稿密文标记；发送后清除', () async {
      final store = InMemoryEncryptedHistoryStore();
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1', kind: 'group')],
        }),
        ApiReply(200, {'message': msgJson('m300', clientId: 'c-test-0')}),
      ]);
      final chat = controllerWith(transport, store: store);
      await chat.loadConversations();
      await chat.saveDraftCiphertext(
        'cv1',
        '{"v":1,"envelopes":[{"deviceId":"d","body":"x"}]}',
      );
      expect(chat.conversationById('cv1')!.hasDraft, isTrue);
      await chat.sendGroupText('cv1', '群消息');
      expect(chat.conversationById('cv1')!.hasDraft, isFalse);
      expect(await chat.draftCiphertext('cv1'), isNull);
    });
  });

  group('消息请求', () {
    test('列表只读密文引用，明文 text 不读入；accept 并入会话', () async {
      final transport = FakeTransport([
        ApiReply(200, {'conversations': []}),
        ApiReply(200, {
          'requests': [fixture('messageRequest')],
          'pendingCount': 1,
        }),
        ApiReply(200, {'conversation': convJson('cv_new')}),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      await chat.loadRequests();
      expect(chat.requests.single.senderId, '7');
      expect(chat.requests.single.ciphertextRef, isNull);
      expect(chat.badgeCount, 1);

      final conv = await chat.actRequest('rq1', 'accept');
      expect(conv!.id, 'cv_new');
      expect(chat.requests, isEmpty);
      expect(chat.pendingRequests, 0);
      expect(chat.conversationById('cv_new'), isNotNull);
      expect(transport.calls[2].path, '/api/message-requests/rq1/accept');
    });

    test('delete/block 路径；发送请求明文阻断', () async {
      final transport = FakeTransport([
        ApiReply(200, {'conversations': []}),
        ApiReply(200, {
          'requests': [fixture('messageRequest')],
          'pendingCount': 1,
        }),
        ApiReply(200, {}),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      await chat.loadRequests();
      await chat.actRequest('rq1', 'block');
      expect(transport.calls[2].path, '/api/message-requests/rq1/block');

      final repo = HttpChatRepository(
        clientWith(FakeTransport([])),
        myIdOf: () => '1',
      );
      await expectLater(
        repo.sendMessageRequest('7'),
        throwsA(
          isA<E2eeException>().having(
            (e) => e.code,
            'code',
            'MESSAGE_REQUEST_PLAINTEXT_BLOCKED',
          ),
        ),
      );
    });
  });

  group('SSE 客户端', () {
    test('解析帧/心跳/Last-Event-ID 重连/429 退避/401 停连', () async {
      final seenHeaders = <Map<String, String>>[];
      var attempt = 0;
      Future<SseConnection> transport(
        String path,
        Map<String, String> headers,
      ) async {
        seenHeaders.add(headers);
        attempt++;
        return switch (attempt) {
          1 => SseConnection(
            200,
            Stream.fromIterable([
              ': ping\n\n',
              'id: 41\nevent: conversation.message\n'
                  'data: {"conversationId":"cv1","message":{"id":"m1"}}\n\n',
              'id: 42\nevent: conversation.typing\n',
              'data: {"conversationId":"cv1","on":true}\n\n',
            ]),
          ),
          2 => const SseConnection(429),
          3 => SseConnection(
            200,
            Stream.fromIterable([
              'id: 43\nevent: conversation.recall\n'
                  'data: {"conversationId":"cv1","message":{"id":"m1"}}\n\n',
            ]),
          ),
          _ => const SseConnection(401),
        };
      }

      final delays = <Duration>[];
      final client = EventsClient(
        transport: transport,
        bearerOf: () => 'test-token',
        sleeper: (d) async => delays.add(d),
      );
      final events = <ServerEvent>[];
      final sub = client.events.listen(events.add);
      await client.start();
      await sub.cancel();

      expect(events.map((e) => e.event), [
        'conversation.message',
        'conversation.typing',
        'conversation.recall',
      ]);
      expect(client.lastEventId, '43');
      expect(client.state, EventsClientState.authFailed);
      // 首连无 Last-Event-ID，断线重连带 42，429 后带 42，401 前带 43。
      expect(seenHeaders[0].containsKey('Last-Event-ID'), isFalse);
      expect(seenHeaders[1]['Last-Event-ID'], '42');
      expect(seenHeaders[2]['Last-Event-ID'], '42');
      expect(seenHeaders[3]['Last-Event-ID'], '43');
      expect(seenHeaders[0]['Authorization'], 'Bearer test-token');
      // 退避：流结束 2s、429 8s、流结束 2s。
      expect(delays, [
        const Duration(seconds: 2),
        const Duration(seconds: 8),
        const Duration(seconds: 2),
      ]);
      await client.dispose();
    });

    test('事件分发到会话状态：消息/输入中/解散', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1', kind: 'group')],
        }),
      ]);
      final chat = controllerWith(transport);
      await chat.loadConversations();
      chat.applyServerEvent(
        ServerEvent(
          event: 'conversation.message',
          data: {'conversationId': 'cv1', 'message': msgJson('m1')},
        ),
      );
      expect(chat.messagesOf('cv1').length, 1);
      expect(chat.conversationById('cv1')!.unread, 1);

      chat.applyServerEvent(
        const ServerEvent(
          event: 'conversation.typing',
          data: {'conversationId': 'cv1', 'userId': 2, 'on': true},
        ),
      );
      expect(chat.isTyping('cv1'), isTrue);

      chat.applyServerEvent(
        const ServerEvent(
          event: 'conversation.dissolved',
          data: {'conversationId': 'cv1', 'by': 2},
        ),
      );
      expect(chat.conversations, isEmpty);
    });
  });

  group('JuggleIM 适配', () {
    test('503 回退 SSE；正常连接收件合并、未启用会话忽略', () async {
      final jim = FakeJuggleImAdapter();
      final transport503 = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('cv1')],
        }),
        // GET 503 有界重试 2 次（AuthenticatedClient），备三份。
        for (var i = 0; i < 3; i++)
          ApiReply(503, {
            'error': {'code': 'IM_NOT_CONFIGURED'},
          }),
      ]);
      final chat503 = controllerWith(transport503, jim: jim);
      await chat503.loadConversations();
      expect(await chat503.startJim(), isFalse);
      expect(chat503.imUnavailable, isTrue);

      final transport = FakeTransport([
        ApiReply(200, {
          'conversations': [
            convJson('cv1'),
            {
              ...convJson('cv2'),
              'jim': {'enabled': false},
            },
          ],
        }),
        ApiReply(200, {
          'token': 'im-token',
          'appKey': 'ak',
          'wsUrl': 'wss://example.invalid',
          'userId': 1,
        }),
      ]);
      final chat = controllerWith(transport, jim: jim);
      await chat.loadConversations();
      expect(await chat.startJim(), isTrue);
      expect(jim.connectedWith!.appKey, 'ak');

      jim.emitIncoming(
        const JimRawMessage(
          messageId: 'j9',
          conversationId: '2',
          senderId: '2',
          content: 'sdk来的消息',
          sentTime: 1700000009000,
        ),
      );
      await Future<void>.delayed(Duration.zero);
      expect(chat.messagesOf('cv1').single.id, 'jim:j9');
      expect(chat.conversationById('cv1')!.unread, 1);

      // cv2 未启用 jim：按 peer 匹配到 cv1 的规则外，
      // 直接以 cv2 为 conversationId 的消息被忽略。
      jim.emitIncoming(
        const JimRawMessage(
          messageId: 'j10',
          conversationId: 'cv2',
          senderId: '2',
          content: '不应收',
        ),
      );
      await Future<void>.delayed(Duration.zero);
      expect(chat.messagesOf('cv2'), isEmpty);
      await chat.stopJim();
    });

    test('密文透传不解析；贴纸包内置兜底与服务器覆盖', () async {
      final conv = Conversation.fromJson(convJson('cv1'), myId: '1');
      final msg = jimToChatMessage(
        const JimRawMessage(
          messageId: 'j1',
          conversationId: '2',
          senderId: '2',
          content:
              '{"v":1,"envelopes":[{"deviceId":"dv_fake0001","type":0,'
              '"body":"Zm9v","sessionId":"s"}]}',
        ),
        conv,
        myId: '1',
      )!;
      expect(msg.encrypted, isTrue);
      expect(msg.plainText, isNull);
      expect(msg.ciphertext, contains('envelopes'));

      final transport = FakeTransport([
        ApiReply(200, {
          'packs': [
            {
              'id': 'basic',
              'title': '常用表情',
              'premium': false,
              'usable': true,
              'items': [
                {'id': 'smile', 'glyph': '😊', 'name': '微笑'},
              ],
            },
          ],
        }),
      ]);
      final chat = controllerWith(transport);
      expect(chat.stickerPacks.length, 2, reason: '内置 basic+gold 兜底');
      await chat.loadStickerPacks();
      expect(chat.stickerPacks.single.id, 'basic');
    });
  });

  group('通知', () {
    test('跳转解析：帖子/申诉走详情/未知兜底；标题改写', () {
      final post = AppNotification.fromJson(fixture('notificationPost'));
      expect(post.target.kind, NotificationTargetKind.post);
      expect(post.target.id, 'p42');
      expect(post.target.label, '查看帖子');

      final repost = AppNotification.fromJson(fixture('notificationRepost'));
      expect(repost.displayTitle, '阿哲 转发了你的帖子');

      final appeal = AppNotification.fromJson(fixture('notificationAppeal'));
      expect(appeal.appeal!.targetType, 'community');
      expect(appeal.appeal!.targetId, 'cm9');
      expect(appeal.target.kind, NotificationTargetKind.detail);

      final unknown = AppNotification.fromJson({
        'id': 'n9',
        'title': '系统通知',
        'kind': 'system',
        'refType': 'whatever',
        'refId': 'x1',
        'read': false,
      });
      expect(unknown.target.kind, NotificationTargetKind.detail);
    });

    test('列表本机分页、打开标已读、全部已读失败回滚', () async {
      Map<String, dynamic> nJson(int i) => {
        'id': 'n$i',
        'title': '通知$i',
        'kind': 'comment',
        'refType': 'post',
        'refId': 'p$i',
        'read': i > 2,
        'createdAt': 1700000000000 + i,
      };
      final transport = FakeTransport([
        ApiReply(200, {
          'notifications': [for (var i = 0; i < 12; i++) nJson(i)],
          'unread': 3,
        }),
        ApiReply(200, {}),
        ApiReply(500, {
          'error': {'code': 'BOOM'},
        }),
      ]);
      final controller = NotificationController(
        accountId: '1',
        repository: HttpNotificationRepository(clientWith(transport)),
      );
      await controller.load();
      expect(controller.visibleItems.length, 5);
      expect(controller.unread, 3);
      controller.loadMore();
      expect(controller.visibleItems.length, 10);

      final target = await controller.open('n0');
      expect(target!.kind, NotificationTargetKind.post);
      expect(controller.byId('n0')!.read, isTrue);
      expect(controller.unread, 2);
      expect(transport.calls[1].path, '/api/notifications/n0/read');

      expect(await controller.markAllRead(), isFalse);
      expect(controller.unread, 2, reason: '失败回滚');
      expect(controller.byId('n1')!.unread, isTrue);
    });

    test('推送注册抽象：生产不可用明确抛错，fake 记录', () async {
      const unavailable = UnavailablePushRegistration();
      expect(await unavailable.isAvailable, isFalse);
      await expectLater(
        unavailable.register(PushPlatform.fcm, 'tok'),
        throwsA(isA<ApiFailure>()),
      );
      final fake = FakePushRegistration();
      await fake.register(PushPlatform.apns, 'tok2');
      await fake.unregister(PushPlatform.apns);
      expect(fake.registrations.single.$1, PushPlatform.apns);
      expect(fake.unregistrations, [PushPlatform.apns]);
    });
  });
}
