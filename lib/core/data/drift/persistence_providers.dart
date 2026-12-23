import 'package:drift/drift.dart' show GeneratedDatabase;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import '../../../features/announcements/state/announcement_controller.dart';
import '../../../features/auth/session.dart';
import '../../../features/chat/data/e2ee_engine.dart';
import '../../../features/chat/data/stage5/integration/host_events.dart';
import '../../../features/chat/data/stage5/integration/device_directory.dart';
import '../../../features/chat/data/stage5/integration/database.dart';
import '../../../features/chat/data/stage5/integration/providers.dart';
import '../../../features/chat/data/stage5/integration/runtime.dart';
import '../../../features/chat/data/stage5/private_wire.dart';
import '../../../features/chat/data/stage5/legacy_sse_projection.dart';
import '../../../features/chat/data/stage5/juggle_mobile_sdk_port.dart';
import '../../../features/chat/state/chat_controller.dart';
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

final class _SessionDatabase implements Stage5DatabaseOwner {
  final DriftAppDatabase db;
  _SessionDatabase(this.db);
  @override
  Future<T> withStage5Database<T>(
    String id,
    Future<T> Function(GeneratedDatabase) action,
  ) => db.withActiveStage5Database(id, action);
}

List<Override> stage5ProductionOverrides({Stage5Services? services}) => [
  ...productionPersistenceOverrides(),
  stage5AccountIdProvider.overrideWith((ref) {
    final session = ref.watch(sessionProvider);
    final id = session.user?['id']?.toString();
    if (session.phase != SessionPhase.signedIn ||
        id == null ||
        id.isEmpty ||
        const {'preview', 'signed-out', '_device'}.contains(id)) {
      return null;
    }
    return id;
  }),
  stage5OwnerProvider.overrideWith(
    (ref) => _SessionDatabase(ref.watch(driftAppDatabaseProvider)),
  ),
  stage5EventFactoriesProvider.overrideWithValue(hostEvents),
  stage5ServicesProvider.overrideWith(
    (ref) => Stage5Services(
      flags:
          services?.flags ??
          const Stage5Flags(
            olm: true,
            send: true,
            sse: true,
            privateContractVerified: true,
            private: PrivateFeatureFlags(
              messageRequests: true,
              messageRequestContractVerified: true,
              encryptedForwards: true,
              encryptedAttachments: true,
            ),
          ),
      token: services?.token,
      keyId: services?.keyId,
      attachmentPaths:
          services?.attachmentPaths ??
          (
            upload: '/api/e2ee/attachments/upload',
            download: '/api/e2ee/attachments/download',
          ),
      mobileContractVerified: services?.mobileContractVerified ?? false,
      mobileCredentials:
          services?.mobileCredentials ?? MobileJimCredentials.fromHost,
      directConversationId:
          services?.directConversationId ??
          (peer) {
            if (peer.isEmpty) return null;
            final matches = ref
                .read(chatControllerProvider)
                .conversations
                .where((c) => c.isE2ee && c.peerId == peer);
            return matches.length == 1 ? matches.single.id : null;
          },
      push: services?.push,
      secure:
          services?.secure ??
          const FlutterSecureStorage(
            aOptions: AndroidOptions(encryptedSharedPreferences: true),
            iOptions: IOSOptions(
              accessibility: KeychainAccessibility.unlocked_this_device,
            ),
          ),
      readToken:
          services?.readToken ??
          (account) => ref.read(stage5AccountIdProvider) == account
              ? ref.read(sessionProvider.notifier).bearer
              : null,
      directory:
          services?.directory ??
          (account, peer) async {
            if (ref.read(stage5AccountIdProvider) != account) {
              throw const E2eeException('ACCOUNT_CLOSED');
            }
            final directory = ref.read(deviceDirectoryProvider);
            if (directory == null || directory.account != account) {
              throw const E2eeException('ACCOUNT_CLOSED');
            }
            return directory.freshPeer(peer);
          },
      classify:
          services?.classify ??
          (cid) {
            final c = ref.read(chatControllerProvider).conversationById(cid);
            if (c?.isGroup == true) return ConversationPrivacy.nonPrivate;
            if (c?.isE2ee == true) return ConversationPrivacy.private;
            return ConversationPrivacy.unknown;
          },
    ),
  ),
  e2eeEngineProvider.overrideWith((ref) {
    final account = ref.watch(stage5AccountProvider);
    if (account == null || !account.config.flags.olm) {
      return const UnavailableE2eeEngine();
    }
    return account.engine;
  }),
  beforeLogoutProvider.overrideWith(
    (ref) => () async {
      final id = ref.read(stage5AccountIdProvider);
      if (id == null) return;
      final db = ref.read(driftAppDatabaseProvider);
      ref.read(deviceDirectoryProvider)?.close();
      try {
        await stopStage5BeforeLogout(ref);
      } finally {
        await db.endStage5Session(id);
      }
    },
  ),
];
