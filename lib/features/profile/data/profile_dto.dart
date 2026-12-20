import 'package:flutter/foundation.dart';

import '../../feed/data/post_dto.dart';

/// 个人资料 DTO（阶段3）。
///
/// 字段依据旧源码实际读取的键：
/// - 17_acct.js applyUser：user.id/username/vip/badge，
///   user.profile.{displayName,bio,gender,birthday,avatar{letter,color,image},cover}；
/// - 19_feed.js rememberAuthor：扁平形态 displayName/username/avatar/vip/badge/ai/cover；
/// - 24_friends.js loadUserCard：user.riskNotice / user.risky，资料不可见时
///   error.code / error.message；
/// - 13_vip.js：/api/vip/me 的 vip.active 与 entitlements{key:{enabled,value}}。
/// 两种形态（嵌套 profile / 扁平）都兼容；未在旧源码出现过的字段不编造，
/// 未知细字段 TODO 待脱敏样本定型。
///
/// 铁律语义：AI 内部账号头像不加 AI 角标（本 DTO 不提供任何角标字段）；
/// badge == 'internal' 时资料页保留「官方内部账号」文字标签
/// （79h_aibadge.js internalTag，自己的主页不显示，由 UI 结合 isSelf 判断）。

String profileIdString(Object? v) {
  if (v == null) return '';
  if (v is num) {
    return v == v.roundToDouble() ? v.toInt().toString() : v.toString();
  }
  return v.toString();
}

int? profileIntOrNull(Object? v) {
  if (v is num) return v.toInt();
  if (v is String) return int.tryParse(v);
  return null;
}

bool profileBool(Object? v) => v == true || v == 1 || v == 'true';

String? profileStrOrNull(Object? v) =>
    v == null ? null : (v is String ? (v.isEmpty ? null : v) : v.toString());

/// 关系类接口的 userId 入参：旧版 friends/blocks 用 Number(v)，
/// follows 用 Number(v)||v。数字 id 发数字、非数字原样发字符串。
Object userIdBody(String id) => int.tryParse(id) ?? id;

/// 路径中的用户 id 只允许旧版已见形态，含特殊字符先拒绝不拼非法路径。
/// TODO 待样本确认 ext: 等外部 id 能否进 /api/users/:id。
String checkedUserId(String id) {
  if (!RegExp(r'^[A-Za-z0-9_-]+$').hasMatch(id)) {
    throw ArgumentError('Unsupported user id: $id');
  }
  return id;
}

@immutable
class ProfileCounts {
  const ProfileCounts({this.posts, this.following, this.followers});

  /// 帖子总数（GET /api/posts?author= 的 total）；null = 未加载，不显示假数。
  final int? posts;
  final int? following;
  final int? followers;

  ProfileCounts copyWith({int? posts, int? following, int? followers}) =>
      ProfileCounts(
        posts: posts ?? this.posts,
        following: following ?? this.following,
        followers: followers ?? this.followers,
      );

  @override
  bool operator ==(Object other) =>
      other is ProfileCounts &&
      other.posts == posts &&
      other.following == following &&
      other.followers == followers;

  @override
  int get hashCode => Object.hash(posts, following, followers);
}

@immutable
class ProfileDto {
  const ProfileDto({
    required this.id,
    this.username,
    this.displayName,
    this.bio,
    this.gender,
    this.birthday,
    this.avatarLetter,
    this.avatarColor,
    this.avatarImage,
    this.cover,
    this.vip = false,
    this.badge,
    this.ai = false,
    this.riskNotice,
    this.risky = false,
    this.followedByMe,
    this.blockedByMe = false,
    this.counts = const ProfileCounts(),
    this.hidden = false,
    this.hiddenCode,
    this.hiddenMessage,
  });

