import 'package:flutter/foundation.dart';
import '../../../core/i18n/i18n.dart';

/// 帖子与作者 DTO。
///
/// 字段依据旧源码 19_feed.js 的 adoptPost / rememberAuthor 实际读取的键，
/// 与实施文档 5.1「DTO 已见字段」清单一致。未在旧源码出现过的字段不编造；
/// media / poll / activity / tagged / boost 的内部细字段旧版按原样透传渲染，
/// 这里同样原样保留（不可变副本），细字段契约 TODO：等脱敏真实样本后定型。
///
/// 并行契约：P2-C/D UI 线按本文件字段名对接，不要改名。

String _idString(Object? v) {
  if (v == null) return '';
  if (v is num) {
    // 数字 ID 与字符串 ID 统一成字符串；整数值 double 不带 .0。
    return v == v.roundToDouble() ? v.toInt().toString() : v.toString();
  }
  return v.toString();
}

int? _intOrNull(Object? v) {
  if (v is num) return v.toInt();
  if (v is String) return int.tryParse(v);
  return null;
}

bool _bool(Object? v) => v == true || v == 1 || v == 'true';

String? _strOrNull(Object? v) =>
    v == null ? null : (v is String ? (v.isEmpty ? null : v) : v.toString());

Map<String, dynamic> _mapCopy(Object? v) => v is Map
    ? Map<String, dynamic>.unmodifiable(
        v.map((k, value) => MapEntry(k.toString(), value)),
      )
    : const {};

List<dynamic> _listCopy(Object? v) =>
    v is List ? List<dynamic>.unmodifiable(v) : const [];

/// 作者。头像解析照 rememberAuthor：
/// 普通作者 avatar.letter/color/image；外部作者（id 以 ext: 开头）依次
/// avatar.path → avatar.image → avatar.url → avatar（字符串）→ avatarUrl
/// → avatar_url → avatar.fallback。
@immutable
class AuthorDto {
  const AuthorDto({
    required this.id,
    this.displayName,
    this.username,
    this.avatarLetter,
    this.avatarColor,
    this.avatarImage,
    this.avatarFallback,
    this.cover,
    this.vip = false,
    this.badge,
    this.ai = false,
  });

  factory AuthorDto.fromJson(Map<String, dynamic> json) {
    final id = _idString(json['id']);
    final avatarRaw = json['avatar'];
    final avatar = avatarRaw is Map ? avatarRaw : null;
    String? pick(Object? v) => _strOrNull(v);
    String? image;
    if (id.startsWith('ext:')) {
      image =
          pick(avatar?['path']) ??
          pick(avatar?['image']) ??
          pick(avatar?['url']) ??
          (avatarRaw is String ? pick(avatarRaw) : null) ??
          pick(json['avatarUrl']) ??
          pick(json['avatar_url']) ??
          pick(avatar?['fallback']);
    } else {
      image =
          pick(avatar?['image']) ??
          pick(avatar?['path']) ??
          pick(avatar?['url']) ??
          (avatarRaw is String ? pick(avatarRaw) : null);
    }
    final name =
        _strOrNull(json['displayName']) ?? _strOrNull(json['username']);
    final letter =
        _strOrNull(avatar?['letter']) ??
        (name == null || name.isEmpty
            ? '用'
            : String.fromCharCode(name.runes.first));
    return AuthorDto(
      id: id,
      displayName: _strOrNull(json['displayName']),
      username: _strOrNull(json['username']),
      avatarLetter: letter,
      avatarColor: _strOrNull(avatar?['color']) ?? '#3A3F46',
      avatarImage: image,
      avatarFallback: _strOrNull(avatar?['fallback']),
      cover: json.containsKey('cover') ? _strOrNull(json['cover']) : null,
      vip: _bool(json['vip']),
      badge: _strOrNull(json['badge']),
      ai: json['ai'] == true,
    );
  }

  final String id;
  final String? displayName;
  final String? username;
  final String? avatarLetter;
  final String? avatarColor;

  /// 已按旧版优先级选好的头像地址；相对路径由 UI 层拼 apiOrigin。
  final String? avatarImage;
  final String? avatarFallback;
  final String? cover;
  final bool vip;
  final String? badge;

  /// AI 内部账号标记。铁律：头像不加 AI 角标；
  /// 资料页保留「官方内部账号」文字标签（badge == 'internal' 时）。
  final bool ai;

  /// 并行契约兼容：C/D 页面层按 wire 形态读 avatar map。
  Map<String, dynamic> get avatar => {
    if (avatarLetter != null) 'letter': avatarLetter,
    if (avatarColor != null) 'color': avatarColor,
    if (avatarImage != null) 'image': avatarImage,
    if (avatarFallback != null) 'fallback': avatarFallback,
  };

