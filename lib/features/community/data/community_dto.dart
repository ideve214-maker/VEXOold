import 'package:flutter/foundation.dart';

import '../../feed/data/post_dto.dart';
import '../../profile/data/profile_dto.dart';

/// 社区/频道 DTO 与权限纯逻辑（阶段4）。
///
/// 字段依据旧源码实际读取的键：
/// - 21_cm.js adoptCm：id/name/description/memberCount/joined/role/
///   channels[{id,name,kind,kindKey,isDefault}]/members[{...author,role}]/
///   owner/visibility/joinStatus/banned/cover|bg/avatar|cp；
/// - 21_cm.js loadChannelMessages/adoptChMsg：messages[{id,text,media,
///   author,createdAt,createdAtUtc}] + pins（消息 id 数组）；
/// - 21_cm.js loadCommunity 错误形态：error{code,message,isOwner,
///   appealable,communityId,communityName,reason,appealStatus,appeal}；
/// - 50_sheets.js cminv：invites[{id,code,revoked,uses,maxUses,expiresAt}]；
/// - 15_perm.js 权限表 RANK/CMP/canC/canManage/assignable 原样平移。
/// 未在旧源码出现过的字段不编造，原样保留在 raw，TODO 待脱敏样本。
///
/// 铁律语义：成员作者复用 AuthorDto，AI 内部账号头像不加 AI 角标；
/// 频道消息是社区公开内容（非私聊），与阶段5 E2EE 私聊无关。

/// 路径中的社区/频道/消息 id 只允许旧版已见形态，含特殊字符先拒绝。
/// TODO 待样本确认 ext: 等外部 id 能否进社区路径。
String checkedCommunityId(String id) {
  if (!RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(id)) {
    throw ArgumentError('Unsupported community id: $id');
  }
  return id;
}

/// 社区角色（15_perm.js RANK：所有者4 > 管理员3 > 版主2 > 成员1）。
/// 服务器 role 为中文字符串（adoptCm 原样存 c.role / m.role）；
/// 英文形态未在旧源码证实，解析时兼容但标 TODO。
enum CommunityRole {
  owner(4, '所有者'),
  admin(3, '管理员'),
  moderator(2, '版主'),
  member(1, '成员'),
  none(0, '');

  const CommunityRole(this.rank, this.label);
  final int rank;

  /// 发给服务器的 role 值（70_actions setrole 原样发中文）。
  final String label;

  static CommunityRole parse(Object? v) {
    switch (v) {
      case '所有者':
      case 'owner': // TODO 英文形态未证实，仅兼容
        return CommunityRole.owner;
      case '管理员':
      case 'admin':
        return CommunityRole.admin;
      case '版主':
      case 'moderator':
      case 'mod':
        return CommunityRole.moderator;
      case '成员':
      case 'member':
        return CommunityRole.member;
      default:
        return CommunityRole.none;
    }
  }
}

/// 社区动作与最低等级（15_perm.js CMP 原表）。
enum CommunityAction {
  post(1),
  postAnnounce(2),
  pinMsg(2),
  delMsg(2),
  atAll(3),
  addChannel(3),
  editChannel(3),
  delChannel(3),
  invite(2),
  kick(3),
  setMod(3),
  setAdmin(4),
  editInfo(3),
  dissolve(4);

  const CommunityAction(this.minRank);
  final int minRank;
}

/// canC：等级够且确实是成员（rank>0）。
bool canCommunity(CommunityRole role, CommunityAction action) =>
    role.rank >= action.minRank && role.rank > 0;

/// canManage：只能管理比自己等级低的人，且自己至少是管理员。
bool canManageMember(CommunityRole mine, CommunityRole target) =>
    mine.rank >= CommunityAction.kick.minRank && mine.rank > target.rank;

