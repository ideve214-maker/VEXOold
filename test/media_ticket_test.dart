import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:client/core/cd/cd_api.dart';
import 'package:client/core/media/media_repository.dart';
import 'package:flutter_test/flutter_test.dart';
import 'support/cd_fixture.dart';

class RecordingAdapter implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  final bodies = <List<int>>[];
  int status = 200;
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? stream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    bodies.add(
      stream == null ? [] : await stream.expand((bytes) => bytes).toList(),
    );
    return ResponseBody.fromString(
      status == 200 ? '{"media":{"id":"m_1","kind":"image"}}' : '{}',
      status,
      headers: {
        Headers.contentTypeHeader: ['application/json'],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void main() {
  test(
    'Dio adapter raw upload and bearer separation; reject redirects',
    () async {
      final account = Dio(), media = Dio();
      final aa = RecordingAdapter(), ma = RecordingAdapter();
      account.httpClientAdapter = aa;
      media.httpClientAdapter = ma;
      final api = DioCdApi(
        accountId: '7',
        bearer: () => 'login-secret',
        isCurrent: () => true,
        dio: account,
        mediaDio: media,
      );
      addTearDown(() {
        api.dispose();
        account.close(force: true);
      });
      final bytes = Uint8List.fromList([0, 255, 7]);
      await api.upload(bytes, 'image/png', '测试.png');
      expect(aa.bodies.single, bytes);
      final req = aa.requests.single;
      expect(
        req.headers.entries
            .singleWhere((e) => e.key.toLowerCase() == 'authorization')
            .value,
        'Bearer login-secret',
      );
      expect(req.headers['X-File-Name'], Uri.encodeComponent('测试.png'));
      expect(req.uri.scheme, 'https');
      expect(req.uri.query, isEmpty);
      expect(req.followRedirects, false);
      await api.download(
        Uri.parse('$cdOrigin/api/media/m_1/file?ticket=media-only'),
      );
      expect(
        ma.requests.single.headers.keys.any(
          (k) => k.toLowerCase() == 'authorization',
        ),
        false,
      );
      expect(ma.requests.single.followRedirects, false);
      await expectLater(
        api.download(
          Uri.parse('$cdOrigin/api/media/m_1/file?ticket=login-secret'),
        ),
        throwsFormatException,
      );
      ma.status = 302;
      await expectLater(
        api.download(
          Uri.parse('$cdOrigin/api/media/m_1/file?ticket=media-only'),
        ),
        throwsA(isA<CdFailure>()),
      );
      expect(ma.requests, hasLength(2));
    },
  );
  test(
    'ticket coalesces; 403 renews once; bytes cache uses identity',
    () async {
      var tickets = 0;
      final api = MockCdApi((method, path, query, body) {
        expect(method, 'POST');
        expect(path, '/api/media/m_1/ticket');
        expect(body, {});
        return CdReply(200, {
          'ticket': 'test-ticket-${++tickets}',
          'expiresAt': 500000,
        });
      });
      var downloads = 0;
      api.downloadHandler = (uri) {
        expect(uri.scheme, 'https');
        expect(uri.path, '/api/media/m_1/preview');
        if (++downloads == 1) throw const CdFailure(403);
        return Uint8List.fromList([1, 2]);
      };
      final repo = MediaRepository(api, now: () => 1000);
      const media = MediaRef(id: 'm_1', kind: 'video');
      final values = await Future.wait([
        repo.bytes(media, preview: true),
        repo.bytes(media, preview: true),
      ]);
      expect(values.first, [1, 2]);
      expect(tickets, 2);
      expect(downloads, 2);
      await repo.bytes(media, preview: true);
      expect(downloads, 2);
      repo.dispose();
    },
  );
  test('HTTP, login credentials and stale account rejected', () async {
    final api = MockCdApi((_, __, ___, ____) => throw StateError('no request'));
    final repo = MediaRepository(api);
    await expectLater(
      repo.uri(const MediaRef(url: 'http://example.com/x.png', kind: 'image')),
      throwsFormatException,
    );
    await expectLater(
      repo.uri(
        const MediaRef(
          url: 'https://example.com/x.png?token=secret',
          kind: 'image',
        ),
      ),
      throwsFormatException,
    );
    api.active = false;
    await expectLater(
      repo.bytes(const MediaRef(id: 'abc', kind: 'image')),
      throwsA(isA<CdFailure>()),
    );
  });
  test('raw byte upload and server id/kind only', () async {
    final api = MockCdApi((_, __, ___, ____) => throw StateError('no JSON'));
    final repo = MediaRepository(api);
    final bytes = Uint8List.fromList([1, 2, 3]);
    final result = await repo.uploadBytes(bytes, 'x.png', mime: 'image/png');
    expect(api.uploads.single.bytes, bytes);
    expect(api.uploads.single.mime, 'image/png');
    expect(result.toWire(), {'id': 'm_1', 'kind': 'image'});
  });
}
