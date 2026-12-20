import 'dart:convert';
import 'package:dio/dio.dart';
import 'olm_bridge.dart';

abstract interface class CiphertextTransport {
  Future<JsonMap> post(String path, JsonMap body);
}

/// Isolated transport: no logging interceptor, bearer header only, no redirects,
/// no HTTP, no certificate bypass. Never pass any decoded chat payload here.
final class VexoCiphertextTransport implements CiphertextTransport {
  static const origin = 'https://47.239.0.90';
  final Future<String> Function() accessToken;
  final Dio _dio = Dio(
    BaseOptions(
      baseUrl: origin,
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 30),
      sendTimeout: const Duration(seconds: 30),
      followRedirects: false,
      maxRedirects: 0,
      responseType: ResponseType.json,
    ),
  );
  VexoCiphertextTransport(this.accessToken);
  @override
  Future<JsonMap> post(String path, JsonMap body) async {
    if (!RegExp(r'^/api/[A-Za-z0-9/_-]+$').hasMatch(path) ||
        path.contains('//')) {
      throw const OlmFailure('INVALID_API_PATH');
    }
    final token = await accessToken();
    if (token.isEmpty || token.contains(RegExp(r'[\r\n]'))) {
      throw const OlmFailure('AUTH_REQUIRED');
    }
    try {
      final response = await _dio.post<Object?>(
        path,
        data: jsonEncode(body),
        options: Options(
          headers: {
            'Authorization': 'Bearer $token',
            'Content-Type': 'application/json',
          },
        ),
      );
      if ((response.statusCode ?? 0) < 200 ||
          (response.statusCode ?? 0) >= 300) {
        throw const OlmFailure('CIPHERTEXT_REQUEST_FAILED');
      }
      return asMap(response.data);
    } catch (_) {
      // DioException can include authorization headers/body. Never rethrow it.
      throw const OlmFailure('CIPHERTEXT_REQUEST_FAILED');
    }
  }

  void close() => _dio.close(force: true);
}
