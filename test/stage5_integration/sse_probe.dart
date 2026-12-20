import 'dart:io';
import 'dart:typed_data';
import 'dart:convert';
import 'package:dio/dio.dart';
import 'package:client/features/chat/data/stage5/integration/sse.dart';

class SyntheticHttp implements HttpClientAdapter {
  int status = 200, requests = 0;
  String type = 'text/event-stream; charset=utf-8';
  RequestOptions? last;
  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    last = options;
    requests++;
    return ResponseBody.fromString(
      'id: 17\nevent: conversation.message\ndata: {}\n\n',
      status,
      headers: {
        Headers.contentTypeHeader: [type],
      },
    );
  }

  @override
  void close({bool force = false}) {}
}

void verify(bool ok) {
  if (!ok) throw StateError('SSE_ASSERT');
}

Future<void> blocked(Future<Object?> Function() f) async {
  try {
    await f();
  } catch (_) {
    return;
  }
  throw StateError('SSE_SHOULD_BLOCK');
}

Future<void> runSseProbe() async {
  final http = SyntheticHttp();
  var active = true;
  final source = DioEventSource<(int, Stream<Uint8List>)>(
    (s, b, _, __) => (s, b),
    () => active,
    testAdapter: http,
  );
  const headers = {
    'Authorization': 'Bearer synthetic',
    'Last-Event-ID': '16',
    'Cookie': 'must-not-pass',
  };
  final response = await source.call('/api/events', headers);
  final opts = http.last!;
  verify(
    opts.method == 'GET' &&
        opts.uri.toString() == 'https://47.239.0.90/api/events' &&
        !opts.followRedirects &&
        opts.headers['Authorization'] == 'Bearer synthetic' &&
        opts.headers['Accept'] == 'text/event-stream' &&
        opts.headers['Last-Event-ID'] == '16' &&
        !opts.headers.containsKey('Cookie'),
  );
  verify(
    response.$1 == 200 &&
        (await utf8.decoder.bind(response.$2).join()).contains('id: 17'),
  );
  for (final code in [401, 403, 429, 302, 503]) {
    http.status = code;
    final r = await source.call('/api/events', headers);
    verify(r.$1 == code && await r.$2.isEmpty);
  }
  http.status = 200;
  http.type = 'text/html';
  await blocked(() => source.call('/api/events', headers));
  final before = http.requests;
  await blocked(() => source.call('/api/events?token=bad', headers));
  await blocked(() => source.call('/api/events', {}));
  await blocked(
    () => source.call('/api/events', {...headers, 'Last-Event-ID': 'a\nb'}),
  );
  active = false;
  await blocked(() => source.call('/api/events', headers));
  source.close();
  verify(before == http.requests);
  stdout.writeln(
    'PASS Dio fake HTTP adapter: stream, headers, statuses, redirect refusal, MIME, logout, no network',
  );
}

Future<void> main() => runSseProbe();
