import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../../profile/state/profile_controller.dart';
import '../data/relations_dto.dart';
import '../data/relations_repository.dart';

/// 关系状态（阶段3）：关注/粉丝列表、好友、黑名单。
///
/// - 按账号隔离：provider 随当前账号切换重建；
/// - 关注写入走 ProfileController.setFollowing（计数乐观/回滚的唯一
///   实现），本层只同步列表与 followingIds，失败一并回滚；
/// - 好友/拉黑照旧版服务器确认后才改本地（24_friends / 25_safety
///   失败只报错不动列表），成功后本地单条增删，不整表刷新、
///   不改变其余条目顺序（点击不回顶部）；
/// - 拉黑连带解除好友与关注（旧版文案与 reload 行为），并同步
///   ProfileController 的 blockedByMe / 计数。
class RelationsController extends ChangeNotifier {
  RelationsController({
    required this.accountId,
    required RelationsRepository repository,
    ProfileController? profileController,
  }) : _repository = repository,
       _profileController = profileController;

  final String accountId;
  final RelationsRepository _repository;
  final ProfileController? _profileController;

  List<FollowEntry> _following = const [];
  List<FollowEntry> _followers = const [];
  String? _followingOf;
  String? _followersOf;
  Set<String> _followingIds = {};
  List<FriendEntry> _friends = const [];
  List<FriendEntry> _incoming = const [];
  List<FriendEntry> _outgoing = const [];
  List<BlockEntry> _blocks = const [];
  bool _loading = false;
  String? _error;
  bool _disposed = false;

  List<FollowEntry> get following => _following;
  List<FollowEntry> get followers => _followers;

  /// 当前 following/followers 列表属于哪个用户（null = 未加载）。
  String? get followingOf => _followingOf;
  String? get followersOf => _followersOf;
  List<FriendEntry> get friends => _friends;
  List<FriendEntry> get incoming => _incoming;
  List<FriendEntry> get outgoing => _outgoing;
  List<BlockEntry> get blocks => _blocks;
  bool get loading => _loading;
  String? get error => _error;
  int get pendingRequestCount => _incoming.length;

  bool isFollowing(String userId) => _followingIds.contains(userId);
  bool isBlocked(String userId) => _blocks.any((b) => b.userId == userId);

