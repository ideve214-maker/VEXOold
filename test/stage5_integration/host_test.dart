import 'dart:async';
import 'dart:io';
import 'package:client/core/data/drift/db_key_store.dart';
import 'package:client/core/data/drift/drift_app_database.dart';
import 'dart:convert';
import 'dart:typed_data';

import 'package:client/core/data/drift/persistence_providers.dart';
import 'package:client/core/network/api_client.dart';
import 'package:client/features/auth/session.dart';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/data/events_client.dart';
import 'package:client/features/chat/data/stage5/integration/account_engine.dart';
import 'package:client/features/chat/data/stage5/integration/host_events.dart';
import 'package:client/features/chat/data/stage5/integration/identity_action.dart';
import 'package:client/features/chat/data/stage5/integration/providers.dart';
import 'package:client/features/chat/data/stage5/integration/push_wiring.dart';
import 'package:client/features/chat/data/stage5/integration/runtime.dart';
import 'package:client/features/chat/data/stage5/private_wire.dart';
import 'package:client/features/chat/state/chat_controller.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import '../chat_notifications_test.dart' show controllerWith, convJson;
import '../feed_fakes.dart';

import 'receiver_probe.dart' show ProbeBus;

class _Session extends SessionController {
  @override
  SessionSnapshot build() => const SessionSnapshot(SessionPhase.preview);
  void signIn(String id) {
    state = SessionSnapshot(SessionPhase.signedIn, user: {'id': id});
  }

  @override
  String? get bearer => 'synthetic';
}

class _ReviewEngine extends FakeE2eeEngine {
  int trusts = 0;
  @override
  Future<String> safetyNumber(String peerEd25519) async => '12345';
  @override
  Future<void> trustIdentity(
    String peerId,
    String deviceId,
    String ed25519,
  ) async {
    trusts++;
  }
}