  bool get isExternal => id.startsWith('ext:');
  bool get isInternal => ai || badge == 'internal';
  String? get officialInternalLabel => badge == 'internal' ? '官方内部账号' : null;
  String get displayLabel => displayName ?? username ?? id;

  Map<String, dynamic> toJson() => {
    'id': id,
    if (displayName != null) 'displayName': displayName,
    if (username != null) 'username': username,
    'avatar': {
      if (avatarLetter != null) 'letter': avatarLetter,
      if (avatarColor != null) 'color': avatarColor,
      if (avatarImage != null) 'image': avatarImage,
      if (avatarFallback != null) 'fallback': avatarFallback,
    },
    if (cover != null) 'cover': cover,
    'vip': vip,
    if (badge != null) 'badge': badge,
    'ai': ai,
  };

  @override
  bool operator ==(Object other) =>
      other is AuthorDto &&
      other.id == id &&
      other.displayName == displayName &&
      other.username == username &&
      other.avatarLetter == avatarLetter &&
      other.avatarColor == avatarColor &&
      other.avatarImage == avatarImage &&
      other.avatarFallback == avatarFallback &&
      other.cover == cover &&
      other.vip == vip &&
      other.badge == badge &&
      other.ai == ai;

  @override
  int get hashCode => Object.hash(
    id,
    displayName,
    username,
    avatarLetter,
    avatarColor,
    avatarImage,
    avatarFallback,
    cover,
    vip,
    badge,
    ai,
  );
}

/// 转帖引用。照 adoptPost：只有服务器明确标 deleted 才是真删；
/// 只带 id（无 author）记为未加载（deleted=false、embedded=null），
/// UI 给可点的「查看原帖」占位，点击后 GET /api/posts/:id 兜底。
@immutable
class RepostRef {
  const RepostRef({required this.id, this.deleted = false, this.embedded});

  final String id;
  final bool deleted;

  /// 内嵌的原帖全文（服务器带回时）；入库时应同时 upsert 进实体仓库。
  final PostDto? embedded;

  bool get isLoaded => embedded != null;

  @override
  bool operator ==(Object other) =>
      other is RepostRef &&
      other.id == id &&
      other.deleted == deleted &&
      other.embedded == embedded;

  @override
  int get hashCode => Object.hash(id, deleted, embedded);
}

@immutable
class PostDto {
  const PostDto({
    required this.id,
    required this.author,
    this.createdAtRaw,
    this.createdAtMs,
    this.text = '',
    this.reactions = const [0, 0, 0, 0, 0, 0],
    this.myReaction = -1,
    this.edited = false,
    this.commentCount,
    this.audience = 'public',
    this.audienceLabel,
    this.isPublic,
    this.mood,
    this.location,
    this.tagged = const [],
    this.media = const [],
    this.poll,
    this.activity,
    this.hashtags = const [],
    this.kind,
    this.hotPosition,
    this.viewCount,
    this.bookmarkCount,
    this.boost,
    this.repostCount,
    this.myRepost,
    this.repostOf,
    this.source,
    this.sourceName,
    this.sourceLabel,
    this.sourceUrl,
    this.savedByMe = false,
  });