/// assignable：所有者可设管理员/版主/成员；管理员可设版主/成员；
/// 且对方必须比我低。不能把人设成所有者（旧版无此路径）。
List<CommunityRole> assignableRoles(CommunityRole mine, CommunityRole target) {
  if (!canManageMember(mine, target)) return const [];
  return mine == CommunityRole.owner
      ? const [
          CommunityRole.admin,
          CommunityRole.moderator,
          CommunityRole.member,
        ]
      : const [CommunityRole.moderator, CommunityRole.member];
}

enum CommunityVisibility {
  public('public'),
  private('private'),
  unknown('');

  const CommunityVisibility(this.queryValue);
  final String queryValue;

  static CommunityVisibility parse(Object? v) => switch (v) {
    'private' => CommunityVisibility.private,
    'public' => CommunityVisibility.public,
    _ => CommunityVisibility.unknown,
  };

  bool get isPrivate => this == CommunityVisibility.private;
}

/// 加入状态（adoptCm joinStatus / joined / pending / banned）。
enum CommunityJoinStatus { joined, pending, none }

enum ChannelKind {
  announce('announce'),
  text('text');

  const ChannelKind(this.queryValue);
  final String queryValue;

  /// adoptCm：kind==='公告' 或 kindKey==='announce' 为公告频道，其余文字。
  /// 创建频道回包 kind 可能回显请求值 'announce'，一并兼容。
  static ChannelKind parse(Map<String, dynamic> json) =>
      (json['kind'] == '公告' ||
          json['kind'] == 'announce' ||
          json['kindKey'] == 'announce')
      ? ChannelKind.announce
      : ChannelKind.text;
}

@immutable
class ChannelDto {
  const ChannelDto({
    required this.id,
    required this.name,
    this.kind = ChannelKind.text,
    this.isDefault = false,
    this.raw = const {},
  });

  factory ChannelDto.fromJson(Map<String, dynamic> json) => ChannelDto(
    id: profileIdString(json['id']),
    name: profileStrOrNull(json['name']) ?? '',
    kind: ChannelKind.parse(json),
    isDefault: profileBool(json['isDefault']),
    raw: Map<String, dynamic>.unmodifiable(json),
  );

  final String id;
  final String name;
  final ChannelKind kind;
  final bool isDefault;

  /// TODO 频道细字段（未读数/排序等）未证实，原样保留。
  final Map<String, dynamic> raw;

  ChannelDto copyWith({String? name}) => ChannelDto(
    id: id,
    name: name ?? this.name,
    kind: kind,
    isDefault: isDefault,
    raw: raw,
  );

  @override
  bool operator ==(Object other) =>
      other is ChannelDto &&
      other.id == id &&
      other.name == name &&
      other.kind == kind &&
      other.isDefault == isDefault;

  @override
  int get hashCode => Object.hash(id, name, kind, isDefault);
}

@immutable
class CommunityMemberDto {
  const CommunityMemberDto({required this.user, required this.role});

  factory CommunityMemberDto.fromJson(Map<String, dynamic> json) =>
      CommunityMemberDto(
        // members 项本身是 author 形态 + role（adoptCm rememberAuthor(m)）。
        user: AuthorDto.fromJson(json),
        role: CommunityRole.parse(json['role']),
      );

  final AuthorDto user;
  final CommunityRole role;

  String get userId => user.id;

  CommunityMemberDto copyWith({CommunityRole? role}) =>
      CommunityMemberDto(user: user, role: role ?? this.role);

  @override
  bool operator ==(Object other) =>
      other is CommunityMemberDto && other.user == user && other.role == role;

  @override
  int get hashCode => Object.hash(user, role);
}

@immutable
class CommunityDto {
  const CommunityDto({
    required this.id,
    required this.name,
    this.description = '',
    this.memberCount = 0,
    this.joined = false,
    this.myRole = CommunityRole.none,
    this.visibility = CommunityVisibility.unknown,
    this.joinStatus = CommunityJoinStatus.none,
    this.banned = false,
    this.cover,
    this.avatar,
    this.channels = const [],
    this.members = const [],
    this.owner,
    this.raw = const {},
  });

