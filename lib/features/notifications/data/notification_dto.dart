import 'package:flutter/foundation.dart';

import '../../../core/i18n/i18n.dart';
import '../../chat/data/chat_dto.dart'
    show chatBool, chatIdString, chatIntOrNull, chatStrOrNull;

/// 通知 DTO 与跳转目标解析（阶段5）。
///
/// 字段依据 23_notif.js 实读：
/// - adoptNotif：{id,title,body,actor{id},appealable,data/meta,createdAt,
///   read,kind,refType,refId}；
/// - notifRoute：refType post/user/conversation/community/project/
///   activity/message_request → 对应跳转；其余打开详情；
/// - notifAppeal：appealable 或 kind=community_takedown 可申诉，
///   target_type/target_id 在 data 内（多形态兼容）；
/// - NOTIF_ACT：repost/save/favorite 标题改写「昵称 转发/收藏了你的帖子」。
/// 未在旧源码出现的 kind/refType 取值不编造，未知走详情兜底。

enum NotificationTargetKind {
  post,
  user,
  conversation,
  community,
  project,
  activity,
  messageRequests,
  detail,
}

/// 跳转目标：kind + 目标 id + 按钮文案（notifRoute label 实读）。
@immutable
class NotificationTarget {
  const NotificationTarget(this.kind, this.id, this.label);

  final NotificationTargetKind kind;
  final String id;
  final String label;

  @override
  bool operator ==(Object other) =>
      other is NotificationTarget && other.kind == kind && other.id == id;

  @override
  int get hashCode => Object.hash(kind, id);
}

@immutable
class AppealInfo {
  const AppealInfo({
    required this.targetType,
    required this.targetId,
    this.name = '',
    this.reason = '',
  });

  final String targetType;
  final String targetId;
  final String name;
  final String reason;
}

@immutable
class AppNotification {
  const AppNotification({
    required this.id,
    this.title = '',
    this.body = '',
    this.actorId = '',
    this.actorName = '',
    this.kind = '',
    this.refType,
    this.refId,
    this.read = false,
    this.appealable = false,
    this.data,
    this.createdAt,
  });

  final String id;
  final String title;
  final String body;
  final String actorId;
  final String actorName;

  /// kind 原文（如 repost/save/community_takedown），取值不穷举。
  final String kind;
  final String? refType;
  final String? refId;
  final bool read;
  final bool appealable;

  /// data/meta 原始形态（申诉信息来源），细字段按 notifAppeal 读取。
  final Map<String, dynamic>? data;
  final int? createdAt;

  bool get unread => !read;

  /// 标题改写（NOTIF_ACT 实读）：有发起人时「昵称 转发了你的帖子」，
  /// 无发起人时「有人转发了你的帖子」兜底。
  String get displayTitle {
    const act = {'repost': '转发了你的帖子', 'save': '收藏了你的帖子', 'favorite': '收藏了你的帖子'};
    final verb = act[kind];
    if (verb != null && actorName.isNotEmpty) return '$actorName ${tr(verb)}';
    if (title.isNotEmpty) return title;
    if (verb != null) return trf('有人{0}', [tr(verb)]);
    return body.isNotEmpty ? body : tr('新通知');
  }

  String get displayBody => title.isNotEmpty ? body : '';

  /// 跳转目标解析（notifRoute 实读）；community 可申诉时不直跳社区，
  /// 走详情申诉（notifRoute community 分支条件）。
  NotificationTarget get target {
    final t = refType;
    final id = refId;
    if (t == null || id == null || id.isEmpty) {
      return NotificationTarget(NotificationTargetKind.detail, this.id, '查看详情');
    }
    return switch (t) {
      'post' => NotificationTarget(NotificationTargetKind.post, id, '查看帖子'),
      'user' => NotificationTarget(NotificationTargetKind.user, id, '查看主页'),
      'conversation' => NotificationTarget(
        NotificationTargetKind.conversation,
        id,
        '打开会话',
      ),
      'community' when appeal == null => NotificationTarget(
        NotificationTargetKind.community,
        id,
        '打开社区',
      ),
      'project' => NotificationTarget(
        NotificationTargetKind.project,
        id,
        '查看项目',
      ),
      'activity' => NotificationTarget(
        NotificationTargetKind.activity,
        id,
        '查看活动',
      ),
      'message_request' => NotificationTarget(
        NotificationTargetKind.messageRequests,
        id,
        '查看消息请求',
      ),
      _ => NotificationTarget(NotificationTargetKind.detail, this.id, '查看详情'),
    };
  }

  /// 申诉信息（notifAppeal 实读多形态兼容）；不可申诉为 null。
  AppealInfo? get appeal {
    final d = data ?? const <String, dynamic>{};
    final ok =
        appealable || chatBool(d['appealable']) || kind == 'community_takedown';
    if (!ok) return null;
    final appealMap = d['appeal'] is Map
        ? Map<String, dynamic>.from(d['appeal'] as Map)
        : const <String, dynamic>{};
    var tt =
        (d['target_type'] ??
                d['targetType'] ??
                appealMap['kind'] ??
                (kind == 'community_takedown'
                    ? 'community'
                    : (refType ?? 'other')))
            .toString();
    if (tt == 'community_takedown') tt = 'community';
    final raw =
        d['target_id'] ??
        d['targetId'] ??
        d['communityId'] ??
        d['community_id'] ??
        appealMap['related'] ??
        refId ??
        '';
    final tid = raw.toString().replaceFirst(
      RegExp(r'^community:', caseSensitive: false),
      '',
    );
    return AppealInfo(
      targetType: tt,
      targetId: tid,
      name: (d['name'] ?? d['communityName'] ?? '').toString(),
      reason: (d['reason'] ?? '').toString(),
    );
  }

  AppNotification copyWith({bool? read}) => AppNotification(
    id: id,
    title: title,
    body: body,
    actorId: actorId,
    actorName: actorName,
    kind: kind,
    refType: refType,
    refId: refId,
    read: read ?? this.read,
    appealable: appealable,
    data: data,
    createdAt: createdAt,
  );

  factory AppNotification.fromJson(Map<String, dynamic> json) {
    final actor = json['actor'] is Map
        ? Map<String, dynamic>.from(json['actor'] as Map)
        : null;
    final dataRaw = json['data'] ?? json['meta'];
    final data = dataRaw is Map ? Map<String, dynamic>.from(dataRaw) : null;
    return AppNotification(
      id: chatIdString(json['id']),
      title: json['title']?.toString() ?? '',
      body: json['body']?.toString() ?? '',
      actorId: actor == null ? '' : chatIdString(actor['id']),
      actorName:
          actor?['displayName']?.toString() ??
          actor?['username']?.toString() ??
          '',
      kind: json['kind']?.toString() ?? '',
      refType: chatStrOrNull(json['refType']),
      refId: chatStrOrNull(json['refId']),
      read: chatBool(json['read']),
      appealable: chatBool(json['appealable']) || chatBool(data?['appealable']),
      data: data,
      createdAt: chatIntOrNull(json['createdAt']),
    );
  }

  @override
  bool operator ==(Object other) =>
      other is AppNotification && other.id == id && other.read == read;

  @override
  int get hashCode => Object.hash(id, read);
}
