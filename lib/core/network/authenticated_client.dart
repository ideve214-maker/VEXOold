import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../features/auth/session.dart';
import 'api_client.dart';

/// 底层传输签名，与 ApiClient.request 一致；测试用假传输注入，
/// 不访问生产服务器、不用真实 token。
typedef ApiTransport =
    Future<ApiReply> Function(
      String method,
      String path, {
      Map<String, Object?> query,
      Object? body,
      String? bearer,
      CancelToken? cancel,
    });

/// 账号代次变化（登录/退出/换号）后，旧代次的在途响应一律丢弃。
class StaleSessionException implements Exception {
  const StaleSessionException();
  @override
  String toString() => 'StaleSessionException: 账号已切换，旧响应丢弃';
}

/// 会话绑定：bearer 与代次的唯一来源。SessionController 本身不带代次，
/// 由 provider 监听会话身份变化时 bump。
class AuthSessionBinding {
  AuthSessionBinding({required this.bearerOf});

  final String? Function() bearerOf;
  int _generation = 0;
  int get generation => _generation;
  void bump() => _generation++;
}

/// 带登录态的 API 客户端（规格 5.1）。
///
/// - 只走 ApiClient 的相对 /api/ 路径校验，origin 恒为 https://47.239.0.90；
/// - token 只进 Authorization 头，永不进 URL（ApiClient.validatePath 双保险）；
/// - GET 有界重试：网络失败或 503 时最多重试 [maxGetRetries] 次；
///   POST 不重试（无幂等证明，规格 5.4 同原则）；
/// - 401/403/503 不抛异常，以 ApiReply.status 原样返回供上层区分；
///   网络层失败抛 ApiFailure(0, 'NETWORK')，取消抛 ApiFailure(0, 'CANCELLED')；
/// - 请求发出与返回时都核对账号代次，旧代次响应抛 StaleSessionException。
class AuthenticatedClient {
  AuthenticatedClient(
    this._transport,
    this._binding, {
    this.maxGetRetries = 2,
    Future<void> Function(Duration)? sleeper,
  }) : _sleep = sleeper ?? Future.delayed;

  final ApiTransport _transport;
  final AuthSessionBinding _binding;
  final int maxGetRetries;
  final Future<void> Function(Duration) _sleep;

  int get generation => _binding.generation;
  String? get bearer => _binding.bearerOf();

  Future<ApiReply> request(
    String method,
    String path, {
    Map<String, Object?> query = const {},
    Object? body,
    CancelToken? cancel,
    bool requireAuth = true,
  }) async {
    // 先校验路径与 query（拒绝 token 进 URL、管理端路径、跨域等）。
    ApiClient.validatePath(path, query);
    final gen = _binding.generation;
    final token = _binding.bearerOf();
    if (requireAuth && (token == null || token.isEmpty)) {
      throw const ApiFailure(401, 'NO_SESSION');
    }
    final isGet = method.toUpperCase() == 'GET';
    var attempt = 0;
    while (true) {
      try {
        final reply = await _transport(
          method,
          path,
          query: query,
          body: body,
          bearer: token,
          cancel: cancel,
        );
        if (gen != _binding.generation) throw const StaleSessionException();
        if (isGet && reply.status == 503 && attempt < maxGetRetries) {
          attempt++;
          await _sleep(Duration(milliseconds: 300 * attempt));
          if (gen != _binding.generation) {
            throw const StaleSessionException();
          }
          continue;
        }
        return reply;
      } on ApiFailure catch (e) {
        if (gen != _binding.generation) throw const StaleSessionException();
        final retryable = e.code == 'NETWORK';
        if (isGet && retryable && attempt < maxGetRetries) {
          attempt++;
          await _sleep(Duration(milliseconds: 300 * attempt));
          if (gen != _binding.generation) {
            throw const StaleSessionException();
          }
          continue;
        }
        rethrow;
      }
    }
  }

  Future<ApiReply> get(
    String path, {
    Map<String, Object?> query = const {},
    CancelToken? cancel,
  }) => request('GET', path, query: query, cancel: cancel);

  Future<ApiReply> post(
    String path, {
    Object? body = const {},
    CancelToken? cancel,
  }) => request('POST', path, body: body, cancel: cancel);
}

final authSessionBindingProvider = Provider<AuthSessionBinding>((ref) {
  final binding = AuthSessionBinding(
    bearerOf: () => ref.read(sessionProvider.notifier).bearer,
  );
  String identity(SessionSnapshot s) =>
      '${s.phase.name}:${s.user?['id'] ?? ''}';
  ref.listen(sessionProvider, (prev, next) {
    if (prev == null || identity(prev) != identity(next)) binding.bump();
  });
  return binding;
});

final authenticatedClientProvider = Provider<AuthenticatedClient>((ref) {
  final api = ref.watch(apiClientProvider);
  final binding = ref.watch(authSessionBindingProvider);
  return AuthenticatedClient(api.request, binding);
});