  factory CommunityDto.fromJson(Map<String, dynamic> json) {
    final joined = profileBool(json['joined']);
    final statusRaw = profileStrOrNull(json['joinStatus']);
    final status = statusRaw == 'pending'
        ? CommunityJoinStatus.pending
        : (statusRaw == 'joined' || joined)
        ? CommunityJoinStatus.joined
        : CommunityJoinStatus.none;
    List<T> parseList<T>(Object? v, T Function(Map<String, dynamic>) f) =>
        v is List
        ? List<T>.unmodifiable([
            for (final e in v)
              if (e is Map) f(Map<String, dynamic>.from(e)),
          ])
        : const [];
    return CommunityDto(
      id: profileIdString(json['id']),
      name: profileStrOrNull(json['name']) ?? '',
      description: profileStrOrNull(json['description']) ?? '',
      memberCount: profileIntOrNull(json['memberCount']) ?? 0,
      joined: joined,
      myRole: CommunityRole.parse(json['role']),
      visibility: CommunityVisibility.parse(json['visibility']),
      joinStatus: status,
      banned: profileBool(json['banned']),
      cover: profileStrOrNull(json['cover']) ?? profileStrOrNull(json['bg']),
      avatar: profileStrOrNull(json['avatar']) ?? profileStrOrNull(json['cp']),
      channels: parseList(json['channels'], ChannelDto.fromJson),
      members: parseList(json['members'], CommunityMemberDto.fromJson),
      owner: json['owner'] is Map
          ? AuthorDto.fromJson(Map<String, dynamic>.from(json['owner'] as Map))
          : null,
      raw: Map<String, dynamic>.unmodifiable(json),
    );
  }

  final String id;
  final String name;
  final String description;
  final int memberCount;
  final bool joined;

  /// 我的角色（c.role）；未加入为 none。
  final CommunityRole myRole;
  final CommunityVisibility visibility;
  final CommunityJoinStatus joinStatus;
  final bool banned;
  final String? cover;
  final String? avatar;
  final List<ChannelDto> channels;

  /// 成员列表（详情回包才有；列表回包可能为空，TODO 待样本）。
  final List<CommunityMemberDto> members;
  final AuthorDto? owner;

  /// TODO 社区细字段（创建时间/标签等）未证实，原样保留。
  final Map<String, dynamic> raw;

  bool get pending => joinStatus == CommunityJoinStatus.pending;
  bool get isPrivate => visibility.isPrivate;

  /// 发现列表按钮语义（30_tabs）：已加入 / 已申请 / 申请加入（私密）/ 加入。
  bool get canApply => !joined && !pending && isPrivate && !banned;
  bool get canJoinDirectly => !joined && !pending && !isPrivate && !banned;

  bool can(CommunityAction action) => joined && canCommunity(myRole, action);

  /// 频道发言（40_pages）：文字频道成员可发；公告频道版主以上。
  bool canPostIn(ChannelDto channel) =>
      joined &&
      canCommunity(
        myRole,
        channel.kind == ChannelKind.announce
            ? CommunityAction.postAnnounce
            : CommunityAction.post,
      );

  CommunityMemberDto? memberOf(String userId) {
    for (final m in members) {
      if (m.userId == userId) return m;
    }
    return null;
  }

  CommunityDto copyWith({
    String? name,
    String? description,
    int? memberCount,
    bool? joined,
    CommunityRole? myRole,
    CommunityJoinStatus? joinStatus,
    bool? banned,
    String? cover,
    String? avatar,
    List<ChannelDto>? channels,
    List<CommunityMemberDto>? members,
  }) => CommunityDto(
    id: id,
    name: name ?? this.name,
    description: description ?? this.description,
    memberCount: memberCount ?? this.memberCount,
    joined: joined ?? this.joined,
    myRole: myRole ?? this.myRole,
    visibility: visibility,
    joinStatus: joinStatus ?? this.joinStatus,
    banned: banned ?? this.banned,
    cover: cover ?? this.cover,
    avatar: avatar ?? this.avatar,
    channels: channels ?? this.channels,
    members: members ?? this.members,
    owner: owner,
    raw: raw,
  );

