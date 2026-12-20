import 'dart:io';
import 'package:client/core/cd/cd_api.dart';
import 'package:client/features/composer/data/compose_draft_store.dart';
import 'package:client/features/composer/state/compose_controller.dart';
import 'package:flutter_test/flutter_test.dart';
import 'support/cd_fixture.dart';

void main() {
  test(
    'draft survives request failure, same clientId, success clears only own draft',
    () async {
      final dir = await Directory.systemTemp.createTemp('vexo-compose');
      addTearDown(() => dir.delete(recursive: true));
      var attempts = 0;
      String? clientId;
      final api = MockCdApi((method, path, query, body) {
        if (path == '/api/content/check') {
          expect(body, {'scope': 'post', 'text': 'hello'});
          return const CdReply(200, {});
        }
        expect(path, '/api/posts');
        expect(body!['text'], 'hello');
        expect(body['audience'], 'friends');
        expect(body['tagged'], [12]);
        clientId ??= body['clientId'] as String;
        expect(body['clientId'], clientId);
        if (++attempts == 1) return const CdReply(500, {});
        return CdReply(200, {'post': mockPost('po_1')});
      });
      final fixture = CdTestBinding(api);
      addTearDown(fixture.dispose);
      final store = ComposeDraftStore(
        accountId: '7',
        directory: () => Future.value(dir),
      );
      final other = ComposeDraftStore(
        accountId: '8',
        directory: () => Future.value(dir),
      );
      await other.write(ComposeDraft(text: 'other'));
      final c = ComposeController(binding: fixture.binding, store: store);
      addTearDown(c.dispose);
      await c.restore();
      c.setText('hello');
      c.setAudience('friends');
      c.toggleTag('12');
      expect(await c.publish(), isNull);
      expect((await store.read()).text, 'hello');
      expect(fixture.published, isEmpty);
      expect((await c.publish())?.id, 'po_1');
      expect(fixture.published, ['po_1']);
      expect((await store.read()).text, '');
      expect((await other.read()).text, 'other');
    },
  );
  test(
    'attachment upload failure preserves draft and does not publish',
    () async {
      final dir = await Directory.systemTemp.createTemp('vexo-upload');
      addTearDown(() => dir.delete(recursive: true));
      final f = File('${dir.path}/a.png');
      await f.writeAsBytes([1, 2, 3]);
      final api = MockCdApi(
        (_, path, __, ___) => throw StateError('unexpected $path'),
      );
      api.uploadHandler = (_, __, ___) => const CdReply(500, {});
      final fixture = CdTestBinding(api);
      addTearDown(fixture.dispose);
      final store = ComposeDraftStore(
        accountId: '7',
        directory: () => Future.value(dir),
      );
      final c = ComposeController(binding: fixture.binding, store: store);
      addTearDown(c.dispose);
      await c.restore();
      await c.add(f, 'a.png', 'image');
      expect(await c.publish(), isNull);
      expect(api.calls, isEmpty);
      expect((await store.read()).attachments.length, 1);
    },
  );
  test(
    'HTTP 200 without post persists confirmed draft and blocks resend',
    () async {
      final dir = await Directory.systemTemp.createTemp('vexo-confirmed');
      addTearDown(() => dir.delete(recursive: true));
      final api = MockCdApi((_, path, __, ___) => const CdReply(200, {}));
      final f = CdTestBinding(api);
      addTearDown(f.dispose);
      final store = ComposeDraftStore(
        accountId: '7',
        directory: () => Future.value(dir),
      );
      final c = ComposeController(binding: f.binding, store: store);
      addTearDown(c.dispose);
      await c.restore();
      c.setText('确认但无实体');
      expect(await c.publish(), isNull);
      expect((await store.read()).accepted, true);
      final resumed = ComposeController(binding: f.binding, store: store);
      addTearDown(resumed.dispose);
      await resumed.restore();
      expect(resumed.valid, false);
      final before = api.calls.length;
      expect(await resumed.publish(), isNull);
      expect(api.calls.length, before);
      await resumed.discardConfirmed();
      expect((await store.read()).accepted, false);
    },
  );
  test('story contract does not clear ordinary draft', () async {
    final dir = await Directory.systemTemp.createTemp('vexo-story');
    addTearDown(() => dir.delete(recursive: true));
    final api = MockCdApi((_, path, __, body) {
      if (path == '/api/content/check') return const CdReply(200, {});
      expect(body!['kind'], 'story');
      expect(body['mood'], '__nova_story__');
      expect(body['audience'], 'public');
      return CdReply(200, {'post': mockPost('story_1')});
    });
    final fixture = CdTestBinding(api);
    addTearDown(fixture.dispose);
    final store = ComposeDraftStore(
      accountId: '7',
      directory: () => Future.value(dir),
    );
    await store.write(ComposeDraft(text: 'ordinary'));
    final c = ComposeController(
      binding: fixture.binding,
      store: store,
      story: true,
    );
    addTearDown(c.dispose);
    await c.restore();
    c.setText('日常');
    expect(await c.publish(), isNotNull);
    expect((await store.read()).text, 'ordinary');
  });
}
