import 'package:drift/drift.dart';

part 'vexo_drift_database.g.dart';

/// 每账号每设备一个独立加密库文件（SQLCipher），表内不再带 accountId，
/// 隔离靠文件 + 独立随机密钥。私聊相关表只存密文 blob，绝不存明文；
/// token 不进本库（只在 flutter_secure_storage）。

class Posts extends Table {
  TextColumn get id => text()();
  TextColumn get json => text()();
  IntColumn get updatedAt => integer()();
  @override
  Set<Column> get primaryKey => {id};
}

class FeedMembers extends Table {
  TextColumn get segment => text()();
  TextColumn get postId => text()();
  IntColumn get position => integer()();
  @override
  Set<Column> get primaryKey => {segment, postId};
}

class FeedCursors extends Table {
  TextColumn get segment => text()();
  TextColumn get cursor => text().nullable()();
  @override
  Set<Column> get primaryKey => {segment};
}

/// 发帖草稿（公开内容草稿，JSON 原样；私聊草稿走 EncryptedDrafts）。
class Drafts extends Table {
  TextColumn get id => text()();
  TextColumn get json => text()();
  IntColumn get updatedAt => integer()();
  @override
  Set<Column> get primaryKey => {id};
}

/// 行为信号队列（FIFO，seq 自增）。
class SignalQueue extends Table {
  IntColumn get seq => integer().autoIncrement()();
  TextColumn get json => text()();
  IntColumn get createdAt => integer()();
}

/// 本机偏好（按 key 存 JSON，如皮肤/设置）。
class PreferenceEntries extends Table {
  TextColumn get key => text()();
  TextColumn get json => text()();
  @override
  Set<Column> get primaryKey => {key};
}

/// 通用 KV（滚动快照等）。
class KvEntries extends Table {
  TextColumn get key => text()();
  TextColumn get json => text()();
  @override
  Set<Column> get primaryKey => {key};
}

/// 已读公告 version（单行，id 恒为 1）。
class AnnouncementSeen extends Table {
  IntColumn get id => integer()();
  TextColumn get version => text()();
  @override
  Set<Column> get primaryKey => {id};
}

/// 天气缓存（单行，id 恒为 1）。
class WeatherCache extends Table {
  IntColumn get id => integer()();
  TextColumn get json => text()();
  IntColumn get fetchedAt => integer()();
  @override
  Set<Column> get primaryKey => {id};
}

/// 私聊加密历史：只存密文 blob（EncryptedHistoryStore 接口）。
class EncryptedHistory extends Table {
  TextColumn get conversationId => text()();
  TextColumn get messageId => text()();
  TextColumn get ciphertext => text()();
  IntColumn get updatedAt => integer()();
  @override
  Set<Column> get primaryKey => {conversationId, messageId};
}

/// 私聊草稿：只存密文 blob。
class EncryptedDrafts extends Table {
  TextColumn get conversationId => text()();
  TextColumn get ciphertext => text()();
  IntColumn get updatedAt => integer()();
  @override
  Set<Column> get primaryKey => {conversationId};
}

@DriftDatabase(
  tables: [
    Posts,
    FeedMembers,
    FeedCursors,
    Drafts,
    SignalQueue,
    PreferenceEntries,
    KvEntries,
    AnnouncementSeen,
    WeatherCache,
    EncryptedHistory,
    EncryptedDrafts,
  ],
)
class VexoDriftDatabase extends _$VexoDriftDatabase {
  VexoDriftDatabase(super.executor);

  @override
  int get schemaVersion => 1;
}