  @override
  bool operator ==(Object other) =>
      other is CommunityDto &&
      other.id == id &&
      other.name == name &&
      other.description == description &&
      other.memberCount == memberCount &&
      other.joined == joined &&
      other.myRole == myRole &&
      other.visibility == visibility &&
      other.joinStatus == joinStatus &&
      other.banned == banned &&
      other.cover == cover &&
      other.avatar == avatar &&
      listEquals(other.channels, channels) &&
      listEquals(other.members, members);

  @override
  int get hashCode => Object.hash(
    id,
    name,
    description,
    memberCount,
    joined,
    myRole,
    visibility,
    joinStatus,
    banned,
    cover,
    avatar,
    Object.hashAll(channels),
    Object.hashAll(members),
  );
}

/// 邀请码（50_sheets cminv 实际读取的键）。
@immutable
class CommunityInviteDto {
  const CommunityInviteDto({
    required this.id,
    required this.code,
    this.revoked = false,
    this.uses = 0,
    this.maxUses,
    this.expiresAt,
    this.raw = const {},
  });

  factory CommunityInviteDto.fromJson(Map<String, dynamic> json) =>
      CommunityInviteDto(
        id: profileIdString(json['id']),
        code: profileStrOrNull(json['code']) ?? '',
        revoked: profileBool(json['revoked']),
        uses: profileIntOrNull(json['uses']) ?? 0,
        maxUses: profileIntOrNull(json['maxUses']),
        // expiresAt 旧版 new Date(i.expiresAt)，数字毫秒或日期串都可能。
        expiresAt: _timeMs(json['expiresAt']),
        raw: Map<String, dynamic>.unmodifiable(json),
      );

  final String id;
  final String code;
  final bool revoked;
  final int uses;

  /// null = 不限次（旧版显示 ∞）。
  final int? maxUses;
  final int? expiresAt;
  final Map<String, dynamic> raw;

  bool get exhausted => maxUses != null && uses >= maxUses!;

  CommunityInviteDto copyWith({bool? revoked}) => CommunityInviteDto(
    id: id,
    code: code,
    revoked: revoked ?? this.revoked,
    uses: uses,
    maxUses: maxUses,
    expiresAt: expiresAt,
    raw: raw,
  );

  @override
  bool operator ==(Object other) =>
      other is CommunityInviteDto &&
      other.id == id &&
      other.code == code &&
      other.revoked == revoked &&
      other.uses == uses &&
      other.maxUses == maxUses &&
      other.expiresAt == expiresAt;

  @override
  int get hashCode => Object.hash(id, code, revoked, uses, maxUses, expiresAt);
}

int? _timeMs(Object? v) {
  if (v is num) return v.toInt();
  if (v is String) {
    final n = int.tryParse(v);
    if (n != null) return n;
    return DateTime.tryParse(v)?.millisecondsSinceEpoch;
  }
  return null;
}

/// 频道消息（21_cm adoptChMsg）。
@immutable
class ChannelMessageDto {
  const ChannelMessageDto({
    required this.id,
    this.author,
    this.text = '',
    this.media,
    this.createdAtMs,
    this.pending = false,
    this.raw = const {},
  });

  factory ChannelMessageDto.fromJson(
    Map<String, dynamic> json,
  ) => ChannelMessageDto(
    id: profileIdString(json['id']),
    author: json['author'] is Map
        ? AuthorDto.fromJson(Map<String, dynamic>.from(json['author'] as Map))
        : null,
    text: profileStrOrNull(json['text']) ?? '',
    // media 内部细字段旧版原样透传渲染（cbMedia），TODO 待样本定型。
    media: json['media'] is Map
        ? Map<String, dynamic>.unmodifiable(
            (json['media'] as Map).map((k, v) => MapEntry(k.toString(), v)),
          )
        : null,
    createdAtMs: _timeMs(json['createdAt']) ?? _timeMs(json['createdAtUtc']),
    raw: Map<String, dynamic>.unmodifiable(json),
  );

