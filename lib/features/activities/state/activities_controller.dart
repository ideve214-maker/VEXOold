import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/activities_dto.dart';
import '../data/activities_repository.dart';

/// 活动/投票状态层（阶段6），按账号隔离。
/// 报名/取消乐观单条 patch + 失败回滚；服务器回包活动为权威覆盖。
/// 投票不乐观改票数，服务器回 poll 后单条替换。
class ActivitiesController extends ChangeNotifier {
  ActivitiesController({
    required this.accountId,
    required ActivitiesRepository repository,
    int Function()? nowMs,
  })  : _repository = repository,
        _nowMs = nowMs ?? (() => DateTime.now().millisecondsSinceEpoch);
  final String accountId;
  final ActivitiesRepository _repository;
  final int Function() _nowMs;

  final Map<String, ActivityDto> _activities = {};
  final Map<String, List<ActivitySignup>> _signups = {};
  final Map<String, PollDto> _polls = {};
  final Map<String, Set<String>> _picks = {};
  bool _busy = false;
  String? _error;
  bool _disposed = false;

  bool get busy => _busy;
  String? get error => _error;
  ActivityDto? activity(String id) => _activities[id];
  List<ActivityDto> get cachedActivities =>
      _activities.values.toList()
        ..sort((a, b) => (a.startsAt ?? 0).compareTo(b.startsAt ?? 0));
  List<ActivitySignup>? signups(String id) => _signups[id];
  PollDto? poll(String id) => _polls[id];
  Set<String> picks(String pollId) =>
      Set.unmodifiable(_picks[pollId] ?? const <String>{});

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  void upsertActivity(ActivityDto activity) {
    _activities[activity.id] = activity;
    _notify();
  }

  void upsertPoll(PollDto poll) {
    _polls[poll.id] = poll;
    _notify();
  }

  Future<bool> loadActivity(String id) async {
    try {
      final activity = await _repository.fetchActivity(id);
      _activities[id] = activity;
      if (activity.mine) {
        _signups[id] = await _repository.fetchSignups(id);
      }
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<bool> signup(String id) async {
    final current = _activities[id];
    if (_busy || current == null || !current.canJoin) return false;
    _busy = true;
    _activities[id] = current.copyWith(
      joined: true,
      count: current.count + 1,
      full: current.cap != null && current.count + 1 >= current.cap!,
    );
    _notify();
    try {
      _activities[id] = await _repository.signup(id);
      _error = null;
      return true;
    } catch (e) {
      _activities[id] = current;
      _error = e.toString();
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }

  Future<bool> cancelSignup(String id) async {
    final current = _activities[id];
    if (_busy || current == null || !current.canCancel) return false;
    _busy = true;
    _activities[id] = current.copyWith(
      joined: false,
      count: current.count > 0 ? current.count - 1 : 0,
      full: false,
    );
    _notify();
    try {
      _activities[id] = await _repository.cancelSignup(id);
      _error = null;
      return true;
    } catch (e) {
      _activities[id] = current;
      _error = e.toString();
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }

  /// 多选勾选切换（79_v2 ppick）；单选直接 vote。
  void togglePick(String pollId, String optionId) {
    final poll = _polls[pollId];
    if (poll == null || !poll.allowMultiple || !poll.canVoteAt(_nowMs())) {
      return;
    }
    final set = {...?_picks[pollId]};
    if (!set.remove(optionId)) set.add(optionId);
    _picks[pollId] = set;
    _notify();
  }

  Future<bool> vote(String pollId, [List<String>? optionIds]) async {
    final poll = _polls[pollId];
    if (_busy || poll == null) return false;
    final ids = optionIds ?? (_picks[pollId]?.toList() ?? const <String>[]);
    final invalid = poll.validateSelection(ids, nowMs: _nowMs());
    if (invalid != null) {
      _error = invalid;
      _notify();
      return false;
    }
    _busy = true;
    _notify();
    try {
      _polls[pollId] = await _repository.vote(
        pollId,
        ids,
        allowMultiple: poll.allowMultiple,
      );
      _picks.remove(pollId);
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }
}

final activitiesControllerProvider =
    ChangeNotifierProvider<ActivitiesController>((ref) {
  return ActivitiesController(
    accountId: ref.watch(currentAccountIdProvider),
    repository: ref.watch(activitiesRepositoryProvider),
  );
});