  factory ProfileDto.fromUserJson(Map<String, dynamic> json) {
    final profile = json['profile'] is Map
        ? Map<String, dynamic>.from(json['profile'] as Map)
        : const <String, dynamic>{};
    // 头像解析复用 AuthorDto（rememberAuthor 优先级）；嵌套形态把
    // profile.displayName/avatar/cover 提到顶层再解析。
    final author = AuthorDto.fromJson({
      ...json,
      if (profile['displayName'] != null) 'displayName': profile['displayName'],
      if (profile['avatar'] != null) 'avatar': profile['avatar'],
      if (profile.containsKey('cover')) 'cover': profile['cover'],
    });
    return ProfileDto(
      id: author.id,
      username: author.username,
      displayName: author.displayName,
      bio: profileStrOrNull(profile['bio']) ?? profileStrOrNull(json['bio']),
      gender:
          profileStrOrNull(profile['gender']) ??
          profileStrOrNull(json['gender']),
      birthday:
          profileStrOrNull(profile['birthday']) ??
          profileStrOrNull(json['birthday']),
      avatarLetter: author.avatarLetter,
      avatarColor: author.avatarColor,
      avatarImage: author.avatarImage,
      cover: author.cover,
      vip: author.vip,
      badge: author.badge,
      ai: author.ai,
      riskNotice: profileStrOrNull(json['riskNotice']),
      risky: profileBool(json['risky']),
      // TODO followedByMe 只在 follows 列表项上证实（19_feed loadFollowList），
      // users/:id 回包是否带此字段未证实；带了才解析，没有保持 null。
      followedByMe: json.containsKey('followedByMe')
          ? profileBool(json['followedByMe'])
          : null,
    );
  }

  /// 资料不可见（隐私/拉黑/不存在，旧版 loadUserCard 的 hidden 形态）。
  factory ProfileDto.hidden(String id, {String? code, String? message}) =>
      ProfileDto(
        id: id,
        hidden: true,
        hiddenCode: code,
        hiddenMessage: message ?? '该用户资料不可见',
      );

  final String id;
  final String? username;
  final String? displayName;
  final String? bio;
  final String? gender;

  /// TODO 生日格式未定型（旧版原样存取），保持字符串透传。
  final String? birthday;
  final String? avatarLetter;
  final String? avatarColor;
  final String? avatarImage;
  final String? cover;
  final bool vip;
  final String? badge;

  /// AI 内部账号标记（author.ai === true）。只用于逻辑判断（如拦截私信），
  /// 头像不加 AI 角标。
  final bool ai;
  final String? riskNotice;
  final bool risky;

  /// 我是否关注 TA；null = 未知（未加载关系），UI 不得按 false 渲染。
  final bool? followedByMe;

  /// 本地状态：我是否已拉黑 TA（由黑名单同步，非资料回包字段）。
  final bool blockedByMe;
  final ProfileCounts counts;
  final bool hidden;
  final String? hiddenCode;
  final String? hiddenMessage;

  bool get isInternal => ai || badge == 'internal';

  /// 「官方内部账号」文字标签：仅 badge == 'internal' 时有
  /// （与 AuthorDto.officialInternalLabel 同语义；自己的主页不显示）。
  String? get officialInternalLabel => badge == 'internal' ? '官方内部账号' : null;

  String get displayLabel => displayName ?? username ?? id;

  /// 风险提示文案（照 loadUserCard：riskNotice 优先，risky 给固定文案）。
  String? get riskLabel =>
      riskNotice ?? (risky ? '这个账号近期被多人举报。请核实对方身份，不要轻信转账、投资或私下链接。' : null);

  AuthorDto toAuthor() => AuthorDto(
    id: id,
    displayName: displayName,
    username: username,
    avatarLetter: avatarLetter,
    avatarColor: avatarColor,
    avatarImage: avatarImage,
    cover: cover,
    vip: vip,
    badge: badge,
    ai: ai,
  );

  ProfileDto copyWith({
    String? displayName,
    String? bio,
    String? gender,
    String? birthday,
    String? avatarImage,
    String? cover,
    bool? vip,
    bool? followedByMe,
    bool? blockedByMe,
    ProfileCounts? counts,
  }) => ProfileDto(
    id: id,
    username: username,
    displayName: displayName ?? this.displayName,
    bio: bio ?? this.bio,
    gender: gender ?? this.gender,
    birthday: birthday ?? this.birthday,
    avatarLetter: avatarLetter,
    avatarColor: avatarColor,
    avatarImage: avatarImage ?? this.avatarImage,
    cover: cover ?? this.cover,
    vip: vip ?? this.vip,
    badge: badge,
    ai: ai,
    riskNotice: riskNotice,
    risky: risky,
    followedByMe: followedByMe ?? this.followedByMe,
    blockedByMe: blockedByMe ?? this.blockedByMe,
    counts: counts ?? this.counts,
    hidden: hidden,
    hiddenCode: hiddenCode,
    hiddenMessage: hiddenMessage,
  );