  final String id;
  final AuthorDto? author;
  final String text;
  final Map<String, dynamic>? media;
  final int? createdAtMs;

  /// 本地乐观发送中的临时消息（id 为 tmp- 前缀，服务器确认后替换）。
  final bool pending;
  final Map<String, dynamic> raw;

  bool isMine(String accountId) => author?.id == accountId;

  @override
  bool operator ==(Object other) =>
      other is ChannelMessageDto &&
      other.id == id &&
      other.author == author &&
      other.text == text &&
      other.createdAtMs == createdAtMs &&
      other.pending == pending;

  @override
  int get hashCode => Object.hash(id, author, text, createdAtMs, pending);
}

/// GET /api/channels/:id/messages 回包。
///
/// 旧版 loadChannelMessages 不带分页参数、回包只读 messages + pins；
/// 分页契约（cursor 参数名/nextCursor 字段）未证实，TODO 阶段4联调
/// 时以脱敏样本定型。这里按信息流同一约定解析 nextCursor，
/// 没有该字段时 hasMore=false，不凭空翻页。
@immutable
class ChannelMessagesResult {
  const ChannelMessagesResult({
    this.messages = const [],
    this.pins = const [],
    this.nextCursor,
  });

  factory ChannelMessagesResult.fromJson(Map<String, dynamic> json) {
    final cursor = json['nextCursor'];
    return ChannelMessagesResult(
      messages: json['messages'] is List
          ? List<ChannelMessageDto>.unmodifiable([
              for (final e in json['messages'] as List)
                if (e is Map)
                  ChannelMessageDto.fromJson(Map<String, dynamic>.from(e)),
            ])
          : const [],
      pins: json['pins'] is List
          ? List<String>.unmodifiable([
              for (final e in json['pins'] as List) profileIdString(e),
            ])
          : const [],
      nextCursor: cursor == null || cursor == '' ? null : cursor.toString(),
    );
  }

  final List<ChannelMessageDto> messages;

  /// 置顶消息 id（旧版 S.channelPins）。
  final List<String> pins;
  final String? nextCursor;

  bool get hasMore => nextCursor != null;
}

enum CommunityGoneKind { takenDown, banned, gone }

/// 社区不可访问信息（21_cm loadCommunity 错误形态 + cmGoneText）。
@immutable
class CommunityGoneInfo {
  const CommunityGoneInfo({
    required this.communityId,
    required this.status,
    this.code = '',
    this.message = '',
    this.isOwner = false,
    this.appealable = false,
    this.communityName = '',
    this.reason = '',
    this.appealStatus,
  });

  factory CommunityGoneInfo.fromError(
    String communityId,
    int status,
    Map<String, dynamic> json,
  ) {
    final e = json['error'] is Map
        ? Map<String, dynamic>.from(json['error'] as Map)
        : const <String, dynamic>{};
    return CommunityGoneInfo(
      communityId: profileStrOrNull(e['communityId']) ?? communityId,
      status: status,
      code: profileStrOrNull(e['code']) ?? '',
      message: profileStrOrNull(e['message']) ?? '',
      isOwner: profileBool(e['isOwner']),
      appealable: profileBool(e['appealable']),
      communityName: profileStrOrNull(e['communityName']) ?? '',
      reason: profileStrOrNull(e['reason']) ?? '',
      appealStatus: profileStrOrNull(e['appealStatus']),
    );
  }

  final String communityId;
  final int status;
  final String code;
  final String message;
  final bool isOwner;
  final bool appealable;
  final String communityName;
  final String reason;
  final String? appealStatus;

  CommunityGoneKind get kind {
    final t = '$code $message';
    if (RegExp(
      r'TAKEN|TAKEDOWN|SUSPEND|DISABLED|下架|停用',
      caseSensitive: false,
    ).hasMatch(t)) {
      return CommunityGoneKind.takenDown;
    }
    if (code == 'BANNED') return CommunityGoneKind.banned;
    return CommunityGoneKind.gone;
  }

