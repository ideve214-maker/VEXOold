import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

const apiOrigin = 'https://47.239.0.90';

class ApiFailure implements Exception {
  const ApiFailure(this.status, this.code);
  final int status;
  final String code;
}

class ApiReply {
  const ApiReply(this.status, this.json);
  final int status;
  final Map<String, dynamic> json;

  bool get ok => status == 200;
  String? get errorCode {
    final error = json['error'];
    return error is Map && error['code'] is String ? error['code'] as String : null;
  }
}

class ApiClient {
  ApiClient(this._dio);
  final Dio _dio;

  // Only canonical, relative user API routes; query values are encoded by Dio.
  static Uri validatePath(String path, Map<String, Object?> query) {
    if (!path.startsWith('/api/') || path.contains('?') ||
        path.contains('#') || path.contains('\\') || path.contains('%') ||
        path.contains('//') || path.split('/').any((s) => s == '..' || s == '.') ||
        path == '/api/admin' || path.startsWith('/api/admin/')) {
      throw ArgumentError('Invalid user API path');
    }
    const denied = {
      'token', 'access_token', 'refresh_token', 'authorization', 'password',
      'accessToken', 'refreshToken',
    };
    if (query.keys.any((k) => denied.any((d) => d.toLowerCase() == k.toLowerCase()))) {
      throw ArgumentError('Credentials must not be in the URL');
    }
    return Uri.parse(apiOrigin).resolve(path);
  }

  Future<ApiReply> request(
    String method,
    String path, {
    Map<String, Object?> query = const {},
    Object? body,
    String? bearer,
    CancelToken? cancel,
  }) async {
    final uri = validatePath(path, query);
    try {
      final response = await _dio.requestUri<Object?>(
        uri.replace(queryParameters: query.isEmpty
            ? null
            : query.map((k, v) => MapEntry(k, v?.toString() ?? ''))),
        data: body,
        cancelToken: cancel,
        options: Options(
          method: method,
          headers: <String, Object>{
            if (bearer != null && bearer.isNotEmpty) 'Authorization': 'Bearer $bearer',
            'Accept': 'application/json',
          },
          contentType: Headers.jsonContentType,
          followRedirects: false,
          validateStatus: (status) => status != null,
          responseType: ResponseType.json,
        ),
      );
      final data = response.data;
      return ApiReply(response.statusCode ?? 0,
          data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{});
    } on DioException catch (e) {
      // Do not log e: requestOptions can contain credentials and bodies.
      throw ApiFailure(e.response?.statusCode ?? 0,
          e.type == DioExceptionType.cancel ? 'CANCELLED' : 'NETWORK');
    }
  }
}

final apiClientProvider = Provider<ApiClient>((ref) {
  final dio = Dio(BaseOptions(
    baseUrl: apiOrigin,
    connectTimeout: const Duration(seconds: 15),
    sendTimeout: const Duration(seconds: 15),
    receiveTimeout: const Duration(seconds: 15),
    followRedirects: false,
  ));
  ref.onDispose(() => dio.close(force: true));
  return ApiClient(dio);
});
