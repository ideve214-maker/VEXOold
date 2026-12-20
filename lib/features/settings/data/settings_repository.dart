import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';

/// 本机偏好存储，按账号隔离（旧版 nova_skin_u_id 同语义）。
/// TODO 持久化实现待本地存储插件定版，本批给接口与内存实现。
abstract interface class SettingsLocalStore {
  Future<Map<String, dynamic>?> read(String accountId);
  Future<void> write(String accountId, Map<String, dynamic> json);
}

class InMemorySettingsLocalStore implements SettingsLocalStore {
  final Map<String, Map<String, dynamic>> _byAccount = {};
  @override
  Future<Map<String, dynamic>?> read(String accountId) async =>
      _byAccount[accountId];
  @override
  Future<void> write(String accountId, Map<String, dynamic> json) async {
    _byAccount[accountId] = Map.of(json);
  }
}

abstract interface class SettingsRepository {
  /// 唯一已证实的服务器偏好同步：POST /api/me/prefs {skin}。
  Future<void> syncSkin(String skin);
}

class HttpSettingsRepository implements SettingsRepository {
  HttpSettingsRepository(this._client);
  final AuthenticatedClient _client;

  @override
  Future<void> syncSkin(String skin) async {
    final reply = await _client.post('/api/me/prefs', body: {'skin': skin});
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
  }
}

final settingsLocalStoreProvider = Provider<SettingsLocalStore>(
  (ref) => InMemorySettingsLocalStore(),
);

final settingsRepositoryProvider = Provider<SettingsRepository>(
  (ref) => HttpSettingsRepository(ref.watch(authenticatedClientProvider)),
);
