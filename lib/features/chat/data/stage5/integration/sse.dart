import 'dart:async';
import 'dart:typed_data';
import 'package:dio/dio.dart';

/// The application-specific SseConnection constructor is bound by the host.
typedef StreamResponse<T> =
    T Function(
      int status,
      Stream<Uint8List> bytes,
      Future<void> Function() close,
      Map<String, List<String>> headers,
    );

final class DioEventSource<T> {
  final StreamResponse<T> wrap;
  final bool Function() active;
  final Dio _dio = Dio(
    BaseOptions(
      baseUrl: 'https://47.239.0.90',
      followRedirects: false,
      maxRedirects: 0,
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: Duration.zero,
      responseType: ResponseType.stream,
      validateStatus: (_) => true,
    ),
  );
  CancelToken? _token;
  bool _closed = false;
  DioEventSource(this.wrap, this.active, {HttpClientAdapter? testAdapter}) {
    if (testAdapter != null) _dio.httpClientAdapter = testAdapter;
  }
  Future<T> call(String path, Map<String, String> supplied) async {
    if (_closed || !active()) throw StateError('SSE_CLOSED');
    if (path != '/api/events') throw StateError('SSE_PATH_REJECTED');
    final h = {for (final e in supplied.entries) e.key.toLowerCase(): e.value};
    final auth = h['authorization'], cursor = h['last-event-id'];
    if (auth == null ||
        !RegExp(r'^Bearer [^\s\x00-\x1f\x7f]+$').hasMatch(auth) ||
        (cursor != null &&
            (cursor.length > 2048 ||
                cursor.contains(RegExp(r'[\x00-\x1f\x7f]'))))) {
      throw StateError('SSE_HEADERS_REJECTED');
    }
    _token?.cancel();
    final token = CancelToken();
    _token = token;
    Future<void> cancel() async {
      if (!token.isCancelled) token.cancel();
    }

    try {
      final res = await _dio.get<ResponseBody>(
        '/api/events',
        cancelToken: token,
        options: Options(
          headers: {
            'Authorization': auth,
            'Accept': 'text/event-stream',
            'Cache-Control': 'no-cache',
            if (cursor != null && cursor.isNotEmpty) 'Last-Event-ID': cursor,
          },
        ),
      );
      if (_closed || token.isCancelled || !active()) {
        throw StateError('SSE_CLOSED');
      }
      final status = res.statusCode ?? 0;
      if (status != 200) {
        await cancel();
        return wrap(
          status,
          const Stream<Uint8List>.empty(),
          cancel,
          res.headers.map,
        );
      }
      if (res.data == null ||
          res.headers
                  .value('content-type')
                  ?.split(';')
                  .first
                  .trim()
                  .toLowerCase() !=
              'text/event-stream') {
        throw StateError('SSE_CONTENT_TYPE');
      }
      Stream<Uint8List> chunks() async* {
        try {
          await for (final data in res.data!.stream) {
            if (_closed || token.isCancelled || !active()) break;
            yield data;
          }
        } catch (_) {
          if (!token.isCancelled && active()) {
            throw StateError('SSE_DISCONNECTED');
          }
        } finally {
          await cancel();
        }
      }

      return wrap(status, chunks(), cancel, res.headers.map);
    } catch (_) {
      await cancel();
      throw StateError('SSE_TRANSPORT_FAILED');
    }
  }

  void close() {
    _closed = true;
    _token?.cancel();
    _dio.close(force: true);
  }
}
