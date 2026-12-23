import 'dart:async';
import 'dart:io';
import 'package:client/core/data/drift/db_key_store.dart';
import 'package:client/core/data/drift/drift_app_database.dart';
import 'package:client/core/data/drift/persistence_providers.dart';
import 'package:client/core/network/api_client.dart';
import 'package:client/core/storage/token_store.dart';
import 'package:client/features/auth/session.dart';
import 'package:client/features/chat/data/chat_dto.dart';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/data/stage5/integration/device_directory.dart';
import 'package:client/features/chat/data/stage5/integration/providers.dart';
import 'package:client/features/chat/data/stage5/juggle_mobile_sdk_port.dart';
import 'package:client/features/chat/data/stage5/jim_event_projection.dart';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:juggle_im/juggle_im.dart';
import 'package:juggle_im/juggle_const.dart';

class _Store implements TokenStore {
  String? token;
  @override
  Future<String?> read() async => token;
  @override
  Future<void> write(String value) async => token = value;
  @override
  Future<void> clear() async => token = null;
}

class _Api extends ApiClient {
  _Api() : super(Dio());
  final calls = <String>[];
  final pending = Completer<ApiReply>();
  final row = {
    'deviceId': 'd',
    'identityKey': {'curve25519': 'curve', 'ed25519': 'ed'},
    'oneTimeKey': {'key': 'not-cached'},
  };
  @override
  Future<ApiReply> request(
    String method,
    String path, {
    Map<String, Object?> query = const {},
    Object? body,
    String? bearer,
    CancelToken? cancel,
  }) async {
    calls.add('$method $path');
    expect(query, isEmpty);
    if (path == '/api/auth/login') {
      expect(body, {'account': 'name', 'password': 'test'});
      return const ApiReply(200, {
        'token': 'synthetic',
        'user': {'id': 7},
      });
    }
    expect(bearer, 'synthetic');
    if (path == '/api/me') {
      return const ApiReply(200, {
        'user': {'id': 7},
      });
    }
    if (path == '/api/auth/logout') return const ApiReply(200, {});
    if (path == '/api/e2ee/keys/9') return pending.future;
    if (path == '/api/e2ee/keys/10') {
      return ApiReply(200, {
        'devices': [row, null],
      });
    }
    if (path == '/api/e2ee/keys/11') {
      return ApiReply(200, {
        'devices': [row, row],
      });
    }
    return ApiReply(200, {
      'devices': [row],
    });
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'Login and restore cache public devices, logout isolates late replies',
    () async {
      final dir = await Directory.systemTemp.createTemp('vexo-session-');
      final api = _Api();
      final store = _Store();
      final db = DriftAppDatabase(
        keyStore: InMemoryDbKeyStore(),
        directory: () async => dir,
      );
      final c = ProviderContainer(
        overrides: [
          ...stage5ProductionOverrides(),
          apiClientProvider.overrideWithValue(api),
          tokenStoreProvider.overrideWithValue(store),
          driftAppDatabaseProvider.overrideWithValue(db),
        ],
      );
      addTearDown(() async {
        c.dispose();
        await db.closeAll();
        await dir.delete(recursive: true);
      });
      c.listen(myDevicesProvider, (_, __) {}, fireImmediately: true);
      expect(await c.read(myDevicesProvider.future), isEmpty);
      final session = c.read(sessionProvider.notifier);
      await session.login(' name ', 'test');
      expect((await c.read(myDevicesProvider.future)).single.deviceId, 'd');
      final cache = c.read(deviceDirectoryProvider)!;
      expect(cache.cached('7')!.single.ed25519, 'ed');
      expect((await cache.freshPeer('8')).single.oneTimeKey, isNull);
      await cache.freshPeer('8');
      expect(api.calls.where((v) => v.endsWith('/8')), hasLength(2));
      for (final peer in ['10', '11']) {
        await expectLater(cache.freshPeer(peer), throwsA(isA<E2eeException>()));
        expect(cache.cached(peer), isNull);
      }
      expect(c.read(privateCiphertextClientProvider), isNotNull);
      final pending = cache.freshPeer('9');
      await session.logout();
      expect(store.token, isNull);
      expect(c.read(sessionProvider).message, isNull);
      expect(c.read(deviceDirectoryProvider), isNull);
      expect(cache.cached('7'), isNull);
      expect(api.calls.last, 'POST /api/auth/logout');
      api.pending.complete(
        ApiReply(200, {
          'devices': [api.row],
        }),
      );
      await expectLater(pending, throwsA(anything));
      expect(cache.cached('9'), isNull);
      store.token = 'synthetic';
      await session.restore();
      expect((await c.read(myDevicesProvider.future)).single.deviceId, 'd');
      expect(c.read(deviceDirectoryProvider), isNot(same(cache)));
      expect(api.calls.where((v) => v == 'GET /api/e2ee/keys'), hasLength(2));
      await expectLater(cache.loadOwn(), throwsA(isA<E2eeException>()));
    },
  );

