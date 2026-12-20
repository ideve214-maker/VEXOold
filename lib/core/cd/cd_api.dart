import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';

const cdOrigin = 'https://47.239.0.90';
typedef Json = Map<String, dynamic>;

class CdReply {
  const CdReply(this.status, this.json);
  final int status;
  final Json json;
  Json requireOk() {
    if (status != 200) throw CdFailure(status);
    return json;
  }
}

class CdFailure implements Exception {
  const CdFailure(this.status, [this.message = '请求失败']);
  final int status;
  final String message;
  @override
  String toString() => message;
}

Json object(Object? value, String field) {
  if (value is Map<String, dynamic>) return value;
  throw FormatException(field);
}

String? idOf(Object? value) => value is String && value.isNotEmpty
    ? value
    : value is num && value.isFinite
    ? value.toString()
    : null;
String str(Object? value) => value is String ? value : '';
int? integer(Object? value) =>
    value is num && value.isFinite ? value.toInt() : null;

/// Implement using the A/B authenticated transport when integrating.
/// Upload takes raw bytes, not multipart. No authorization is forwarded to
/// ticket/external media requests; only verified HTTPS URLs are accepted.
abstract interface class CdApi {
  String get accountId;
  bool get active;
  Future<CdReply> json(
    String method,
    String path, {
    Map<String, Object?> query = const {},
    Json? body,
    bool authenticated = true,
  });
  Future<CdReply> upload(Uint8List bytes, String mime, String name);
  Future<Uint8List> download(Uri uri);
}

/// Optional implementation for the existing stage1 session. One instance
/// per account/generation. The caller supplies the current bearer and epoch.
class DioCdApi implements CdApi {
  DioCdApi({
    required this.accountId,
    required String? Function() bearer,
    required bool Function() isCurrent,
    required Dio dio,
    Dio? mediaDio,
    Future<void> Function()? onUnauthorized,
  }) : _bearer = bearer,
       _current = isCurrent,
       _dio = dio,
       _mediaDio =
           mediaDio ??
           Dio(BaseOptions(connectTimeout: const Duration(seconds: 12))),
       _unauthorized = onUnauthorized;
  @override
  final String accountId;
  final String? Function() _bearer;
  final bool Function() _current;
  final Dio _dio;
  final Dio _mediaDio;
  final Future<void> Function()? _unauthorized;
  final _cancel = CancelToken();
  @override
  bool get active => !_cancel.isCancelled && _current();
  void dispose() {
    _cancel.cancel();
    _mediaDio.close(force: true);
  }

  void _check() {
    if (!active) throw const CdFailure(0, '会话已变更');
  }

  static Uri apiUri(String path, Map<String, Object?> query) {
    if (!path.startsWith('/api/') ||
        path.contains('?') ||
        path.contains('#') ||
        path.contains('//') ||
        path.contains('\\')) {
      throw const FormatException('API path');
    }
    final parts = path.substring(1).split('/');
    for (var i = 0; i < parts.length; i++) {
      final part = Uri.decodeComponent(parts[i]);
      if (part.isEmpty ||
          part == '..' ||
          part == '.' ||
          part.contains('/') ||
          part.contains('\\') ||
          part.contains('%') ||
          part.contains('?') ||
          part.contains('#') ||
          RegExp(r'[\x00-\x20\x7f]').hasMatch(part) ||
          (i == 1 && part.toLowerCase() == 'admin')) {
        throw const FormatException('API path');
      }
    }
    if (query.keys.any(
      (key) => const {
        'token',
        'access_token',
        'authorization',
        'refresh_token',
        'password',
        'accesstoken',
        'refreshtoken',
      }.contains(key.toLowerCase()),
    )) {
      throw const FormatException('Credentials in URL');
    }
    return Uri.parse('$cdOrigin$path').replace(
      queryParameters: query.isEmpty
          ? null
          : query.map((k, v) => MapEntry(k, v.toString())),
    );
  }

  Future<CdReply> _send(
    String method,
    Uri uri,
    Object? data, {
    required bool auth,
    String? mime,
    String? fileName,
    int? length,
  }) async {
    _check();
    final token = auth ? _bearer() : null;
    if (auth && (token == null || token.isEmpty)) {
      throw const CdFailure(401, '未登录');
    }
    if (token != null &&
        (uri.queryParameters.values.any((v) => v == token) ||
            uri.pathSegments.any((v) => v == token))) {
      throw const FormatException('Credentials in URL');
    }
    try {
      final response = await _dio.requestUri<String>(
        uri,
        data: data,
        cancelToken: _cancel,
        options: Options(
          method: method,
          followRedirects: false,
          responseType: ResponseType.plain,
          validateStatus: (_) => true,
          sendTimeout: const Duration(seconds: 60),
          receiveTimeout: const Duration(seconds: 15),
          contentType: mime ?? Headers.jsonContentType,
          headers: {
            if (token != null) 'Authorization': 'Bearer $token',
            'Accept': 'application/json',
            if (fileName != null) 'X-File-Name': Uri.encodeComponent(fileName),
            if (length != null) Headers.contentLengthHeader: length,
          },
        ),
      );
      _check();
      final status = response.statusCode ?? 0;
      if (status >= 300 && status < 400) throw const CdFailure(0, '拒绝重定向');
      if (status == 401 && auth) await _unauthorized?.call();
      Json decoded = {};
      try {
        if (response.data?.isNotEmpty == true) {
          decoded = object(jsonDecode(response.data!), 'response');
        }
      } on FormatException {
        if (status == 200) throw const CdFailure(200, "响应数据异常");
      }
      return CdReply(status, decoded);
    } on DioException {
      throw const CdFailure(0, '网络请求失败');
    }
  }

  @override
  Future<CdReply> json(
    String method,
    String path, {
    Map<String, Object?> query = const {},
    Json? body,
    bool authenticated = true,
  }) => _send(method, apiUri(path, query), body, auth: authenticated);

  @override
  Future<CdReply> upload(Uint8List bytes, String mime, String name) => _send(
    'POST',
    apiUri('/api/media', {}),
    Stream<List<int>>.value(bytes),
    auth: true,
    mime: mime,
    fileName: name,
    length: bytes.length,
  );

  @override
  Future<Uint8List> download(Uri uri) async {
    _check();
    if (uri.scheme != 'https' ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.queryParameters.keys.any(
          (k) => const {
            'token',
            'access_token',
            'refresh_token',
            'authorization',
            'password',
            'accesstoken',
            'refreshtoken',
          }.contains(k.toLowerCase()),
        )) {
      throw const FormatException('Unsafe media URL');
    }
    final token = _bearer();
    if (token != null &&
        (uri.queryParameters.values.any((v) => v == token) ||
            uri.pathSegments.any((v) => v == token))) {
      throw const FormatException('Credentials in URL');
    }
    try {
      final r = await _mediaDio.getUri<List<int>>(
        uri,
        cancelToken: _cancel,
        options: Options(
          responseType: ResponseType.bytes,
          followRedirects: false,
          validateStatus: (_) => true,
          headers: const {},
          receiveTimeout: const Duration(seconds: 30),
        ),
      );
      _check();
      if (r.statusCode != 200 || r.data == null) {
        throw CdFailure(r.statusCode ?? 0);
      }
      return Uint8List.fromList(r.data!);
    } on DioException {
      throw const CdFailure(0, '媒体加载失败');
    }
  }
}