  factory PostDto.fromJson(Map<String, dynamic> json) {
    final authorRaw = json['author'];
    final author = authorRaw is Map
        ? AuthorDto.fromJson(Map<String, dynamic>.from(authorRaw))
        : const AuthorDto(id: '');
    final reactionsRaw = json['reactions'];
    final reactions = List<int>.filled(6, 0);
    if (reactionsRaw is List) {
      for (var i = 0; i < reactionsRaw.length && i < 6; i++) {
        reactions[i] = _intOrNull(reactionsRaw[i]) ?? 0;
      }
    }
    RepostRef? repostOf;
    final rp = json['repostOf'];
    if (rp != null) {
      if (rp is Map) {
        final rpMap = Map<String, dynamic>.from(rp);
        if (_bool(rpMap['deleted'])) {
          repostOf = RepostRef(id: _idString(rpMap['id']), deleted: true);
        } else if (rpMap['author'] is Map) {
          final embedded = PostDto.fromJson(rpMap);
          repostOf = RepostRef(id: embedded.id, embedded: embedded);
        } else if (rpMap['id'] != null) {
          repostOf = RepostRef(id: _idString(rpMap['id']));
        }
      } else {
        repostOf = RepostRef(id: _idString(rp));
      }
    }
    final source = _strOrNull(json['source']);
    final origin = json['origin'];
    final sourceName =
        _strOrNull(json['sourceName']) ??
        _strOrNull(json['originName']) ??
        (origin is Map ? _strOrNull(origin['name']) : null);
    return PostDto(
      id: _idString(json['id']),
      author: author,
      createdAtRaw: json['createdAt'],
      createdAtMs: parseCreatedAtMs(json['createdAt']),
      text: json['text']?.toString() ?? '',
      reactions: List<int>.unmodifiable(reactions),
      myReaction: _intOrNull(json['myReaction']) ?? -1,
      edited: _bool(json['edited']),
      commentCount: _intOrNull(json['commentCount']),
      audience: _strOrNull(json['audience']) ?? 'public',
      audienceLabel: _strOrNull(json['audienceLabel']),
      isPublic: json['isPublic'] is bool ? json['isPublic'] as bool : null,
      mood: _strOrNull(json['mood']),
      location: _strOrNull(json['location']),
      tagged: _listCopy(json['tagged']),
      media: _listCopy(json['media']),
      poll: json['poll'] is Map ? _mapCopy(json['poll']) : null,
      activity: json['activity'] is Map ? _mapCopy(json['activity']) : null,
      hashtags: _listCopy(json['hashtags']),
      kind: _strOrNull(json['kind']),
      hotPosition: _intOrNull(json['hotPosition']),
      viewCount: _intOrNull(json['viewCount']),
      bookmarkCount: _intOrNull(json['bookmarkCount']),
      boost: json['boost'] is Map ? _mapCopy(json['boost']) : null,
      repostCount: _intOrNull(json['repostCount']),
      myRepost: json.containsKey('myRepost') ? json['myRepost'] : null,
      repostOf: repostOf,
      source: source,
      sourceName: sourceName,
      // 旧版 sourceLabel 缺失时由 extSrcLabel 生成；其完整映射 TODO 待样本，
      // 这里只做旧版兜底文案「来自 <source>」，不编造来源名。
      sourceLabel:
          _strOrNull(json['sourceLabel']) ??
          (source == null ? null : trf('来自 {0}', [source])),
      sourceUrl: _strOrNull(json['sourceUrl']),
      // TODO: 服务器帖子对象是否带「我已收藏」字段未证实（旧版靠收藏列表判断），
      // savedByMe 为本地状态，由 PostActions / 收藏列表同步，不从回包解析。
      savedByMe: false,
    );
  }

  /// createdAt 兼容毫秒数、数字字符串、ISO 字符串（照旧 fmtTime 解析）。
  static int? parseCreatedAtMs(Object? v) {
    if (v == null || v == '') return null;
    if (v is num) return v.toInt();
    if (v is String) {
      if (RegExp(r'^\d+$').hasMatch(v)) return int.tryParse(v);
      return DateTime.tryParse(v)?.millisecondsSinceEpoch;
    }
    return null;
  }

  final String id;
  final AuthorDto author;

  /// 服务器原始 createdAt（类型未定型，TODO 待样本）；排序/展示用 createdAtMs。
  final Object? createdAtRaw;
  final int? createdAtMs;
  final String text;

  /// 六反应计数，顺序 ❤️😂👍😮😢🔥，恒长 6。
  final List<int> reactions;

  /// 我的反应索引，-1 = 无。
  final int myReaction;
  final bool edited;
  final int? commentCount;
  final String audience;
  final String? audienceLabel;
  final bool? isPublic;
  final String? mood;
  final String? location;

  /// TODO 细字段：旧版原样透传，未定型。
  final List<dynamic> tagged;
  final List<dynamic> media;
  final Map<String, dynamic>? poll;
  final Map<String, dynamic>? activity;
  final List<dynamic> hashtags;
  final String? kind;
  final int? hotPosition;
  final int? viewCount;
  final int? bookmarkCount;

  /// TODO 细字段：推流状态对象，旧版原样透传。
  final Map<String, dynamic>? boost;
  final int? repostCount;

  /// TODO 类型未定型：旧版只判真值（我是否已转帖）。
  final Object? myRepost;
  final RepostRef? repostOf;
  final String? source;
  final String? sourceName;
  final String? sourceLabel;
  final String? sourceUrl;

  /// 本地状态：我是否已收藏。非服务器字段，见 fromJson 处 TODO。
  final bool savedByMe;

  /// 并行契约兼容：C/D 页面层读 createdAt（原始值优先，毫秒兜底）。
  Object? get createdAt => createdAtRaw ?? createdAtMs;

  bool get isStory => kind == 'story' || mood == '__nova_story__';
  bool get isExternal => source != null;

