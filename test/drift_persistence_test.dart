import 'dart:ffi';
import 'dart:io';

import 'package:client/core/data/drift/db_key_store.dart';
import 'package:client/core/data/drift/drift_app_database.dart';
import 'package:client/features/feed/data/feed_response.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:sqlite3/open.dart';

// 宿主机只有普通 libsqlite3（无 SQLCipher），逻辑层测试显式
// requireCipher:false；加密层（cipher_version/错钥）真机验证，
// 本文件只验证 requireCipher:true 时 fail-closed 不降级明文。
void main() {
  late Directory dir;
  late InMemoryDbKeyStore keys;

  DriftAppDatabase makeDb({bool requireCipher = false}) => DriftAppDatabase(
    keyStore: keys,
    directory: () async => dir,
    requireCipher: requireCipher,
  );

  setUpAll(() {
    // 宿主机只有 libsqlite3.so.0（无 .so 软链），显式指定。
    if (Platform.isLinux) {
      open.overrideFor(
        OperatingSystem.linux,
        () => DynamicLibrary.open('libsqlite3.so.0'),
      );
    }
  });

  setUp(() async {
    dir = await Directory.systemTemp.createTemp('vexo_drift_test');
    keys = InMemoryDbKeyStore();
  });

  tearDown(() async {
    if (await dir.exists()) await dir.delete(recursive: true);
  });

  test('账号隔离：A 的数据 B 不可见，各自独立库文件', () async {
    final db = makeDb();
    await db.putKv('alice', 'k', {'v': 1});
    await db.enqueueSignals('alice', [
      {'type': 'view', 'postId': 'p1'},
    ]);
    await db.saveDraft('alice', 'd1', {'text': 'hi'});

    expect(await db.getKv('bob', 'k'), isNull);
    expect(await db.signalCount('bob'), 0);
    expect(await db.loadDraft('bob', 'd1'), isNull);
    expect((await db.getKv('alice', 'k'))?['v'], 1);

    final files = Directory('${dir.path}/vexo_databases')
        .listSync()
        .whereType<File>()
        .where((f) => f.path.endsWith('.db'))
        .toList();
    expect(files.length, 2, reason: '每账号独立库文件');
    await db.closeAll();
  });

  test('重启持久化：关库重开数据还在，密钥不变', () async {
    final db = makeDb();
    await db.putPreference('alice', 'settings', {'skin': 'dark'});
    await db.setAnnouncementSeen('_device', 'v42');
    await db.putWeatherCache('alice', {'temp': 21});
    await db.putDraftCiphertext(
      accountId: 'alice',
      conversationId: 'c1',
      ciphertext: 'opaque-cipher-blob',
    );
    final keyBefore = await keys.keyFor('alice');
    await db.closeAll();

    final reopened = makeDb();
    expect(
      (await reopened.getPreference('alice', 'settings'))?['skin'],
      'dark',
    );
    expect(await reopened.announcementSeen('_device'), 'v42');
    expect((await reopened.weatherCache('alice'))?['temp'], 21);
    expect(
      await reopened.getDraftCiphertext(
        accountId: 'alice',
        conversationId: 'c1',
      ),
      'opaque-cipher-blob',
    );
    expect(await keys.keyFor('alice'), keyBefore);
    await reopened.closeAll();
  });

  test('信号队列 FIFO + ack + 草稿读写删', () async {
    final db = makeDb();
    await db.enqueueSignals('a', [
      {'n': 1},
      {'n': 2},
      {'n': 3},
    ]);
    expect(await db.signalCount('a'), 3);
    final peek = await db.peekSignals('a', limit: 2);
    expect(peek.map((e) => e['n']).toList(), [1, 2]);
    await db.ackSignals('a', 2);
    expect((await db.peekSignals('a')).single['n'], 3);

    await db.saveDraft('a', 'compose', {'text': '草稿'});
    expect((await db.loadDraft('a', 'compose'))?['text'], '草稿');
    await db.deleteDraft('a', 'compose');
    expect(await db.loadDraft('a', 'compose'), isNull);
    await db.closeAll();
  });

  test('信息流成员/游标同事务，抛错回滚', () async {
    final db = makeDb();
    await db.writeFeedPage('a', FeedSegment.recommend, [
      'p1',
      'p2',
      'p1',
    ], cursor: 'cur1');
    expect(await db.feedPostIds('a', FeedSegment.recommend), ['p1', 'p2']);
    expect(await db.feedCursor('a', FeedSegment.recommend), 'cur1');
    await db.writeFeedPage(
      'a',
      FeedSegment.recommend,
      ['p2', 'p3'],
      cursor: 'cur2',
      append: true,
    );
    expect(await db.feedPostIds('a', FeedSegment.recommend), [
      'p1',
      'p2',
      'p3',
    ]);

    await expectLater(
      db.transaction((tx) async {
        await tx.writeFeedPage('a', FeedSegment.latest, ['x'], cursor: 'bad');
        throw StateError('boom');
      }),
      throwsStateError,
    );
    expect(await db.feedPostIds('a', FeedSegment.latest), isEmpty);
    expect(await db.feedCursor('a', FeedSegment.latest), isNull);
    await db.closeAll();
  });

  test('加密历史只存密文，明文包拒绝', () async {
    final db = makeDb();
    await db.putCiphertext(
      accountId: 'a',
      conversationId: 'c1',
      messageId: 'm1',
      ciphertext: '{"envelopes":[{"body":"abc"}]}',
    );
    expect(
      await db.getCiphertext(
        accountId: 'a',
        conversationId: 'c1',
        messageId: 'm1',
      ),
      contains('envelopes'),
    );
    await expectLater(
      db.putCiphertext(
        accountId: 'a',
        conversationId: 'c1',
        messageId: 'm2',
        ciphertext: '{"v":1,"t":"明文内容"}',
      ),
      throwsArgumentError,
    );
    await db.closeAll();
  });

  test('requireCipher 时普通 SQLite fail-closed，不降级明文', () async {
    final db = makeDb(requireCipher: true);
    await expectLater(
      db.putKv('a', 'k', {'v': 1}),
      throwsA(isA<DatabaseOpenException>()),
    );
    await db.closeAll();
  });

  test('密钥形态损坏拒绝开库，不静默换钥', () async {
    keys.seed('a', 'not-a-valid-key');
    final db = makeDb();
    await expectLater(
      db.getKv('a', 'k'),
      throwsA(isA<DatabaseOpenException>()),
    );
    await db.closeAll();
  });

  test('clearAccount 清数据不影响其他账号', () async {
    final db = makeDb();
    await db.putKv('a', 'k', {'v': 1});
    await db.putKv('b', 'k', {'v': 2});
    await db.clearAccount('a');
    expect(await db.getKv('a', 'k'), isNull);
    expect((await db.getKv('b', 'k'))?['v'], 2);
    await db.closeAll();
  });
}
