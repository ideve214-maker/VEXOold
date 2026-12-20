import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../feed/data/feed_response.dart';
import '../../feed/state/post_entities.dart';
import '../../relations/data/relations_dto.dart';
import '../../relations/data/relations_repository.dart';
import '../data/profile_dto.dart';
import '../data/profile_repository.dart';

/// 个人资料状态（阶段3）。
///
/// - 按账号隔离：一个实例只服务一个 accountId，provider 随当前账号
///   切换重建，旧账号的资料/计数不会串到新账号（在途响应另有
///   AuthenticatedClient 代次守卫）；
/// - 单条 patch：关注/拉黑/计数只改目标资料一条，列表顺序与滚动
///   位置不动（点击不回顶部）；
/// - 关注乐观更新照旧版 70_actions fol：先改本地计数，服务器
///   following 回包纠正，失败回滚快照；同用户操作串行排队；
/// - 计数一致：我的 following 与对方 followers 同步增减，
///   成功后按旧版回拉对方 followerCount 校准（失败保留乐观值）。
class ProfileController extends ChangeNotifier {
  ProfileController({
    required this.accountId,
    required ProfileRepository repository,
    required FollowGateway followGateway,
    Future<FollowListResult> Function(FollowKind kind, {String? userId})?
    fetchFollows,
  }) : _repository = repository,
       _followGateway = followGateway,
       _fetchFollows = fetchFollows;

  final String accountId;
  final ProfileRepository _repository;
  final FollowGateway _followGateway;
  final Future<FollowListResult> Function(FollowKind kind, {String? userId})?
  _fetchFollows;

  final Map<String, ProfileDto> _profiles = {};
  final Map<String, bool> _loading = {};
  final Map<String, String> _errors = {};
  final Map<String, Future<bool>> _followQueues = {};
  VipStatusDto? _vip;
  bool _disposed = false;

  ProfileDto? profileOf(String userId) => _profiles[userId];
  ProfileDto? get myProfile => _profiles[accountId];
  VipStatusDto? get vip => _vip;
  bool isLoading(String userId) => _loading[userId] ?? false;
  String? errorOf(String userId) => _errors[userId];
  bool isSelf(String userId) => userId == accountId;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  /// 写入一条资料，保留本地状态（blockedByMe / 已加载计数 / followedByMe），
  /// 服务器回包不冲掉本地关系状态。
  void upsert(ProfileDto profile) {
    if (profile.id.isEmpty) return;
    final existing = _profiles[profile.id];
    var merged = profile;
    if (existing != null && !profile.hidden) {
      merged = profile.copyWith(
        blockedByMe: existing.blockedByMe,
        followedByMe: profile.followedByMe ?? existing.followedByMe,
        counts: ProfileCounts(
          posts: profile.counts.posts ?? existing.counts.posts,
          following: profile.counts.following ?? existing.counts.following,
          followers: profile.counts.followers ?? existing.counts.followers,
        ),
      );
    }
    if (existing == merged) return;
    _profiles[profile.id] = merged;
    _notify();
  }

  bool patch(String userId, ProfileDto Function(ProfileDto current) update) {
    final current = _profiles[userId];
    if (current == null) return false;
    final next = update(current);
    if (next == current) return false;
    _profiles[userId] = next;
    _notify();
    return true;
  }

  Future<bool> loadMe() async {
    _loading[accountId] = true;
    _notify();
    try {
      final me = await _repository.fetchMe();
      upsert(me);
      _errors.remove(accountId);
      return true;
    } on ApiFailure catch (e) {
      _errors[accountId] = e.code;
      return false;
    } catch (_) {
      _errors[accountId] = 'NETWORK';
      return false;
    } finally {
      _loading[accountId] = false;
      _notify();
    }
  }

  /// 加载他人资料；hidden 资料照常入仓（UI 显示不可见），返回是否拿到。
  Future<bool> loadUser(String userId) async {
    if (isSelf(userId)) return loadMe();
    _loading[userId] = true;
    _notify();
    try {
      final profile = await _repository.fetchUser(userId);
      upsert(profile);
      _errors.remove(userId);
      return true;
    } on ApiFailure catch (e) {
      // 失败保留已有资料，只记错误（不清空页面）。
      _errors[userId] = e.code;
      return false;
    } catch (_) {
      _errors[userId] = 'NETWORK';
      return false;
    } finally {
      _loading[userId] = false;
      _notify();
    }
  }