  FriendStatus friendStatusOf(String userId) {
    if (_friends.any((f) => f.userId == userId)) {
      return FriendStatus.accepted;
    }
    if (_incoming.any((f) => f.userId == userId)) {
      return FriendStatus.incoming;
    }
    if (_outgoing.any((f) => f.userId == userId)) {
      return FriendStatus.outgoing;
    }
    return FriendStatus.none;
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  Future<bool> _guard(Future<void> Function() run) async {
    _loading = true;
    _notify();
    try {
      await run();
      _error = null;
      return true;
    } catch (e) {
      // 失败保留已有列表，只记错误。
      _error = e.toString();
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  /// 我的关注 id 集合（旧版 loadFollows，user=me）。
  Future<bool> loadMyFollowing() => _guard(() async {
    final result = await _repository.fetchFollows(
      FollowKind.following,
      userId: 'me',
    );
    _following = result.entries;
    _followingOf = accountId;
    _followingIds = {for (final e in result.entries) e.id};
  });

  Future<bool> loadFollowList(FollowKind kind, String userId) =>
      _guard(() async {
        final result = await _repository.fetchFollows(
          kind,
          userId: userId == accountId ? 'me' : userId,
        );
        if (kind == FollowKind.following) {
          _following = result.entries;
          _followingOf = userId;
          if (userId == accountId) {
            _followingIds = {for (final e in result.entries) e.id};
          }
        } else {
          _followers = result.entries;
          _followersOf = userId;
        }
      });

  /// 关注/取关。计数与资料状态由 ProfileController 负责；
  /// 本层乐观同步 followingIds 与列表条目，失败回滚。
  Future<bool> toggleFollow(String userId) async {
    if (userId == accountId || isBlocked(userId)) return false;
    final on = !isFollowing(userId);
    final idsSnapshot = Set<String>.of(_followingIds);
    final followingSnapshot = _following;
    final followersSnapshot = _followers;
    // 乐观同步本地列表。
    if (on) {
      _followingIds.add(userId);
    } else {
      _followingIds.remove(userId);
      if (_followingOf == accountId) {
        _following = List.unmodifiable(_following.where((e) => e.id != userId));
      }
    }
    _followers = List.unmodifiable([
      for (final e in _followers)
        e.id == userId ? e.copyWith(followedByMe: on) : e,
    ]);
    _notify();
    final profile = _profileController;
    final ok = profile != null
        ? await profile.setFollowing(userId, on)
        : await _setFollowingDirect(userId, on);
    if (!ok) {
      _followingIds = idsSnapshot;
      _following = followingSnapshot;
      _followers = followersSnapshot;
      _notify();
      return false;
    }
    return true;
  }

  Future<bool> _setFollowingDirect(String userId, bool on) async {
    try {
      await _repository.setFollowing(userId, on);
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> loadFriends() => _guard(() async {
    final results = await Future.wait([
      _repository.fetchFriends(),
      _repository.fetchFriendRequests(),
    ]);
    _friends = results[0] as List<FriendEntry>;
    final requests = results[1] as FriendRequestsResult;
    _incoming = requests.incoming;
    _outgoing = requests.outgoing;
  });

  /// 好友动作：服务器确认后本地单条迁移。
  /// [entry] 为已知对方条目（发起申请时插入 outgoing 用），可空。
  Future<bool> friendAction(
    FriendAction action,
    String userId, {
    FriendEntry? entry,
  }) async {
    if (userId == accountId) return false;
    try {
      await _repository.friendAction(action, userId);
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
    final known =
        entry ??
        _incoming.where((f) => f.userId == userId).firstOrNull ??
        _outgoing.where((f) => f.userId == userId).firstOrNull ??
        _friends.where((f) => f.userId == userId).firstOrNull ??
        FriendEntry(userId: userId);
    switch (action) {
      case FriendAction.request:
        if (!_outgoing.any((f) => f.userId == userId)) {
          _outgoing = List.unmodifiable([known, ..._outgoing]);
        }
      case FriendAction.accept:
        _incoming = List.unmodifiable(
          _incoming.where((f) => f.userId != userId),
        );
        if (!_friends.any((f) => f.userId == userId)) {
          _friends = List.unmodifiable([known, ..._friends]);
        }
      case FriendAction.decline:
        _incoming = List.unmodifiable(
          _incoming.where((f) => f.userId != userId),
        );
      case FriendAction.cancel:
        _outgoing = List.unmodifiable(
          _outgoing.where((f) => f.userId != userId),
        );
      case FriendAction.remove:
        _friends = List.unmodifiable(_friends.where((f) => f.userId != userId));
    }
    _error = null;
    _notify();
    return true;
  }

  Future<bool> loadBlocks() => _guard(() async {
    _blocks = await _repository.fetchBlocks();
    for (final block in _blocks) {
      _profileController?.applyBlockState(block.userId, blocked: true);
    }
  });

  /// 拉黑：服务器确认后本地生效，连带解除好友/申请/关注。
  Future<bool> block(String userId, {BlockEntry? entry}) async {
    if (userId == accountId) return false;
    try {
      await _repository.block(userId);
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
    final wasFollowing = isFollowing(userId);
    if (!isBlocked(userId)) {
      _blocks = List.unmodifiable([
        entry ?? BlockEntry(userId: userId),
        ..._blocks,
      ]);
    }
    _friends = List.unmodifiable(_friends.where((f) => f.userId != userId));
    _incoming = List.unmodifiable(_incoming.where((f) => f.userId != userId));
    _outgoing = List.unmodifiable(_outgoing.where((f) => f.userId != userId));
    _followingIds.remove(userId);
    if (_followingOf == accountId) {
      _following = List.unmodifiable(_following.where((e) => e.id != userId));
    }
    _profileController?.applyBlockState(
      userId,
      blocked: true,
      wasFollowing: wasFollowing,
    );
    _error = null;
    _notify();
    return true;
  }

  Future<bool> unblock(String userId) async {
    try {
      await _repository.unblock(userId);
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
    _blocks = List.unmodifiable(_blocks.where((b) => b.userId != userId));
    _profileController?.applyBlockState(userId, blocked: false);
    _error = null;
    _notify();
    return true;
  }
}

final relationsControllerProvider = ChangeNotifierProvider<RelationsController>(
  (ref) {
    final accountId = ref.watch(currentAccountIdProvider);
    return RelationsController(
      accountId: accountId,
      repository: ref.watch(relationsRepositoryProvider),
      profileController: ref.watch(profileControllerProvider),
    );
  },
);
