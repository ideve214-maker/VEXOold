import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_client.dart';

final authRepositoryProvider = Provider<AuthRepository>(
  (ref) => AuthRepository(ref.watch(apiClientProvider)),
);

/// SessionController alone owns the bearer and secure storage.
class AuthRepository {
  final ApiClient _client;
  const AuthRepository(this._client);
  Future<ApiReply> me(String token) =>
      _client.request('GET', '/api/me', bearer: token);
  Future<ApiReply> login(String account, String password) => _client.request(
    'POST',
    '/api/auth/login',
    body: {'account': account.trim(), 'password': password},
  );
  Future<ApiReply> logout(String token) =>
      _client.request('POST', '/api/auth/logout', body: {}, bearer: token);
}