  /// 关注/粉丝计数（旧版 loadUserCard 并行拉两档；计数缺失回落列表长度）。
  Future<bool> loadCounts(String userId) async {
    final fetch = _fetchFollows;
    if (fetch == null) return false;
    try {
      final results = await Future.wait([
        fetch(FollowKind.following, userId: userId),
        fetch(FollowKind.followers, userId: userId),
      ]);
      final following = results[0].followingCount ?? results[0].entries.length;
      final followers = results[1].followerCount ?? results[1].entries.length;
      final existing = _profiles[userId];
      if (existing == null) {
        _profiles[userId] = ProfileDto(
          id: userId,
          counts: ProfileCounts(following: following, followers: followers),
        );
        _notify();
      } else {
        patch(
          userId,
          (p) => p.copyWith(
            counts: p.counts.copyWith(
              following: following,
              followers: followers,
            ),
          ),
        );
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  /// 作者帖子分页（主页全部/照片两档共用；照片档 UI 过滤 media）。
  /// 顺带把 total 写回资料计数。
  Future<FeedResponse?> loadAuthorPosts(String userId, {String? cursor}) async {
    try {
      final response = await _repository.fetchAuthorPosts(
        userId,
        cursor: cursor,
      );
      if (response.total != null) {
        patch(
          userId,
          (p) => p.copyWith(counts: p.counts.copyWith(posts: response.total)),
        );
      }
      return response;
    } catch (_) {
      return null;
    }
  }

  Future<bool> loadVip() async {
    try {
      _vip = await _repository.fetchVipMe();
      // VIP 徽章以服务端权益为准（13_vip syncVipUser）。
      patch(accountId, (p) => p.copyWith(vip: _vip!.badgeOn));
      _notify();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> editProfile(EditProfileInput input) async {
    try {
      final updated = await _repository.updateProfile(input);
      if (updated != null) {
        upsert(updated);
      } else {
        patch(
          accountId,
          (p) => p.copyWith(
            displayName: input.displayName,
            bio: input.bio,
            gender: input.gender,
            birthday: input.birthday,
          ),
        );
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> updateLook(LookInput input) async {
    try {
      final updated = await _repository.updateLook(input);
      if (updated != null) {
        upsert(updated);
      } else {
        // 回包只带 profile 片段时回拉完整资料校准（saveMyLook 语义）。
        await loadMe();
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  /// 同步拉黑状态到资料（RelationsController 拉黑/解除后调用）。
  /// 拉黑同时清 followedByMe；wasFollowing 为真时同步扣计数。
  void applyBlockState(
    String userId, {
    required bool blocked,
    bool wasFollowing = false,
  }) {
    patch(userId, (p) {
      var counts = p.counts;
      if (blocked && wasFollowing && counts.followers != null) {
        counts = counts.copyWith(
          followers: (counts.followers! - 1).clamp(0, 1 << 31),
        );
      }
      return p.copyWith(
        blockedByMe: blocked,
        followedByMe: blocked ? false : p.followedByMe,
        counts: counts,
      );
    });
    if (blocked && wasFollowing) {
      patch(accountId, (p) {
        final following = p.counts.following;
        if (following == null) return p;
        return p.copyWith(
          counts: p.counts.copyWith(
            following: (following - 1).clamp(0, 1 << 31),
          ),
        );
      });
    }
  }

  /// 关注/取关（乐观 + 回滚 + 服务器纠正 + 计数校准）。
  /// 已拉黑或对自己操作直接拒绝。成功返回 true。
  Future<bool> setFollowing(String userId, bool on) {
    if (isSelf(userId)) return Future.value(false);
    final previous = _followQueues[userId] ?? Future.value(true);
    final result = previous.then((_) => _setFollowingNow(userId, on));
    _followQueues[userId] = result.then((_) => true, onError: (_) => true);
    return result;
  }

  Future<bool> _setFollowingNow(String userId, bool on) async {
    final target = _profiles[userId];
    if (target != null && target.blockedByMe) return false;
    final wasOn = target?.followedByMe;
    if (wasOn == on) return true;
    // 快照（回滚用）。
    final targetSnapshot = target;
    final mySnapshot = _profiles[accountId];
    void apply(bool value) {
      // 按当前状态到目标状态的差增减计数，重复 apply 同值不重复扣。
      final current = _profiles[userId]?.followedByMe ?? false;
      final delta = (value ? 1 : 0) - (current ? 1 : 0);
      if (delta == 0 && _profiles[userId]?.followedByMe == value) return;
      patch(userId, (p) {
        final followers = p.counts.followers;
        return p.copyWith(
          followedByMe: value,
          counts: followers == null
              ? p.counts
              : p.counts.copyWith(
                  followers: (followers + delta).clamp(0, 1 << 31),
                ),
        );
      });
      patch(accountId, (p) {
        final following = p.counts.following;
        if (following == null) return p;
        return p.copyWith(
          counts: p.counts.copyWith(
            following: (following + delta).clamp(0, 1 << 31),
          ),
        );
      });
    }

    if (target != null) apply(on);
    try {
      final confirmed = await _followGateway.setFollowing(userId, on);
      if (confirmed != null && confirmed != on && target != null) {
        // 服务器状态与乐观值不一致：按服务器值落位（计数按差纠正）。
        apply(confirmed);
      }
      // 旧版成功后回拉对方粉丝数校准；失败保留乐观值。
      final fetch = _fetchFollows;
      if (fetch != null && target != null) {
        try {
          final followers = await fetch(FollowKind.followers, userId: userId);
          final count = followers.followerCount;
          if (count != null) {
            patch(
              userId,
              (p) => p.copyWith(counts: p.counts.copyWith(followers: count)),
            );
          }
        } catch (_) {
          // 校准失败不回滚已成功的操作。
        }
      }
      return true;
    } catch (_) {
      if (targetSnapshot != null) _profiles[userId] = targetSnapshot;
      if (mySnapshot != null) _profiles[accountId] = mySnapshot;
      _notify();
      return false;
    }
  }
}

final profileControllerProvider = ChangeNotifierProvider<ProfileController>((
  ref,
) {
  final accountId = ref.watch(currentAccountIdProvider);
  final relations = ref.watch(relationsRepositoryProvider);
  return ProfileController(
    accountId: accountId,
    repository: ref.watch(profileRepositoryProvider),
    followGateway: relations,
    fetchFollows: (kind, {userId}) =>
        relations.fetchFollows(kind, userId: userId),
  );
});