void main() {
  test(
    'Production root ignores preview; private switches on, push off',
    () async {
      final session = _Session();
      final container = ProviderContainer(
        overrides: [
          ...stage5ProductionOverrides(),
          sessionProvider.overrideWith(() => session),
        ],
      );
      addTearDown(container.dispose);
      expect(container.read(stage5AccountProvider), isNull);
      session.signIn('1');
      final account = container.read(stage5AccountProvider)!;
      expect(account.syncBearer(), 'synthetic');
      expect(container.read(e2eeEngineProvider), isA<AccountEngine>());
      expect(container.read(stage5ReceiverProvider), isNotNull);
      expect(container.read(stage5PushProvider), isNull);
      expect(
        container.read(stage5ServicesProvider).mobileContractVerified,
        isFalse,
      );
      final flags = container.read(stage5ServicesProvider).flags;
      expect(flags.olm && flags.send && flags.sse, isTrue);
      expect(flags.privateContractVerified, isTrue);
      expect(flags.push, isFalse);
      expect(flags.migration, isFalse);
      expect(flags.mobileJim, isFalse);
      session.signIn('2');
      expect(container.read(stage5AccountProvider)!.config.id, '2');
      expect(account.active, isFalse);
      expect(account.syncBearer, throwsStateError);
    },
  );

  test('Flags alone cannot authorize unverified private or push contracts', () {
    final session = _Session();
    final push = PushSetup(
      accountId: '1',
      installId: 'i',
      binding: 'b',
      upsertPath: '',
      unbindPath: '',
      androidIcon: '',
      windowsAppId: '',
      windowsGuid: '',
      initializeFirebase: () async => fail('no plugin initialization'),
      resolveAllowedConversation: (_, _) async => fail('no push resolution'),
      openExistingChat: (_) => fail('no navigation'),
    );
    const flags = Stage5Flags(
      olm: true,
      send: true,
      push: true,
      private: PrivateFeatureFlags(
        messageRequests: true,
        encryptedAttachments: true,
        encryptedForwards: true,
      ),
    );
    final c = ProviderContainer(
      overrides: [
        ...stage5ProductionOverrides(
          services: Stage5Services(flags: flags, push: push),
        ),
        sessionProvider.overrideWith(() => session),
      ],
    );
    addTearDown(c.dispose);
    c.read(sessionProvider);
    session.signIn('1');
    expect(push.serverContractVerified, isFalse);
    expect(c.read(stage5PushProvider), isNull);
    expect(c.read(privateCiphertextClientProvider), isNull);
    final client = c.read(stage5AccountProvider)!.privateClient;
    expect(client.textEnabled, isFalse);
    expect(
      () => client.sendText(
        conversationId: 'dm',
        peerId: '2',
        clientId: 'cid',
        payload: const E2eePayload.text('synthetic'),
        claim: () => fail('must not claim when disabled'),
      ),
      throwsA(
        isA<E2eeException>().having(
          (e) => e.code,
          'code',
          'PRIVATE_SEND_DISABLED',
        ),
      ),
    );
    expect(client.flags.messageRequests, isFalse);
    expect(client.flags.encryptedForwards, isFalse);
    expect(client.flags.encryptedAttachments, isFalse);
    expect(client.attachments, isNull);
  });

  test(
    'Enabled engine is account-scoped, old instance closes on switch',
    () async {
      final session = _Session();
      final c = ProviderContainer(
        overrides: [
          ...stage5ProductionOverrides(
            services: const Stage5Services(flags: Stage5Flags(olm: true)),
          ),
          sessionProvider.overrideWith(() => session),
        ],
      );
      addTearDown(c.dispose);
      c.read(sessionProvider);
      session.signIn('a');
      final old = c.read(e2eeEngineProvider);
      expect(old, isA<AccountEngine>());
      expect(old, same(c.read(stage5AccountProvider)!.engine));
      session.signIn('b');
      expect(c.read(e2eeEngineProvider), isNot(same(old)));
      await expectLater(
        old.ensureDevice(),
        throwsA(
          isA<E2eeException>().having((e) => e.code, 'code', 'ACCOUNT_CLOSED'),
        ),
      );
    },
  );

  test(
    'Controller rejects private or unknown group sends and gated forwards before IO',
    () async {
      final tx = FakeTransport([
        ApiReply(200, {
          'conversations': [convJson('dm')],
        }),
      ]);
      final chat = controllerWith(tx);
      addTearDown(chat.dispose);
      await chat.loadConversations();
      for (final cid in ['dm', 'unknown']) {
        await expectLater(
          chat.sendGroupText(cid, 'secret'),
          throwsA(isA<E2eeException>()),
        );
      }
      await expectLater(
        chat.forward(
          sourceMessageId: 'x',
          destConversationId: 'dm',
          dmPayload: const E2eePayload.text('secret'),
        ),
        throwsA(isA<E2eeException>()),
      );
      expect(tx.calls, hasLength(1));
    },
  );

  test(
    'Host SSE connection decodes split UTF-8, CRLF, replays cursor only in header',
    () async {
      final bytes = utf8.encode('id: 3\r\nevent: e\r\ndata: 你好\r\n\r\n');
      var count = 0;
      final client = EventsClient(
        bearerOf: () => 'synthetic',
        sleeper: (_) async {},
        transport: (path, h) async {
          expect(path, '/api/events');
          expect(h['Authorization'], 'Bearer synthetic');
          if (++count == 1) {
            return hostEvents.connection(
              200,
              Stream.fromIterable(bytes.map((v) => Uint8List.fromList([v]))),
              () async {},
              {},
            );
          }
          expect(h['Last-Event-ID'], '3');
          return const SseConnection(401);
        },
      );
      addTearDown(client.dispose);
      final event = client.events.first;
      await client.start();
      expect((await event).data, '你好');
      expect(client.state, EventsClientState.authFailed);
    },
  );

  test(
    'Provider attaches a single filtered stream to the real controller',
    () async {
      final directory = await Directory.systemTemp.createTemp('vexo-logout-');
      addTearDown(() => directory.delete(recursive: true));
      final bus = ProbeBus();
      final session = _Session();
      final c = ProviderContainer(
        overrides: [
          ...stage5ProductionOverrides(
            services: const Stage5Services(flags: Stage5Flags(sse: true)),
          ),
          sessionProvider.overrideWith(() => session),
          driftAppDatabaseProvider.overrideWithValue(
            DriftAppDatabase(
              keyStore: InMemoryDbKeyStore(),
              directory: () async => directory,
            ),
          ),
          stage5EventsClientProvider.overrideWithValue(bus),
        ],
      );
      addTearDown(bus.bus.close);
      addTearDown(c.dispose);
      c.read(sessionProvider);
      session.signIn('1');
      final chat = c.read(chatControllerProvider);
      await Future<void>.delayed(Duration.zero);
      expect(bus.starts, 1);
      bus.bus.add(
        const ServerEvent(
          event: 'conversation.message',
          data: {
            'conversationId': 'dm',
            'message': {'id': 'm', 'text': 'forbidden'},
          },
        ),
      );
      await Future<void>.delayed(Duration.zero);
      expect(chat.messagesOf('dm'), isEmpty);
      await c.read(beforeLogoutProvider)!();
      expect(bus.stops, 1);
      expect(c.read(stage5AccountProvider)!.active, isFalse);
    },
  );

  testWidgets(
    'No trust until the displayed safety number is explicitly confirmed',
    (tester) async {
      final engine = _ReviewEngine();
      await tester.pumpWidget(
        MaterialApp(home: IdentityReview(engine: engine)),
      );
      engine.simulateKeyChange('p', 'd', 'ed');
      await tester.pumpAndSettle();
      expect(engine.trusts, 0);
      await tester.tap(find.text('查看安全号码'));
      await tester.pumpAndSettle();
      expect(engine.trusts, 0);
      engine.simulateKeyChange('p', 'd', 'new');
      await tester.pumpAndSettle();
      expect(find.text('已核对，信任设备'), findsNothing);
      await tester.tap(find.text('查看安全号码'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('已核对，信任设备'));
      await tester.pumpAndSettle();
      expect(engine.trusts, 1);
    },
  );
}
