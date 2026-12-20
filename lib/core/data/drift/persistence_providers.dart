import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../../features/announcements/state/announcement_controller.dart';
import '../../../features/chat/data/e2ee_engine.dart';
import '../../../features/settings/data/settings_repository.dart';
import '../app_database.dart';
import 'db_key_store.dart';
import 'drift_app_database.dart';

/// 生产组合根：Drift + SQLCipher 持久化。
/// 预览/测试仍可用内存实现（各 provider 默认值），main 里 override 本组。
final driftAppDatabaseProvider = Provider<DriftAppDatabase>((ref) {
  final db = DriftAppDatabase(
    keyStore: SecureDbKeyStore(
      const FlutterSecureStorage(
        aOptions: AndroidOptions(encryptedSharedPreferences: true),
        iOptions: IOSOptions(
          accessibility: KeychainAccessibility.unlocked_this_device,
        ),
      ),
    ),
  );
  ref.onDispose(db.closeAll);
  return db;
});

/// 公告已读是本机级（旧版 localStorage nova-ann-seen 不分账号），
/// 用独立的本机库文件，与账号库隔离。
const deviceLocalAccountId = '_device';

class DriftSettingsLocalStore implements SettingsLocalStore {
  DriftSettingsLocalStore(this._db);
  final DriftAppDatabase _db;
  static const _key = 'settings';

  @override
  Future<Map<String, dynamic>?> read(String accountId) =>
      _db.getPreference(accountId, _key);

  @override
  Future<void> write(String accountId, Map<String, dynamic> json) =>
      _db.putPreference(accountId, _key, json);
}

class DriftAnnouncementSeenStore implements AnnouncementSeenStore {
  DriftAnnouncementSeenStore(this._db);
  final DriftAppDatabase _db;

  @override
  Future<String> read() => _db.announcementSeen(deviceLocalAccountId);

  @override
  Future<void> write(String version) =>
      _db.setAnnouncementSeen(deviceLocalAccountId, version);
}

/// main() 的 ProviderScope overrides：生产注入持久化实现。
List<Override> productionPersistenceOverrides() => [
  appDatabaseProvider.overrideWith(
    (ref) => ref.watch(driftAppDatabaseProvider),
  ),
  encryptedHistoryStoreProvider.overrideWith(
    (ref) => ref.watch(driftAppDatabaseProvider),
  ),
  settingsLocalStoreProvider.overrideWith(
    (ref) => DriftSettingsLocalStore(ref.watch(driftAppDatabaseProvider)),
  ),
  announcementSeenStoreProvider.overrideWith(
    (ref) => DriftAnnouncementSeenStore(ref.watch(driftAppDatabaseProvider)),
  ),
];
