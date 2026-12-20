import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import 'auth_extension_dto.dart';

/// 注册结果：成功带 user+token（API清单：返回 user,token）；
/// 失败带事实化文案与可选建议邮箱（error.suggest，12_auth.js 实读）。
class RegisterResult {
  const RegisterResult._({this.user, this.token, this.message, this.suggest});
  factory RegisterResult.success(Map<String, dynamic> user, String token) =>
      RegisterResult._(user: user, token: token);
  factory RegisterResult.failure(String message, {String? suggest}) =>
      RegisterResult._(message: message, suggest: suggest);
  final Map<String, dynamic>? user;
  final String? token;
  final String? message;
  final String? suggest;
  bool get ok => token != null && user != null;
}

abstract interface class AuthExtensionRepository {
  Future<RegisterResult> register(RegisterInput input);
  Future<AppStatus?> fetchAppStatus();
  Future<HealthStatus> fetchHealth();
}

/// 无鉴权接口走 ApiClient（不带 bearer；token 永不进 URL）。
class HttpAuthExtensionRepository implements AuthExtensionRepository {
  HttpAuthExtensionRepository(this._api);
  final ApiClient _api;

  @override
  Future<RegisterResult> register(RegisterInput input) async {
    final ApiReply reply;
    try {
      reply = await _api.request('POST', '/api/auth/register', body: {
        'username': input.trimmedUsername,
        'email': input.trimmedEmail,
        'password': input.password,
        'agree': true,
      });
    } on ApiFailure {
      return RegisterResult.failure('网络不太好，请稍后再试');
    }
    final token = reply.json['token'];
    final user = reply.json['user'];
    if (reply.ok && token is String && token.isNotEmpty && user is Map) {
      return RegisterResult.success(
        Map<String, dynamic>.from(user),
        token,
      );
    }
    final error = reply.json['error'];
    final suggest =
        error is Map && error['suggest'] is String && (error['suggest'] as String).isNotEmpty
            ? error['suggest'] as String
            : null;
    if (suggest != null) {
      return RegisterResult.failure('邮箱格式不正确', suggest: suggest);
    }
    final raw = error is Map ? error['message'] : null;
    final technical = raw is! String ||
        raw.trim().isEmpty ||
        RegExp(r'^[A-Z][A-Z0-9_]{2,}$').hasMatch(raw.trim());
    return RegisterResult.failure(technical ? '注册失败' : raw);
  }

  @override
  Future<AppStatus?> fetchAppStatus() async {
    try {
      final reply = await _api.request('GET', '/api/app/status');
      if (!reply.ok) return null;
      return AppStatus.fromJson(reply.json);
    } on ApiFailure {
      return null;
    }
  }

  @override
  Future<HealthStatus> fetchHealth() async {
    try {
      final reply = await _api.request('GET', '/api/health');
      return HealthStatus(reachable: reply.ok, raw: reply.json);
    } on ApiFailure {
      return const HealthStatus(reachable: false);
    }
  }
}

final authExtensionRepositoryProvider = Provider<AuthExtensionRepository>(
  (ref) => HttpAuthExtensionRepository(ref.watch(apiClientProvider)),
);
