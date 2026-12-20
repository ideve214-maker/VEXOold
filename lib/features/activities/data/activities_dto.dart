import 'package:flutter/foundation.dart';

import '../../profile/data/profile_dto.dart';

/// 活动/投票 DTO（阶段6）。字段照 79_v2.js 实读：
/// activity{id,title,state,startsAt,endsAt,online,place,onlineUrl,
/// description,cap,count,joined,mine,full,coverMediaId,authorId,postId}；
/// signup{user,at}；poll{id,question,allowMultiple,closed,closesAt,
/// totalVotes,voted,options[{id,text,votes,voted}]}。
/// 资格：发起投票/活动仅官方账号（v2canOfficial: me.g 非空）；
/// 投票每人一次、已截止不可投（pollCard can=!closed&&!voted）。

enum ActivityState {
  upcoming,
  ongoing,
  ended,
  unknown;

  static ActivityState parse(String? raw) => switch (raw) {
        'upcoming' => ActivityState.upcoming,
        'ongoing' => ActivityState.ongoing,
        'ended' => ActivityState.ended,
        _ => ActivityState.unknown,
      };
}

@immutable
class ActivityDto {
  const ActivityDto({
    required this.id,
    this.title = '',
    this.state = ActivityState.unknown,
    this.startsAt,
    this.endsAt,
    this.online = false,
    this.place = '',
    this.onlineUrl,
    this.description = '',
    this.cap,
    this.count = 0,
    this.joined = false,
    this.mine = false,
    this.full = false,
    this.coverMediaId,
    this.authorId,
    this.postId,
  });
  final String id;
  final String title;
  final ActivityState state;
  final int? startsAt;
  final int? endsAt;
  final bool online;
  final String place;
  final String? onlineUrl;
  final String description;
  final int? cap;
  final int count;
  final bool joined;
  final bool mine;
  final bool full;
  final String? coverMediaId;
  final String? authorId;
  final String? postId;

  bool get canJoin =>
      !mine && !joined && !full && state != ActivityState.ended;
  bool get canCancel => joined && state != ActivityState.ended;

  ActivityDto copyWith({bool? joined, int? count, bool? full}) => ActivityDto(
        id: id,
        title: title,
        state: state,
        startsAt: startsAt,
        endsAt: endsAt,
        online: online,
        place: place,
        onlineUrl: onlineUrl,
        description: description,
        cap: cap,
        count: count ?? this.count,
        joined: joined ?? this.joined,
        mine: mine,
        full: full ?? this.full,
        coverMediaId: coverMediaId,
        authorId: authorId,
        postId: postId,
      );

  factory ActivityDto.fromJson(Map<String, dynamic> json) => ActivityDto(
        id: profileIdString(json['id']),
        title: profileStrOrNull(json['title']) ?? '',
        state: ActivityState.parse(profileStrOrNull(json['state'])),
        startsAt: profileIntOrNull(json['startsAt']),
        endsAt: profileIntOrNull(json['endsAt']),
        online: profileBool(json['online']),
        place: profileStrOrNull(json['place']) ?? '',
        onlineUrl: profileStrOrNull(json['onlineUrl']),
        description: profileStrOrNull(json['description']) ?? '',
        cap: profileIntOrNull(json['cap']),
        count: profileIntOrNull(json['count']) ?? 0,
        joined: profileBool(json['joined']),
        mine: profileBool(json['mine']),
        full: profileBool(json['full']),
        coverMediaId: json['coverMediaId'] == null
            ? null
            : profileIdString(json['coverMediaId']),
        authorId:
            json['authorId'] == null ? null : profileIdString(json['authorId']),
        postId: json['postId'] == null ? null : profileIdString(json['postId']),
      );
}

@immutable
class ActivitySignup {
  const ActivitySignup({required this.userId, this.at});
  final String userId;
  final int? at;
  factory ActivitySignup.fromJson(Map<String, dynamic> json) {
    final user = json['user'];
    final id = user is Map ? user['id'] : user;
    return ActivitySignup(
      userId: profileIdString(id),
      at: profileIntOrNull(json['at']),
    );
  }
}

@immutable
class PollOption {
  const PollOption({
    required this.id,
    this.text = '',
    this.votes,
    this.voted = false,
  });
  final String id;
  final String text;
  final int? votes;
  final bool voted;
  factory PollOption.fromJson(Map<String, dynamic> json) => PollOption(
        id: profileIdString(json['id']),
        text: profileStrOrNull(json['text']) ?? '',
        votes: profileIntOrNull(json['votes']),
        voted: profileBool(json['voted']),
      );
}

@immutable
class PollDto {
  const PollDto({
    required this.id,
    this.question = '',
    this.allowMultiple = false,
    this.closed = false,
    this.closesAt,
    this.totalVotes = 0,
    this.voted = false,
    this.options = const [],
  });
  final String id;
  final String question;
  final bool allowMultiple;
  final bool closed;
  final int? closesAt;
  final int totalVotes;
  final bool voted;
  final List<PollOption> options;

  bool isExpiredAt(int nowMs) =>
      closed || (closesAt != null && closesAt! <= nowMs);
  bool canVoteAt(int nowMs) => !voted && !isExpiredAt(nowMs);

  /// 校验一次投票选择，返回事实化错误文案或 null。
  String? validateSelection(List<String> optionIds, {required int nowMs}) {
    if (voted) return '已投票';
    if (isExpiredAt(nowMs)) return '投票已截止';
    final unique = optionIds.toSet();
    if (unique.isEmpty) return '请选择选项';
    if (!allowMultiple && unique.length != 1) return '单选投票只能选择一个选项';
    final known = {for (final o in options) o.id};
    if (!unique.every(known.contains)) return '选项不存在';
    return null;
  }

  factory PollDto.fromJson(Map<String, dynamic> json) {
    final options = json['options'];
    return PollDto(
      id: profileIdString(json['id']),
      question: profileStrOrNull(json['question']) ?? '',
      allowMultiple: profileBool(json['allowMultiple']),
      closed: profileBool(json['closed']),
      closesAt: profileIntOrNull(json['closesAt']),
      totalVotes: profileIntOrNull(json['totalVotes']) ?? 0,
      voted: profileBool(json['voted']),
      options: options is List
          ? [
              for (final e in options)
                if (e is Map)
                  PollOption.fromJson(Map<String, dynamic>.from(e)),
            ]
          : const [],
    );
  }
}

/// 发起资格：仅官方/授权/内部账号（badge 非空，79_v2 v2canOfficial）。
bool canCreatePollOrActivity(String? badge) =>
    badge != null && badge.isNotEmpty;
