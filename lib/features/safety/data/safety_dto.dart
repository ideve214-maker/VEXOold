import 'package:flutter/foundation.dart';

import '../../profile/data/profile_dto.dart';

/// 安全 DTO（阶段3）：举报/申诉/隐私/会话。
/// 字段依据 25_safety.js、17_acct.js、21_cm.js、23_notif.js。
///
/// 铁律：举报不提交私聊明文。旧版 rpsubmit 会把用户勾选消息的
/// 解密明文放进 messageCopies 发给服务器——原生版禁止平移，
/// ReportInput 根本没有明文字段，只带 messageIds 引用；
/// TODO 服务端举报契约需改为不依赖明文副本（阶段5 发布阻断项）。

/// 举报原因（25_safety REPORT_REASONS）。旧版 body.reason 发中文标签。
enum ReportReason {
  spam('spam', '垃圾广告'),
  harassment('harassment', '骚扰辱骂'),
  abuse('abuse', '人身攻击'),
  illegal('illegal', '违法违规'),
  other('other', '其他');

  const ReportReason(this.code, this.label);
  final String code;
  final String label;
}

@immutable
class ReportInput {
  const ReportInput({
    required this.targetType,
    required this.targetId,
    required this.reason,
    this.detail = '',
    this.targetUserId,
    this.conversationId,
    this.messageIds = const [],
  });

  /// 旧版已见：post / message / conversation / user 等（TODO 枚举待样本）。
  final String targetType;
  final String targetId;
  final ReportReason reason;

  /// 补充说明，旧版上限 200 字。
  final String detail;
  final String? targetUserId;
  final String? conversationId;

  /// 勾选的消息 id 引用，上限 10（旧版 REPORT_MAX）。
  /// 只发 id，不发解密明文（见文件头铁律）。
  final List<String> messageIds;

  static const int maxMessageIds = 10;
  static const int maxDetailLength = 200;

  Map<String, dynamic> toJson() => {
    'targetType': targetType,
    'targetId': targetId,
    'reason': reason.label,
    'detail': detail.length > maxDetailLength
        ? detail.substring(0, maxDetailLength)
        : detail,
    if (targetUserId != null) 'targetUserId': userIdBody(targetUserId!),
    if (conversationId != null) 'context': {'conversationId': conversationId},
    if (messageIds.isNotEmpty)
      'messageIds': messageIds.take(maxMessageIds).toList(),
    // 故意没有 messageCopies：私聊明文不提交。
  };
}

@immutable
class AppealInput {
  const AppealInput({
    required this.kind,
    required this.related,
    required this.body,
    this.communityId,
    this.targetType,
    this.targetId,
  });

  /// 已证实 'community'（21_cm）；通知申诉 kind 由通知数据决定，TODO 枚举。
  final String kind;

  /// 关联对象 id（社区 id 等）。
  final String related;

  /// 申诉理由，服务器要求 4–4000 字（23_notif 注释）。
  final String body;
  final String? communityId;
  final String? targetType;
  final String? targetId;

  bool get bodyValid => body.trim().length >= 4 && body.length <= 4000;

  Map<String, dynamic> toJson() => {
    'kind': kind,
    'related': related,
    'body': body.trim(),
    if (communityId != null) 'communityId': communityId,
    if (targetType != null) 'target_type': targetType,
    if (targetId != null) 'target_id': targetId,
  };
}

/// 隐私设置（17_acct PRIV_DEF 与 pPriv 选项）。
@immutable
class PrivacySettings {
  const PrivacySettings({
    this.profileVisibility = 'everyone',
    this.friendRequests = 'everyone',
    this.showBirthday = true,
    this.showAge = true,
    this.showGender = true,
    this.searchable = true,
  });

  factory PrivacySettings.fromJson(Map<String, dynamic> json) =>
      PrivacySettings(
        profileVisibility:
            profileStrOrNull(json['profileVisibility']) ?? 'everyone',
        friendRequests: profileStrOrNull(json['friendRequests']) ?? 'everyone',
        showBirthday: json.containsKey('showBirthday')
            ? profileBool(json['showBirthday'])
            : true,
        showAge: json.containsKey('showAge')
            ? profileBool(json['showAge'])
            : true,
        showGender: json.containsKey('showGender')
            ? profileBool(json['showGender'])
            : true,
        searchable: json.containsKey('searchable')
            ? profileBool(json['searchable'])
            : true,
      );

  /// everyone / friends / private。
  final String profileVisibility;

  /// everyone / nobody。
  final String friendRequests;
  final bool showBirthday;
  final bool showAge;
  final bool showGender;
  final bool searchable;

  PrivacySettings copyWith({
    String? profileVisibility,
    String? friendRequests,
    bool? showBirthday,
    bool? showAge,
    bool? showGender,
    bool? searchable,
  }) => PrivacySettings(
    profileVisibility: profileVisibility ?? this.profileVisibility,
    friendRequests: friendRequests ?? this.friendRequests,
    showBirthday: showBirthday ?? this.showBirthday,
    showAge: showAge ?? this.showAge,
    showGender: showGender ?? this.showGender,
    searchable: searchable ?? this.searchable,
  );

  Map<String, dynamic> toJson() => {
    'profileVisibility': profileVisibility,
    'friendRequests': friendRequests,
    'showBirthday': showBirthday,
    'showAge': showAge,
    'showGender': showGender,
    'searchable': searchable,
  };

  @override
  bool operator ==(Object other) =>
      other is PrivacySettings &&
      other.profileVisibility == profileVisibility &&
      other.friendRequests == friendRequests &&
      other.showBirthday == showBirthday &&
      other.showAge == showAge &&
      other.showGender == showGender &&
      other.searchable == searchable;

  @override
  int get hashCode => Object.hash(
    profileVisibility,
    friendRequests,
    showBirthday,
    showAge,
    showGender,
    searchable,
  );
}

/// 登录会话（17_acct pSec：id/device/ip/createdAt/current）。
@immutable
class SessionDto {
  const SessionDto({
    required this.id,
    this.device,
    this.ip,
    this.createdAtRaw,
    this.current = false,
  });

  factory SessionDto.fromJson(Map<String, dynamic> json) => SessionDto(
    id: profileIdString(json['id']),
    device: profileStrOrNull(json['device']),
    ip: profileStrOrNull(json['ip']),
    createdAtRaw: json['createdAt'],
    current: profileBool(json['current']),
  );

  final String id;
  final String? device;
  final String? ip;

  /// TODO createdAt 类型未定型，原样保留。
  final Object? createdAtRaw;
  final bool current;

  @override
  bool operator ==(Object other) =>
      other is SessionDto &&
      other.id == id &&
      other.device == device &&
      other.ip == ip &&
      other.current == current;

  @override
  int get hashCode => Object.hash(id, device, ip, current);
}

/// 密码规则（17_acct chpw / 12_auth 注册同规则）：8–128 位含字母和数字。
bool isValidPassword(String password) =>
    password.length >= 8 &&
    password.length <= 128 &&
    RegExp(r'[A-Za-z]').hasMatch(password) &&
    RegExp(r'\d').hasMatch(password);
