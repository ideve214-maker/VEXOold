import 'dart:async';
import 'dart:convert';
import 'dart:ffi' show DynamicLibrary;
import 'dart:io';

import 'package:drift/drift.dart';
import 'package:drift/native.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:sqlcipher_flutter_libs/sqlcipher_flutter_libs.dart';
import 'package:sqlite3/open.dart';

import '../../../features/chat/data/e2ee_engine.dart'
    show EncryptedHistoryStore, assertCiphertextOnly;
import '../../../features/chat/data/stage5/integration/database.dart';
import '../../../features/feed/data/feed_response.dart';
import '../../../features/feed/data/post_dto.dart';
import '../app_database.dart';
import 'db_key_store.dart';
import 'vexo_drift_database.dart';

/// 开库失败（错钥 / 非 SQLCipher 库 / cipher 校验不过）。fail-closed：
/// 绝不降级明文打开，绝不静默删库重建。
class DatabaseOpenException implements Exception {
  DatabaseOpenException(this.message, [this.cause]);
  final String message;
  final Object? cause;
  @override
  String toString() =>
      'DatabaseOpenException: $message${cause == null ? '' : ' ($cause)'}';
}

/// Drift + SQLCipher 持久化实现（裁决第三节）。
///
/// - 每账号每设备独立库文件 `vexo_db_<base64url(accountId)>.db`，
///   独立随机密钥（[DbKeyStore]，根密钥经 secure storage 保护）。
/// - 开库先 `PRAGMA key`，再查 `PRAGMA cipher_version`：为空说明误加载
///   普通 SQLite（或库未加密），[requireCipher] 时直接抛错不降级。
/// - 普通登出调 [closeAccount]/[closeAll] 关库不清密钥不清文件；
///   [clearAccount] 只清表数据（显式销毁语义由上层决定）。
/// - 私聊历史/草稿只存密文 blob（[EncryptedHistoryStore]），
///   token 不进本库。
///
/// 平台说明：sqlcipher_flutter_libs 0.6.8 带 Android/iOS 原生库；
/// Windows 构建时下载 SQLCipher 4.10.0 amalgamation（哈希钉死）编译
/// DLL，构建机需联网。cipher_version 校验在三端真机均待验证。
class DriftAppDatabase
    implements AppDatabase, EncryptedHistoryStore, Stage5DatabaseOwner {
  DriftAppDatabase({
    required DbKeyStore keyStore,
    Future<Directory> Function()? directory,
    this.requireCipher = true,
  }) : _keyStore = keyStore,
       _directory = directory ?? getApplicationSupportDirectory;

  final DbKeyStore _keyStore;
  final Future<Directory> Function() _directory;

  /// 生产恒 true。仅测试环境（宿主机只有普通 libsqlite3）可关，
  /// 关闭时跑的是逻辑层，加密层未验证，不得据此宣称已加密。
  final bool requireCipher;

  final Map<String, Future<VexoDriftDatabase>> _opening = {};
  final Map<String, VexoDriftDatabase> _open = {};
  Future<void> _serial = Future.value();
  static final Object _txZoneKey = Object();
  static bool _androidCipherReady = false;

  @override
  int get schemaVersion => 2;

  @override
  Future<T> withStage5Database<T>(
    String accountId,
    Future<T> Function(GeneratedDatabase db) action,
  ) => _run(() async {
    if (accountId.isEmpty) throw StateError('ACCOUNT_REQUIRED');
    // Only the verified account connection may serve Stage 5.
    if (!requireCipher) throw StateError('SQLCIPHER_REQUIRED');
    return action(await _touch(accountId));
  });

  // Preserve only the already sealed Olm state in the same SQLCipher file.
  // Move, never copy/overwrite. Conflicts abort the whole transaction.
  static const _parked = 'stage5:sealed-session';
  Future<void> endStage5Session(String id) => _run(() async {
    if (id.isEmpty || !requireCipher) throw StateError('SQLCIPHER_REQUIRED');
    if (!_open.containsKey(id) && !await (await _fileFor(id)).exists()) return;
    final db = await _touch(id);
    try {
      await db.transaction(() async {
        await db.customStatement(
          'INSERT INTO kv_entries(key,json) SELECT ?,sealed_blob FROM vexo_olm_state WHERE account_id=?',
          [_parked, id],
        );
        await eraseStage5Tables(db);
      });
    } finally {
      await closeAccount(id);
    }
  });

  Future<T> withActiveStage5Database<T>(
    String id,
    Future<T> Function(GeneratedDatabase db) action,
  ) => withStage5Database(id, (db) async {
    final parked = await db
        .customSelect(
          'SELECT 1 FROM kv_entries WHERE key=?',
          variables: [Variable<String>(_parked)],
        )
        .getSingleOrNull();
    if (parked != null) {
      await db.transaction(() async {
        await db.customStatement(
          'INSERT INTO vexo_olm_state(account_id,sealed_blob) SELECT ?,json FROM kv_entries WHERE key=?',
          [id, _parked],
        );
        await db.customStatement('DELETE FROM kv_entries WHERE key=?', [
          _parked,
        ]);
      });
    }
    return action(db);
  });

  static Future<void> _ensureAndroidCipher() async {
    if (_androidCipherReady || !Platform.isAndroid) return;
    await applyWorkaroundToOpenSqlCipherOnOldAndroidVersions();
    open.overrideFor(OperatingSystem.android, openCipherOnAndroid);
    _androidCipherReady = true;
  }

  Future<File> _fileFor(String accountId) async {
    final dir = await _directory();
    final name = 'vexo_db_${base64Url.encode(utf8.encode(accountId))}.db';
    return File(p.join(dir.path, 'vexo_databases', name));
  }

  Future<VexoDriftDatabase> _db(String accountId) {
    final existing = _open[accountId];
    if (existing != null) return Future.value(existing);
    return _opening.putIfAbsent(accountId, () async {
      try {
        final db = await _openAccount(accountId);
        _open[accountId] = db;
        return db;
      } finally {
        _opening.remove(accountId);
      }
    });
  }

  Future<VexoDriftDatabase> _openAccount(String accountId) async {
    await _ensureAndroidCipher();
    if (requireCipher && Platform.isWindows) {
      // Resolve only the SQLCipher DLL bundled alongside client.exe.
      final dll = p.join(
        File(Platform.resolvedExecutable).parent.path,
        'sqlite3.dll',
      );
      open.overrideFor(OperatingSystem.windows, () => DynamicLibrary.open(dll));
    }
    final file = await _fileFor(accountId);
    final keyHex = await _keyStore.keyFor(
      accountId,
      create: !await file.exists(),
    );
    if (!isValidDbKeyHex(keyHex)) {
      throw DatabaseOpenException('数据库密钥形态无效，拒绝开库');
    }
    await file.parent.create(recursive: true);
    final executor = NativeDatabase(
      file,
      setup: (raw) {
        // SQLCipher raw key 形态；必须是连接后第一条语句。
        raw.execute('PRAGMA key = "x\'$keyHex\'";');
        // Verify before Drift can run any migration on plain SQLite.
        if (requireCipher && raw.select('PRAGMA cipher_version').isEmpty) {
          throw DatabaseOpenException('SQLCIPHER_REQUIRED');
        }
      },
    );
    final db = VexoDriftDatabase(executor);
    try {
      final rows = await db.customSelect('PRAGMA cipher_version').get();
      final cipherVersion = rows.isEmpty
          ? null
          : rows.first.data.values.first?.toString();
      if (requireCipher && (cipherVersion == null || cipherVersion.isEmpty)) {
        throw DatabaseOpenException(
          'cipher_version 为空：未加载 SQLCipher 或库未加密，拒绝明文降级',
        );
      }
      // 触发 schema 创建/迁移并验证密钥可读（错钥在此抛 SqliteException）。
      await db.customSelect('SELECT count(*) AS c FROM sqlite_master').get();
      return db;
    } catch (e) {
      await db.close();
      if (e is DatabaseOpenException) rethrow;
      throw DatabaseOpenException('开库失败（密钥错误或库损坏）', e);
    }
  }

  /// 登出/换号：关库，保留文件与密钥。
  Future<void> closeAccount(String accountId) async {
    final db = _open.remove(accountId);
    await db?.close();
  }

  Future<void> closeAll() async {
    final dbs = _open.values.toList();
    _open.clear();
    for (final db in dbs) {
      await db.close();
    }
  }

  Future<T> _run<T>(Future<T> Function() body) {
    if (Zone.current[_txZoneKey] == true) return body();
    final run = _serial.then((_) => body());
    _serial = run.then((_) {}, onError: (_) {});
    return run;
  }

  @override
  Future<T> transaction<T>(Future<T> Function(AppDatabase tx) body) {
    if (Zone.current[_txZoneKey] == true) return body(this);
    return _run(() async {
      // 首个触碰的账号库决定事务库；跨账号事务不支持（现有调用单账号）。
      VexoDriftDatabase? txDb;
      _txDbCapture = (db) async {
        if (txDb == null) {
          txDb = db;
          await db.customStatement('BEGIN IMMEDIATE');
        } else if (!identical(txDb, db)) {
          throw StateError('跨账号事务不支持');
        }
      };
      try {
        final result = await runZoned(
          () => body(this),
          zoneValues: {_txZoneKey: true},
        );
        if (txDb != null) await txDb!.customStatement('COMMIT');
        return result;
      } catch (_) {
        if (txDb != null) {
          try {
            await txDb!.customStatement('ROLLBACK');
          } catch (_) {
            // 回滚失败不掩盖原始错误。
          }
        }
        rethrow;
      } finally {
        _txDbCapture = null;
      }
    });
  }

  Future<void> Function(VexoDriftDatabase db)? _txDbCapture;

  Future<VexoDriftDatabase> _touch(String accountId) async {
    final db = await _db(accountId);
    final capture = _txDbCapture;
    if (capture != null && Zone.current[_txZoneKey] == true) {
      await capture(db);
    }
    return db;
  }

  int _now() => DateTime.now().millisecondsSinceEpoch;

  Map<String, dynamic> _decode(String json) =>
      Map<String, dynamic>.from(jsonDecode(json) as Map);

  // ---- 帖子实体 ----
  @override
  Future<void> upsertPosts(String accountId, Iterable<PostDto> posts) =>
      _run(() async {
        final db = await _touch(accountId);
        await db.batch((b) {
          for (final post in posts) {
            if (post.id.isEmpty) continue;
            b.insert(
              db.posts,
              PostsCompanion.insert(
                id: post.id,
                json: jsonEncode(post.toJson()),
                updatedAt: _now(),
              ),
              mode: InsertMode.insertOrReplace,
            );
            final embedded = post.repostOf?.embedded;
            if (embedded != null && embedded.id.isNotEmpty) {
              b.insert(
                db.posts,
                PostsCompanion.insert(
                  id: embedded.id,
                  json: jsonEncode(embedded.toJson()),
                  updatedAt: _now(),
                ),
                mode: InsertMode.insertOrReplace,
              );
            }
          }
        });
      });

  @override
  Future<PostDto?> postById(String accountId, String postId) => _run(() async {
    final db = await _touch(accountId);
    final row = await (db.select(
      db.posts,
    )..where((t) => t.id.equals(postId))).getSingleOrNull();
    return row == null ? null : PostDto.fromStoredJson(_decode(row.json));
  });

  @override
  Future<List<PostDto>> postsByIds(String accountId, List<String> ids) =>
      _run(() async {
        final db = await _touch(accountId);
        final rows = await (db.select(
          db.posts,
        )..where((t) => t.id.isIn(ids))).get();
        final byId = {for (final r in rows) r.id: r.json};
        return [
          for (final id in ids)
            if (byId[id] != null) PostDto.fromStoredJson(_decode(byId[id]!)),
        ];
      });

  @override
  Future<void> deletePost(String accountId, String postId) => _run(() async {
    final db = await _touch(accountId);
    await (db.delete(db.posts)..where((t) => t.id.equals(postId))).go();
  });

  // ---- 信息流成员与游标 ----
  @override
  Future<void> writeFeedPage(
    String accountId,
    FeedSegment segment,
    List<String> postIds, {
    required String? cursor,
    bool append = false,
  }) => _run(() async {
    final db = await _touch(accountId);
    final key = segment.name;
    List<String> merged;
    if (append) {
      final existing = await _feedIds(db, key);
      final seen = existing.toSet();
      merged = [
        ...existing,
        for (final id in postIds)
          if (seen.add(id)) id,
      ];
    } else {
      final seen = <String>{};
      merged = [
        for (final id in postIds)
          if (seen.add(id)) id,
      ];
    }
    await (db.delete(db.feedMembers)..where((t) => t.segment.equals(key))).go();
    await db.batch((b) {
      for (var i = 0; i < merged.length; i++) {
        b.insert(
          db.feedMembers,
          FeedMembersCompanion.insert(
            segment: key,
            postId: merged[i],
            position: i,
          ),
        );
      }
      b.insert(
        db.feedCursors,
        FeedCursorsCompanion.insert(segment: key, cursor: Value(cursor)),
        mode: InsertMode.insertOrReplace,
      );
    });
  });

  Future<List<String>> _feedIds(VexoDriftDatabase db, String segment) async {
    final rows =
        await (db.select(db.feedMembers)
              ..where((t) => t.segment.equals(segment))
              ..orderBy([(t) => OrderingTerm.asc(t.position)]))
            .get();
    return [for (final r in rows) r.postId];
  }

  @override
  Future<List<String>> feedPostIds(String accountId, FeedSegment segment) =>
      _run(() async => _feedIds(await _touch(accountId), segment.name));

  @override
  Future<String?> feedCursor(String accountId, FeedSegment segment) =>
      _run(() async {
        final db = await _touch(accountId);
        final row = await (db.select(
          db.feedCursors,
        )..where((t) => t.segment.equals(segment.name))).getSingleOrNull();
        return row?.cursor;
      });

  @override
  Future<void> removeFromFeeds(String accountId, String postId) =>
      _run(() async {
        final db = await _touch(accountId);
        await (db.delete(
          db.feedMembers,
        )..where((t) => t.postId.equals(postId))).go();
      });

  // ---- 草稿（发帖草稿 JSON）----
  @override
  Future<void> saveDraft(
    String accountId,
    String draftId,
    Map<String, dynamic> json,
  ) => _run(() async {
    final db = await _touch(accountId);
    await db
        .into(db.drafts)
        .insert(
          DraftsCompanion.insert(
            id: draftId,
            json: jsonEncode(json),
            updatedAt: _now(),
          ),
          mode: InsertMode.insertOrReplace,
        );
  });

  @override
  Future<Map<String, dynamic>?> loadDraft(String accountId, String draftId) =>
      _run(() async {
        final db = await _touch(accountId);
        final row = await (db.select(
          db.drafts,
        )..where((t) => t.id.equals(draftId))).getSingleOrNull();
        return row == null ? null : _decode(row.json);
      });

  @override
  Future<void> deleteDraft(String accountId, String draftId) => _run(() async {
    final db = await _touch(accountId);
    await (db.delete(db.drafts)..where((t) => t.id.equals(draftId))).go();
  });

  // ---- 行为信号队列 ----
  @override
  Future<void> enqueueSignals(
    String accountId,
    List<Map<String, dynamic>> events,
  ) => _run(() async {
    final db = await _touch(accountId);
    await db.batch((b) {
      for (final e in events) {
        b.insert(
          db.signalQueue,
          SignalQueueCompanion.insert(json: jsonEncode(e), createdAt: _now()),
        );
      }
    });
  });

  @override
  Future<List<Map<String, dynamic>>> peekSignals(
    String accountId, {
    int limit = 100,
  }) => _run(() async {
    final db = await _touch(accountId);
    final rows =
        await (db.select(db.signalQueue)
              ..orderBy([(t) => OrderingTerm.asc(t.seq)])
              ..limit(limit))
            .get();
    return [for (final r in rows) _decode(r.json)];
  });

  @override
  Future<void> ackSignals(String accountId, int count) => _run(() async {
    if (count <= 0) return;
    final db = await _touch(accountId);
    final rows =
        await (db.select(db.signalQueue)
              ..orderBy([(t) => OrderingTerm.asc(t.seq)])
              ..limit(count))
            .get();
    if (rows.isEmpty) return;
    await (db.delete(
      db.signalQueue,
    )..where((t) => t.seq.isIn([for (final r in rows) r.seq]))).go();
  });

  @override
  Future<int> signalCount(String accountId) => _run(() async {
    final db = await _touch(accountId);
    final count = db.signalQueue.seq.count();
    final row = await (db.selectOnly(
      db.signalQueue,
    )..addColumns([count])).getSingle();
    return row.read(count) ?? 0;
  });

  // ---- 通用 KV ----
  @override
  Future<void> putKv(String accountId, String key, Map<String, dynamic> json) =>
      _run(() async {
        if (key == _parked) throw StateError('RESERVED_KEY');
        final db = await _touch(accountId);
        await db
            .into(db.kvEntries)
            .insert(
              KvEntriesCompanion.insert(key: key, json: jsonEncode(json)),
              mode: InsertMode.insertOrReplace,
            );
      });

  @override
  Future<Map<String, dynamic>?> getKv(String accountId, String key) =>
      _run(() async {
        if (key == _parked) throw StateError('RESERVED_KEY');
        final db = await _touch(accountId);
        final row = await (db.select(
          db.kvEntries,
        )..where((t) => t.key.equals(key))).getSingleOrNull();
        return row == null ? null : _decode(row.json);
      });

  @override
  Future<void> deleteKv(String accountId, String key) => _run(() async {
    if (key == _parked) throw StateError('RESERVED_KEY');
    final db = await _touch(accountId);
    await (db.delete(db.kvEntries)..where((t) => t.key.equals(key))).go();
  });

  // ---- 偏好 / 公告已读 / 天气缓存（适配层用）----
  Future<void> putPreference(
    String accountId,
    String key,
    Map<String, dynamic> json,
  ) => _run(() async {
    final db = await _touch(accountId);
    await db
        .into(db.preferenceEntries)
        .insert(
          PreferenceEntriesCompanion.insert(key: key, json: jsonEncode(json)),
          mode: InsertMode.insertOrReplace,
        );
  });

  Future<Map<String, dynamic>?> getPreference(String accountId, String key) =>
      _run(() async {
        final db = await _touch(accountId);
        final row = await (db.select(
          db.preferenceEntries,
        )..where((t) => t.key.equals(key))).getSingleOrNull();
        return row == null ? null : _decode(row.json);
      });

  Future<String> announcementSeen(String accountId) => _run(() async {
    final db = await _touch(accountId);
    final row = await (db.select(
      db.announcementSeen,
    )..where((t) => t.id.equals(1))).getSingleOrNull();
    return row?.version ?? '';
  });

  Future<void> setAnnouncementSeen(String accountId, String version) =>
      _run(() async {
        final db = await _touch(accountId);
        await db
            .into(db.announcementSeen)
            .insert(
              AnnouncementSeenCompanion.insert(
                id: const Value(1),
                version: version,
              ),
              mode: InsertMode.insertOrReplace,
            );
      });

  Future<Map<String, dynamic>?> weatherCache(String accountId) =>
      _run(() async {
        final db = await _touch(accountId);
        final row = await (db.select(
          db.weatherCache,
        )..where((t) => t.id.equals(1))).getSingleOrNull();
        return row == null ? null : _decode(row.json);
      });

  Future<void> putWeatherCache(String accountId, Map<String, dynamic> json) =>
      _run(() async {
        final db = await _touch(accountId);
        await db
            .into(db.weatherCache)
            .insert(
              WeatherCacheCompanion.insert(
                id: const Value(1),
                json: jsonEncode(json),
                fetchedAt: _now(),
              ),
              mode: InsertMode.insertOrReplace,
            );
      });

  @override
  Future<void> clearAccount(String accountId) => _run(() async {
    final db = await _touch(accountId);
    await db.batch((b) {
      b.deleteAll(db.posts);
      b.deleteAll(db.feedMembers);
      b.deleteAll(db.feedCursors);
      b.deleteAll(db.drafts);
      b.deleteAll(db.signalQueue);
      b.deleteAll(db.preferenceEntries);
      b.deleteAll(db.kvEntries);
      b.deleteAll(db.announcementSeen);
      b.deleteAll(db.weatherCache);
      b.deleteAll(db.encryptedHistory);
      b.deleteAll(db.encryptedDrafts);
      b.deleteAll(db.olmState);
      b.deleteAll(db.olmReceipt);
      b.deleteAll(db.privateOutbox);
      b.deleteAll(db.pushSeen);
    });
  });

  // ---- EncryptedHistoryStore（只存密文）----
  @override
  Future<void> putCiphertext({
    required String accountId,
    required String conversationId,
    required String messageId,
    required String ciphertext,
  }) => _run(() async {
    assertCiphertextOnly(ciphertext);
    final db = await _touch(accountId);
    await db
        .into(db.encryptedHistory)
        .insert(
          EncryptedHistoryCompanion.insert(
            conversationId: conversationId,
            messageId: messageId,
            ciphertext: ciphertext,
            updatedAt: _now(),
          ),
          mode: InsertMode.insertOrReplace,
        );
  });

  @override
  Future<String?> getCiphertext({
    required String accountId,
    required String conversationId,
    required String messageId,
  }) => _run(() async {
    final db = await _touch(accountId);
    final row =
        await (db.select(db.encryptedHistory)..where(
              (t) =>
                  t.conversationId.equals(conversationId) &
                  t.messageId.equals(messageId),
            ))
            .getSingleOrNull();
    return row?.ciphertext;
  });

  @override
  Future<void> putDraftCiphertext({
    required String accountId,
    required String conversationId,
    required String ciphertext,
  }) => _run(() async {
    assertCiphertextOnly(ciphertext);
    final db = await _touch(accountId);
    await db
        .into(db.encryptedDrafts)
        .insert(
          EncryptedDraftsCompanion.insert(
            conversationId: conversationId,
            ciphertext: ciphertext,
            updatedAt: _now(),
          ),
          mode: InsertMode.insertOrReplace,
        );
  });

  @override
  Future<String?> getDraftCiphertext({
    required String accountId,
    required String conversationId,
  }) => _run(() async {
    final db = await _touch(accountId);
    final row = await (db.select(
      db.encryptedDrafts,
    )..where((t) => t.conversationId.equals(conversationId))).getSingleOrNull();
    return row?.ciphertext;
  });

  @override
  Future<void> clearDraft({
    required String accountId,
    required String conversationId,
  }) => _run(() async {
    final db = await _touch(accountId);
    await (db.delete(
      db.encryptedDrafts,
    )..where((t) => t.conversationId.equals(conversationId))).go();
  });
}