  /// 是否从本地列表移除（cmGoneHandle：404/410 移除；
  /// 403 仅下架时移除，封禁保留条目显示状态）。
  bool get shouldDropFromList =>
      status != 403 || kind == CommunityGoneKind.takenDown;

  /// 用户可见说明（照 cmGoneText 原文案）。
  String get userMessage => switch (kind) {
    CommunityGoneKind.takenDown =>
      isOwner && appealStatus == 'pending'
          ? '该社区因存在问题已被管理员下架，你的申诉正在处理中。'
          : isOwner && appealable
          ? '该社区因存在问题已被管理员下架。你可以提交申诉，说明情况后等待管理员处理。'
          : '该社区因存在问题已被管理员下架，暂时无法访问。如果你是社区所有者，可以在本页或「通知」里提交申诉。',
    CommunityGoneKind.banned => message.isNotEmpty ? message : '你已被这个社区封禁',
    CommunityGoneKind.gone => '该社区不存在或已被删除。',
  };

  CommunityGoneInfo copyWith({bool? appealable, String? appealStatus}) =>
      CommunityGoneInfo(
        communityId: communityId,
        status: status,
        code: code,
        message: message,
        isOwner: isOwner,
        appealable: appealable ?? this.appealable,
        communityName: communityName,
        reason: reason,
        appealStatus: appealStatus ?? this.appealStatus,
      );
}

/// 创建社区入参（70_actions mkcm：名称 2–20 字、简介 ≤80 字）。
@immutable
class CreateCommunityInput {
  const CreateCommunityInput({
    required this.name,
    this.description = '',
    this.visibility = CommunityVisibility.public,
  });

  final String name;
  final String description;
  final CommunityVisibility visibility;

  /// 返回校验错误文案，合法为 null（照旧版提示）。
  String? validate() {
    final n = name.trim();
    if (n.runes.length < 2 || n.runes.length > 20) return '名称需要 2 到 20 个字';
    if (description.trim().runes.length > 80) return '简介最多 80 字';
    return null;
  }

  Map<String, dynamic> toJson() => {
    'name': name.trim(),
    'description': description.trim(),
    'visibility': visibility == CommunityVisibility.private
        ? 'private'
        : 'public',
  };
}

/// 编辑社区入参（cmedit2 名称/简介；saveCmLook 封面/头像）。
/// 只发送非 null 字段，避免覆盖未改项。
@immutable
class EditCommunityInput {
  const EditCommunityInput({
    this.name,
    this.description,
    this.cover,
    this.avatar,
  });

  final String? name;
  final String? description;

  /// 封面/头像：媒体 id 或内置样板路径，空串 = 恢复默认（saveCmLook）。
  final String? cover;
  final String? avatar;

  String? validate() {
    if (name != null) {
      final n = name!.trim();
      if (n.runes.length < 2 || n.runes.length > 20) return '名称需要 2 到 20 个字';
    }
    if (description != null && description!.trim().runes.length > 80) {
      return '简介最多 80 字';
    }
    return null;
  }

  Map<String, dynamic> toJson() => {
    if (name != null) 'name': name!.trim(),
    if (description != null) 'description': description!.trim(),
    if (cover != null) 'cover': cover,
    if (avatar != null) 'avatar': avatar,
  };
}

/// 创建频道入参（70_actions mkch：联网版名称 1–20 字）。
@immutable
class CreateChannelInput {
  const CreateChannelInput({required this.name, this.kind = ChannelKind.text});

  final String name;
  final ChannelKind kind;

  String? validate() {
    final n = name.trim();
    if (n.runes.isEmpty || n.runes.length > 20) return '频道名需要 1 到 20 个字';
    return null;
  }

  Map<String, dynamic> toJson() => {
    'name': name.trim(),
    'kind': kind.queryValue,
  };
}
