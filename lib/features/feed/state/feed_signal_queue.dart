import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/app_database.dart';
import '../../../core/network/authenticated_client.dart';
import 'post_entities.dart';

/// 行为信号上报（规格 5.2），规则照旧源码 79i_interest.js：
/// - 可见 ≥50% 且停留 ≥500ms 才记 view；滚出/切后台停止计时；
/// - 30s 一批、每批 ≤100 条；队列上限 300，超限丢最旧；
/// - 429 暂停 90s，5xx/网络失败暂停 30s，404/405/501 永久停用，
///   其他 4xx 整批丢弃不重试；
/// - 只上报 postId/dwellMs/action/at，不上报私聊内容或帖子正文；
/// - 本地草稿/演示帖 id 不上报（sigId 规则）。
///
/// 时钟与发送函数可注入，测试用虚拟时钟，不访问生产服务器。
typedef SignalSender = Future<int> Function(List<Map<String, dynamic>> events);

class FeedSignalQueue {
  FeedSignalQueue({
    required SignalSender sender,
    DateTime Function()? clock,
    AppDatabase? database,
    String? accountId,
  }) : _sender = sender,
       _clock = clock ?? DateTime.now,
       _database = database,
       _accountId = accountId;

  static const int maxBatch = 100;
  static const int maxQueue = 300;
  static const int minDwellMs = 500;
  static const double minVisibleFraction = 0.5;
  static const Duration flushInterval = Duration(seconds: 30);
  static const Duration pauseOn429 = Duration(seconds: 90);
  static const Duration pauseOnServerError = Duration(seconds: 30);

  final SignalSender _sender;
  final DateTime Function() _clock;
  final AppDatabase? _database;
  final String? _accountId;

  final List<Map<String, dynamic>> _queue = [];
  final Map<String, DateTime> _visibleSince = {};
  final Map<String, int> _accumulatedMs = {};
  DateTime? _pausedUntil;
  bool _disabled = false;
  bool _foreground = true;
  Timer? _timer;

  bool get disabled => _disabled;
  int get pendingCount => _queue.length;

  /// 服务器帖子 id 校验（照 sigId）：纯数字转 int，
  /// 其余须匹配 [A-Za-z0-9_-]{3,64} 且非 local/tmp/demo/c_/l_ 前缀。
  static Object? signalId(String? id) {
    if (id == null || id.isEmpty) return null;
    if (RegExp(r'^\d+$').hasMatch(id)) return int.parse(id);
    if (!RegExp(r'^[A-Za-z0-9_-]{3,64}$').hasMatch(id)) return null;
    if (RegExp(r'^(local|tmp|demo|c_|l_)').hasMatch(id)) return null;
    return id;
  }

  void _push(String postId, int dwellMs, String action) {
    final id = signalId(postId);
    if (id == null || _disabled) return;
    final event = <String, dynamic>{
      'postId': id,
      'dwellMs': dwellMs < 0 ? 0 : dwellMs,
      'action': action,
      'at': _clock().millisecondsSinceEpoch,
    };
    _queue.add(event);
    if (_queue.length > maxQueue) {
      _queue.removeRange(0, _queue.length - maxQueue);
    }
    final db = _database;
    final accountId = _accountId;
    if (db != null && accountId != null) {
      // 持久化为辅：失败不影响内存队列上报。
      db.enqueueSignals(accountId, [event]).catchError((_) {});
    }
  }

  /// 动作信号（like/hide 等，dwellMs=0）。
  void recordAction(String postId, String action) => _push(postId, 0, action);

  /// 可见性变化：fraction ≥0.5 且前台开始计时，否则停止并累计。
  void onVisibility(String postId, double fraction) {
    if (signalId(postId) == null) return;
    if (fraction >= minVisibleFraction && _foreground) {
      _visibleSince.putIfAbsent(postId, _clock);
    } else {
      _stopTiming(postId);
    }
  }

  void _stopTiming(String postId) {
    final since = _visibleSince.remove(postId);
    if (since == null) return;
    final ms = _clock().difference(since).inMilliseconds;
    if (ms > 0) _accumulatedMs[postId] = (_accumulatedMs[postId] ?? 0) + ms;
  }

  /// 切后台：停止全部计时（后台不统计），并尝试上报。
  Future<void> onBackground() async {
    _foreground = false;
    for (final id in _visibleSince.keys.toList()) {
      _stopTiming(id);
    }
    await flush();
  }

  void onForeground() => _foreground = true;

  void _drainDwell() {
    // 达标才上报并清零；未达标保留累计（同一帖多次短暂可见可累加达标）。
    final done = <String>[];
    for (final entry in _accumulatedMs.entries) {
      if (entry.value >= minDwellMs) {
        _push(entry.key, entry.value, 'view');
        done.add(entry.key);
      }
    }
    for (final id in done) {
      _accumulatedMs.remove(id);
    }
  }

  /// 上报一批批发送直到队列空或被暂停/停用。返回实际发出的批次数。
  Future<int> flush() async {
    // 先把正在计时的停留结算进累计（旧版 30s 定时器同做法），
    // 仍可见的帖子重新开始计时，避免长停留永不达标。
    final stillVisible = _visibleSince.keys.toList();
    for (final id in stillVisible) {
      _stopTiming(id);
      if (_foreground) _visibleSince[id] = _clock();
    }
    _drainDwell();
    if (_disabled || _queue.isEmpty) return 0;
    final now = _clock();
    if (_pausedUntil != null && now.isBefore(_pausedUntil!)) return 0;

    var batches = 0;
    while (_queue.isNotEmpty && !_disabled) {
      final batch = _queue.take(maxBatch).toList();
      _queue.removeRange(0, batch.length);
      int status;
      try {
        status = await _sender(batch);
      } catch (_) {
        status = 0;
      }
      batches++;
      if (status == 200 || status == 204) {
        final db = _database;
        final accountId = _accountId;
        if (db != null && accountId != null) {
          await db.ackSignals(accountId, batch.length).catchError((_) {});
        }
        continue;
      }
      if (status == 404 || status == 405 || status == 501) {
        _disabled = true;
        _queue.clear();
        break;
      }
      if (status == 429) {
        _pausedUntil = _clock().add(pauseOn429);
        _requeue(batch);
        break;
      }
      if (status == 0 || status >= 500) {
        _pausedUntil = _clock().add(pauseOnServerError);
        _requeue(batch);
        break;
      }
      // 其他 4xx：这批丢掉，不重试（旧版行为）。
    }
    return batches;
  }

  void _requeue(List<Map<String, dynamic>> batch) {
    _queue.insertAll(0, batch);
    if (_queue.length > maxQueue) {
      _queue.removeRange(0, _queue.length - maxQueue);
    }
  }

  /// 启动 30s 周期上报（UI 层在登录后调用；测试不用）。
  void start() {
    _timer ??= Timer.periodic(flushInterval, (_) => flush());
  }

  void dispose() {
    _timer?.cancel();
    _timer = null;
  }
}

final feedSignalQueueProvider = Provider<FeedSignalQueue>((ref) {
  final client = ref.watch(authenticatedClientProvider);
  final queue = FeedSignalQueue(
    sender: (events) async {
      final reply = await client.post(
        '/api/feed/signals',
        body: {'events': events},
      );
      return reply.status;
    },
    database: ref.watch(appDatabaseProvider),
    accountId: ref.watch(currentAccountIdProvider),
  );
  ref.onDispose(queue.dispose);
  return queue;
});
