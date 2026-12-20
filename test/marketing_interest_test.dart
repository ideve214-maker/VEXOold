import 'dart:io';
import 'package:client/core/cd/cd_api.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/feed/presentation/story_strip.dart';
import 'package:client/features/weather/data/weather_repository.dart';
import 'package:client/features/feed/presentation/ad_card.dart';
import 'package:client/features/interest/data/interest_repository.dart';
import 'package:client/features/interest/state/interest_controller.dart';
import 'package:flutter_test/flutter_test.dart';
import 'support/cd_fixture.dart';

void main() {
  test('story kinds, exact 24h boundary, seen regrouping and own first', () {
    final now = DateTime(2026, 12, 20, 12);
    PostDto make(String id, String author, int hours, Json fields) =>
        PostDto.fromJson({
          ...mockPost(id, author: author),
          'createdAt': now
              .subtract(Duration(hours: hours))
              .millisecondsSinceEpoch,
          ...fields,
        });
    final groups = groupStories(
      [
        make('expired', '9', 24, {'kind': 'story'}),
        make('normal', '9', 0, {}),
        make('mine', '7', 2, {'mood': '__nova_story__'}),
        make('unseen', '9', 1, {'kind': 'story'}),
        make('seen', '8', 0, {'kind': 'story'}),
      ],
      {'seen'},
      '7',
      now: now,
    );
    expect(groups.map((g) => g.author), ['7', '9', '8']);
    expect(groups.expand((g) => g.posts).map((p) => p.id), [
      'mine',
      'unseen',
      'seen',
    ]);
    expect(groups.last.seen, true);
  });
  test(
    'weather once per account/day and no invented offline payload',
    () async {
      final dir = await Directory.systemTemp.createTemp('vexo-weather');
      addTearDown(() => dir.delete(recursive: true));
      final api = MockCdApi((method, path, q, body) {
        expect(path, '/api/weather');
        expect(method, 'GET');
        return const CdReply(200, {'configured': true});
      });
      final now = DateTime(2026, 12, 20);
      final repo = WeatherRepository(
        api,
        directory: () => Future.value(dir),
        now: () => now,
      );
      await repo.load();
      expect(repo.shown, true);
      final reopened = WeatherRepository(
        api,
        directory: () => Future.value(dir),
        now: () => now,
      );
      await reopened.load();
      expect(api.calls, hasLength(1));
      final offline = MockCdApi((_, __, ___, ____) => const CdReply(503, {}))
        ..accountId = '8';
      final offRepo = WeatherRepository(
        offline,
        directory: () => Future.value(dir),
        now: () => now,
      );
      expect(await offRepo.load(), isNull);
      expect(offRepo.shown, false);
    },
  );
  testWidgets('ad impression requires 1s and is deduped per generation/slot', (
    tester,
  ) async {
    final api = MockCdApi((_, path, __, ___) {
      expect(path, '/api/marketing/ads/ad_1/impression');
      return const CdReply(200, {});
    });
    final tracker = AdTracker(api);
    tracker.visible('1:0:ad_1', 'ad_1', true);
    await tester.pump(const Duration(milliseconds: 999));
    expect(api.calls, isEmpty);
    tracker.visible('1:0:ad_1', 'ad_1', false);
    await tester.pump(const Duration(seconds: 2));
    expect(api.calls, isEmpty);
    tracker.visible('1:0:ad_1', 'ad_1', true);
    await tester.pump(const Duration(seconds: 1));
    expect(api.calls, hasLength(1));
    tracker.visible('1:0:ad_1', 'ad_1', true);
    await tester.pump(const Duration(seconds: 2));
    expect(api.calls, hasLength(1));
    tracker.visible('2:0:ad_1', 'ad_1', true);
    await tester.pump(const Duration(seconds: 1));
    expect(api.calls, hasLength(2));
    tracker.dispose();
  });
  test('not interested only changes membership on server success', () async {
    var calls = 0;
    final api = MockCdApi((method, path, query, body) {
      expect(path, '/api/feed/not-interested');
      expect(body, {'postId': 'po_1', 'reason': 'post'});
      return ++calls == 1
          ? const CdReply(500, {})
          : const CdReply(200, {
              'ok': true,
              'interests': {
                'like': [],
                'dislike': [],
                'hiddenSources': [],
                'onboarded': true,
              },
            });
    });
    final fixture = CdTestBinding(api);
    addTearDown(fixture.dispose);
    final c = InterestController(fixture.binding);
    addTearDown(c.dispose);
    expect(await c.hide('po_1', InterestReason.post), false);
    expect(fixture.hidden, isEmpty);
    expect(await c.hide('po_1', InterestReason.post), true);
    expect(fixture.hidden, ['po_1:post']);
  });
  test('404 preferences disables feature, no guessed endpoints', () async {
    final api = MockCdApi((_, path, __, ___) {
      expect(path, '/api/me/interests');
      return const CdReply(404, {});
    });
    final repo = InterestRepository(api);
    expect(await repo.load(), isNull);
    expect(repo.supported, false);
    expect(await repo.load(), isNull);
    expect(api.calls, hasLength(1));
  });
}