  const credentials = ImCredentials(
    token: 'secret',
    appKey: 'key',
    wsUrl: apiOrigin,
    userId: '7',
  );
  MobileJuggleSdkPort port({bool verified = true}) => MobileJuggleSdkPort(
    verified: verified,
    mapCredentials: MobileJimCredentials.fromHost,
    projectEncrypted: (_, __) => null,
  );
  test('Mobile server must be the HTTPS origin with no URL credential', () {
    for (final url in [
      'wss://47.239.0.90',
      'http://47.239.0.90',
      'https://example.com',
      '$apiOrigin/secret',
      '$apiOrigin?token=secret',
      '$apiOrigin#secret',
    ]) {
      expect(
        () => MobileJimCredentials('app', 'secret', [url]).validate(),
        throwsStateError,
      );
    }
  });

  test('0.10.72 Android method channel and callback ownership', () async {
    debugDefaultTargetPlatformOverride = TargetPlatform.android;
    const channel = MethodChannel('juggle_im');
    final messenger =
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
    final calls = <MethodCall>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call);
      return null;
    });
    final sdk = port();
    addTearDown(() async {
      await sdk.dispose();
      messenger.setMockMethodCallHandler(channel, null);
      debugDefaultTargetPlatformOverride = null;
    });
    final disabled = port(verified: false);
    await expectLater(disabled.connect(credentials), throwsStateError);
    await disabled.dispose();
    expect(calls, isEmpty);
    await sdk.connect(credentials);
    expect(calls.map((c) => c.method), ['setServers', 'init', 'connect']);
    expect(calls.first.arguments, {
      'list': [apiOrigin],
    });
    expect(calls[1].arguments, {
      'appKey': 'key',
      'config': {
        'logConfig': {'consoleLevel': 0, 'writeLevel': 0},
      },
    });
    expect(calls.last.arguments, {'token': 'secret'});
    expect(JuggleIm.instance.onMessageReceive, isNotNull);
    expect(JuggleIm.instance.onMessageRecall, isNotNull);
    final event = sdk.events.first;
    await messenger.handlePlatformMessage(
      'juggle_im',
      const StandardMethodCodec().encodeMethodCall(
        const MethodCall('onConnectionStatusChange', {
          'status': ConnectionStatus.connected,
          'code': 0,
        }),
      ),
      (_) {},
    );
    expect(
      (await event.timeout(const Duration(seconds: 2))).kind,
      JimEventKind.connected,
    );
    await sdk.disconnect();
    expect(calls.last.method, 'disconnect');
    expect(calls.last.arguments, {'receivePush': false});
    expect(JuggleIm.instance.onMessageReceive, isNull);
    expect(JuggleIm.instance.onMessageRecall, isNull);
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    await expectLater(sdk.connect(credentials), throwsStateError);
    expect(calls, hasLength(4));
  });
}