  PostDto copyWith({
    String? text,
    List<int>? reactions,
    int? myReaction,
    bool? edited,
    int? commentCount,
    int? viewCount,
    int? bookmarkCount,
    bool? savedByMe,
    AuthorDto? author,
  }) {
    return PostDto(
      id: id,
      author: author ?? this.author,
      createdAtRaw: createdAtRaw,
      createdAtMs: createdAtMs,
      text: text ?? this.text,
      reactions: reactions ?? this.reactions,
      myReaction: myReaction ?? this.myReaction,
      edited: edited ?? this.edited,
      commentCount: commentCount ?? this.commentCount,
      audience: audience,
      audienceLabel: audienceLabel,
      isPublic: isPublic,
      mood: mood,
      location: location,
      tagged: tagged,
      media: media,
      poll: poll,
      activity: activity,
      hashtags: hashtags,
      kind: kind,
      hotPosition: hotPosition,
      viewCount: viewCount ?? this.viewCount,
      bookmarkCount: bookmarkCount ?? this.bookmarkCount,
      boost: boost,
      repostCount: repostCount,
      myRepost: myRepost,
      repostOf: repostOf,
      source: source,
      sourceName: sourceName,
      sourceLabel: sourceLabel,
      sourceUrl: sourceUrl,
      savedByMe: savedByMe ?? this.savedByMe,
    );
  }

  Map<String, dynamic> toJson() => {
    'id': id,
    'author': author.toJson(),
    if (createdAtRaw != null) 'createdAt': createdAtRaw,
    'text': text,
    'reactions': reactions,
    'myReaction': myReaction,
    'edited': edited,
    if (commentCount != null) 'commentCount': commentCount,
    'audience': audience,
    if (audienceLabel != null) 'audienceLabel': audienceLabel,
    if (isPublic != null) 'isPublic': isPublic,
    if (mood != null) 'mood': mood,
    if (location != null) 'location': location,
    if (tagged.isNotEmpty) 'tagged': tagged,
    if (media.isNotEmpty) 'media': media,
    if (poll != null) 'poll': poll,
    if (activity != null) 'activity': activity,
    if (hashtags.isNotEmpty) 'hashtags': hashtags,
    if (kind != null) 'kind': kind,
    if (hotPosition != null) 'hotPosition': hotPosition,
    if (viewCount != null) 'viewCount': viewCount,
    if (bookmarkCount != null) 'bookmarkCount': bookmarkCount,
    if (boost != null) 'boost': boost,
    if (repostCount != null) 'repostCount': repostCount,
    if (myRepost != null) 'myRepost': myRepost,
    if (repostOf != null)
      'repostOf':
          repostOf!.embedded?.toJson() ??
          {'id': repostOf!.id, if (repostOf!.deleted) 'deleted': true},
    if (source != null) 'source': source,
    if (sourceName != null) 'sourceName': sourceName,
    if (sourceLabel != null) 'sourceLabel': sourceLabel,
    if (sourceUrl != null) 'sourceUrl': sourceUrl,
    // 本地状态单独存，恢复时由实体层回填，不冒充服务器字段。
    '_savedByMe': savedByMe,
  };

  /// 从本地库恢复（toJson 的逆操作，含本地状态）。
  factory PostDto.fromStoredJson(Map<String, dynamic> json) {
    final dto = PostDto.fromJson(json);
    return json['_savedByMe'] == true ? dto.copyWith(savedByMe: true) : dto;
  }

  @override
  bool operator ==(Object other) =>
      other is PostDto &&
      other.id == id &&
      other.author == author &&
      other.createdAtMs == createdAtMs &&
      other.text == text &&
      listEquals(other.reactions, reactions) &&
      other.myReaction == myReaction &&
      other.edited == edited &&
      other.commentCount == commentCount &&
      other.audience == audience &&
      other.audienceLabel == audienceLabel &&
      other.isPublic == isPublic &&
      other.mood == mood &&
      other.location == location &&
      other.kind == kind &&
      other.hotPosition == hotPosition &&
      other.viewCount == viewCount &&
      other.bookmarkCount == bookmarkCount &&
      other.repostCount == repostCount &&
      other.repostOf == repostOf &&
      other.source == source &&
      other.sourceName == sourceName &&
      other.sourceLabel == sourceLabel &&
      other.sourceUrl == sourceUrl &&
      other.savedByMe == savedByMe &&
      other.media.length == media.length &&
      other.hashtags.length == hashtags.length;

  @override
  int get hashCode => Object.hash(
    id,
    author,
    createdAtMs,
    text,
    Object.hashAll(reactions),
    myReaction,
    edited,
    commentCount,
    audience,
    kind,
    viewCount,
    bookmarkCount,
    repostOf,
    source,
    savedByMe,
  );
}