  @override
  bool operator ==(Object other) =>
      other is ProfileDto &&
      other.id == id &&
      other.username == username &&
      other.displayName == displayName &&
      other.bio == bio &&
      other.gender == gender &&
      other.birthday == birthday &&
      other.avatarLetter == avatarLetter &&
      other.avatarColor == avatarColor &&
      other.avatarImage == avatarImage &&
      other.cover == cover &&
      other.vip == vip &&
      other.badge == badge &&
      other.ai == ai &&
      other.riskNotice == riskNotice &&
      other.risky == risky &&
      other.followedByMe == followedByMe &&
      other.blockedByMe == blockedByMe &&
      other.counts == counts &&
      other.hidden == hidden &&
      other.hiddenCode == hiddenCode &&
      other.hiddenMessage == hiddenMessage;

  @override
  int get hashCode => Object.hashAll([
    id,
    username,
    displayName,
    bio,
    gender,
    birthday,
    avatarLetter,
    avatarColor,
    avatarImage,
    cover,
    vip,
    badge,
    ai,
    riskNotice,
    risky,
    followedByMe,
    blockedByMe,
    counts,
    hidden,
    hiddenCode,
    hiddenMessage,
  ]);
}

/// GET /api/vip/me 回包（13_vip.js）。客户端只读服务端结论，
/// 不能自己打开 VIP（vipFlag 语义）。
@immutable
class VipStatusDto {
  const VipStatusDto({
    this.active = false,
    this.vipRaw = const {},
    this.entitlements = const {},
  });

  factory VipStatusDto.fromJson(Map<String, dynamic> json) {
    final vip = json['vip'] is Map
        ? Map<String, dynamic>.unmodifiable(
            (json['vip'] as Map).map((k, v) => MapEntry(k.toString(), v)),
          )
        : const <String, dynamic>{};
    final ent = json['entitlements'] is Map
        ? Map<String, dynamic>.unmodifiable(
            (json['entitlements'] as Map).map(
              (k, v) => MapEntry(k.toString(), v),
            ),
          )
        : const <String, dynamic>{};
    return VipStatusDto(
      active: profileBool(vip['active']),
      vipRaw: vip,
      entitlements: ent,
    );
  }

  final bool active;

  /// TODO vip 对象细字段（到期时间/套餐名等）未定型，原样保留。
  final Map<String, dynamic> vipRaw;

  /// TODO 权益细字段原样保留；已证实读取 enabled / value。
  final Map<String, dynamic> entitlements;

  /// 照 vipFlag：vip.active 且 entitlements[key].enabled 才算有效。
  bool flag(String key) {
    if (!active) return false;
    final e = entitlements[key];
    return e is Map && profileBool(e['enabled']);
  }

  bool get badgeOn => flag('vip_badge');
  bool get decorationOn => flag('profile_decoration');

  /// 收藏额度（14_saved savedLimit）；无权益时 null，上层回落 Basic 20。
  int? get savedItemsLimit {
    final e = entitlements['personal_saved_items_plus'];
    if (e is Map && e['value'] is num) return (e['value'] as num).toInt();
    return null;
  }
}

/// 编辑资料入参（POST /api/me/profile，70_actions savep 字段）。
@immutable
class EditProfileInput {
  const EditProfileInput({
    required this.displayName,
    this.bio = '',
    this.gender = '',
    this.birthday = '',
    this.avatarColor,
    this.avatarLetter,
  });

  final String displayName;
  final String bio;
  final String gender;
  final String birthday;
  final String? avatarColor;
  final String? avatarLetter;

  Map<String, dynamic> toJson() => {
    'displayName': displayName,
    'bio': bio,
    'gender': gender,
    'birthday': birthday,
    'avatar': {
      'kind': 'color',
      if (avatarColor != null) 'color': avatarColor,
      'letter':
          avatarLetter ??
          (displayName.isEmpty
              ? '我'
              : String.fromCharCode(displayName.runes.first)),
    },
  };
}

/// 头像/封面入参（POST /api/me/look，17_acct saveMyLook：
/// avatarImage / cover，媒体 id 或内置样板路径，空串 = 恢复默认）。
@immutable
class LookInput {
  const LookInput({this.avatarImage, this.cover});

  final String? avatarImage;
  final String? cover;

  Map<String, dynamic> toJson() => {
    if (avatarImage != null) 'avatarImage': avatarImage,
    if (cover != null) 'cover': cover,
  };
}
