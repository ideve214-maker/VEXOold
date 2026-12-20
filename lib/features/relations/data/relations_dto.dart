import 'package:flutter/foundation.dart';

import '../../feed/data/post_dto.dart';
import '../../profile/data/profile_dto.dart';

/// 关系 DTO（阶段3）：关注/粉丝、好友、黑名单。
/// 字段依据 19_feed.js loadFollows/loadFollowList、24_friends.js、
/// 25_safety.js 实际读取的键；未知细字段原样保留在 raw，TODO 待样本。

enum FollowKind {
  following('following'),
  followers('followers');

  const FollowKind(this.queryValue);
  final String queryValue;
}

@immutable
class FollowEntry {
  const FollowEntry({required this.user, this.followedByMe = false});

  factory FollowEntry.fromJson(Map<String, dynamic> json) => FollowEntry(
    user: AuthorDto.fromJson(json),
    followedByMe: profileBool(json['followedByMe']),
  );

  final AuthorDto user;

  /// 我是否关注 TA（loadFollowList 的 followedByMe）。
  final bool followedByMe;

  String get id => user.id;

  FollowEntry copyWith({bool? followedByMe}) =>
      FollowEntry(user: user, followedByMe: followedByMe ?? this.followedByMe);

  @override
  bool operator ==(Object other) =>
      other is FollowEntry &&
      other.user == user &&
      other.followedByMe == followedByMe;

  @override
  int get hashCode => Object.hash(user, followedByMe);
}

/// GET /api/follows 回包：users + followingCount/followerCount
/// （计数可能缺失，旧版回落列表长度；这里保留 null 由上层决定）。
@immutable
class FollowListResult {
  const FollowListResult({
    this.entries = const [],
    this.followingCount,
    this.followerCount,
  });

  factory FollowListResult.fromJson(Map<String, dynamic> json) =>
      FollowListResult(
        entries: json['users'] is List
            ? List<FollowEntry>.unmodifiable([
                for (final u in json['users'] as List)
                  if (u is Map)
                    FollowEntry.fromJson(Map<String, dynamic>.from(u)),
              ])
            : const [],
        followingCount: profileIntOrNull(json['followingCount']),
        followerCount: profileIntOrNull(json['followerCount']),
      );

  final List<FollowEntry> entries;
  final int? followingCount;
  final int? followerCount;
}

/// 好友关系状态（24_friends friendStatus）。
enum FriendStatus { none, outgoing, incoming, accepted }

@immutable
class FriendEntry {
  const FriendEntry({
    required this.userId,
    this.user,
    this.mutualFriends,
    this.raw = const {},
  });

  factory FriendEntry.fromJson(Map<String, dynamic> json) {
    final userRaw = json['user'];
    return FriendEntry(
      // 旧版以 userId 为准，个别形态只有 id（maybeKnow 兜底）。
      userId: profileIdString(json['userId'] ?? json['id']),
      user: userRaw is Map
          ? AuthorDto.fromJson(Map<String, dynamic>.from(userRaw))
          : null,
      mutualFriends: profileIntOrNull(json['mutualFriends']),
      raw: Map<String, dynamic>.unmodifiable(json),
    );
  }

  final String userId;
  final AuthorDto? user;
  final int? mutualFriends;

  /// TODO 申请附言/时间等细字段未证实，原样保留。
  final Map<String, dynamic> raw;

  String get displayLabel => user?.displayLabel ?? userId;

  @override
  bool operator ==(Object other) =>
      other is FriendEntry &&
      other.userId == userId &&
      other.user == user &&
      other.mutualFriends == mutualFriends;

  @override
  int get hashCode => Object.hash(userId, user, mutualFriends);
}

/// GET /api/friends/requests 回包：incoming / outgoing。
@immutable
class FriendRequestsResult {
  const FriendRequestsResult({
    this.incoming = const [],
    this.outgoing = const [],
  });

  factory FriendRequestsResult.fromJson(Map<String, dynamic> json) {
    List<FriendEntry> parse(Object? v) => v is List
        ? List<FriendEntry>.unmodifiable([
            for (final e in v)
              if (e is Map) FriendEntry.fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
    return FriendRequestsResult(
      incoming: parse(json['incoming']),
      outgoing: parse(json['outgoing']),
    );
  }

  final List<FriendEntry> incoming;
  final List<FriendEntry> outgoing;
}

enum FriendAction {
  request('request'),
  accept('accept'),
  decline('decline'),
  cancel('cancel'),
  remove('remove');

  const FriendAction(this.pathSegment);
  final String pathSegment;
}

@immutable
class BlockEntry {
  const BlockEntry({required this.userId, this.user, this.raw = const {}});

  factory BlockEntry.fromJson(Map<String, dynamic> json) {
    final userRaw = json['user'];
    return BlockEntry(
      userId: profileIdString(json['userId'] ?? json['id']),
      user: userRaw is Map
          ? AuthorDto.fromJson(Map<String, dynamic>.from(userRaw))
          : null,
      raw: Map<String, dynamic>.unmodifiable(json),
    );
  }

  final String userId;
  final AuthorDto? user;

  /// TODO 拉黑时间等细字段未证实，原样保留。
  final Map<String, dynamic> raw;

  String get displayLabel => user?.displayLabel ?? userId;

  @override
  bool operator ==(Object other) =>
      other is BlockEntry && other.userId == userId && other.user == user;

  @override
  int get hashCode => Object.hash(userId, user);
}
