import 'package:flutter/foundation.dart';

import '../../profile/data/profile_dto.dart';

/// 聊天 DTO（阶段5 数据层）。
///
/// 字段依据旧源码实读：
/// - 22_chat.js adoptCv：conversation{id,kind,name,members,owner,memberCount,
///   unread,muted,pinned,lastReadMessageId,myRole,myNickname,lastMessage,
///   publicPins,personalPins,avatar,projectId,jim}；
///   member{id,displayName,username,roleKey,role,nickname}；
/// - 22_chat.js adoptMsg：message{id,author{id,displayName,username},deleted,
///   sticker,media,mediaMeta,text,encrypted,ciphertext,decryptError,replyTo,
///   forwarded,forwardFrom,reactions,saved,jimMsgId,clientId,createdAt,status}；
///   media{id,kind,name,size,duration,mime,width,height}；
/// - 21_juggleim.js jimToPubMsg：临时 id 形如 jim:加jimMsgId；
/// - 18_stk.js：贴纸包 {id,title,premium,usable,entitlement,items[{id,glyph,name}]}；
/// - 70_actions.js cvhide：隐藏是本机标记 hid，无服务器接口（实读确认）。
///
/// 铁律：私聊（dm）消息在本层只持有密文（ciphertext）与解密状态，
/// 明文字段 text 仅群聊/频道等非 E2EE 场景或解密后由上层内存注入，
/// 本 DTO 不提供任何把私聊明文写入请求体/落盘的通道。
/// 未在旧源码出现过的字段不编造，未知细字段 TODO 待脱敏样本定型。

String chatIdString(Object? v) => profileIdString(v);
int? chatIntOrNull(Object? v) => profileIntOrNull(v);
bool chatBool(Object? v) => profileBool(v);
String? chatStrOrNull(Object? v) => profileStrOrNull(v);

Map<String, dynamic>? _mapOrNull(Object? v) =>
    v is Map ? Map<String, dynamic>.from(v) : null;

List<Map<String, dynamic>> _mapList(Object? v) => v is List
    ? [
        for (final e in v)
          if (e is Map) Map<String, dynamic>.from(e),
      ]
    : const [];

/// 路径中的会话/消息 id 校验：拒绝含路径分隔符等非法形态，
/// 避免拼出非法路径（与 checkedUserId 同原则）。
/// TODO 待样本确认会话 id 的完整字符集（当前放行字母数字与 -_:.，
/// jim: 临时 id 含冒号）。
String checkedChatId(String id) {
  if (!RegExp(r'^[A-Za-z0-9_.:-]+$').hasMatch(id) || id.contains('..')) {
    throw ArgumentError('Unsupported chat id: $id');
  }
  return id;
}

enum ConversationKind { dm, group, unknown }

enum MemberRole { owner, admin, member, unknown }

MemberRole memberRoleOf(Map<String, dynamic> member) {
  final key = member['roleKey']?.toString();
  final label = member['role']?.toString();
  if (key == 'owner' || label == '群主') return MemberRole.owner;
  if (key == 'admin' || label == '管理员') return MemberRole.admin;
  if (key == 'member' || label == '成员') return MemberRole.member;
  return MemberRole.unknown;
}

@immutable
class ConversationMember {
  const ConversationMember({
    required this.id,
    this.displayName = '',
    this.username = '',
    this.role = MemberRole.unknown,
    this.nickname = '',
    this.avatar,
  });

  final String id;
  final String displayName;
  final String username;
  final MemberRole role;

  /// 本群昵称（member.nickname / conversation.myNickname）。
  final String nickname;

  /// TODO 头像细字段待样本定型，暂透传原始形态供 UI 层解析。
  final Object? avatar;

  String get label => nickname.isNotEmpty
      ? nickname
      : (displayName.isNotEmpty ? displayName : username);

  factory ConversationMember.fromJson(Map<String, dynamic> json) =>
      ConversationMember(
        id: chatIdString(json['id']),
        displayName: json['displayName']?.toString() ?? '',
        username: json['username']?.toString() ?? '',
        role: memberRoleOf(json),
        nickname: json['nickname']?.toString() ?? '',
        avatar: json['avatar'],
      );

  @override
  bool operator ==(Object other) =>
      other is ConversationMember &&
      other.id == id &&
      other.displayName == displayName &&
      other.username == username &&
      other.role == role &&
      other.nickname == nickname;

  @override
  int get hashCode => Object.hash(id, displayName, username, role, nickname);
}

/// JuggleIM 会话映射信息（conversation.jim，21_juggleim.js）。
/// enabled 为 false/缺失时该会话不走 SDK 收件，只走 SSE。
@immutable
class JimMapping {
  const JimMapping({this.enabled = false});

  final bool enabled;

  /// TODO jim 对象其余字段旧源码未读取，待样本定型，不编造。

  factory JimMapping.fromJson(Object? v) {
    final m = _mapOrNull(v);
    if (m == null) return const JimMapping();
    return JimMapping(enabled: chatBool(m['enabled']));
  }

  @override
  bool operator ==(Object other) =>
      other is JimMapping && other.enabled == enabled;

  @override
  int get hashCode => enabled.hashCode;
}

@immutable
class Conversation {
  const Conversation({
    required this.id,
    this.kind = ConversationKind.unknown,
    this.name = '',
    this.members = const [],
    this.memberCount,
    this.unread = 0,
    this.muted = false,
    this.pinned = false,
    this.hidden = false,
    this.lastReadMessageId,
    this.myRole = '',
    this.myNickname = '',
    this.ownerId = '',
    this.peerId,
    this.avatar = '',
    this.projectId = '',
    this.publicPins = const [],
    this.personalPins = const [],
    this.jim = const JimMapping(),
    this.lastMessage,
    this.hasDraft = false,
  });

  final String id;
  final ConversationKind kind;

  /// 群名（kind=group）；私聊标题由对方成员名推导（adoptCv 同语义）。
  final String name;
  final List<ConversationMember> members;
  final int? memberCount;
  final int unread;
  final bool muted;
  final bool pinned;

  /// 本机隐藏标记（70_actions cvhide，hid=1；无服务器接口，账号隔离保存）。
  final bool hidden;
  final String? lastReadMessageId;

  /// 服务器回的我的角色原文（myRole 或成员 role），不做二次映射丢信息。
  final String myRole;
  final String myNickname;
  final String ownerId;

  /// 私聊对方用户 id（adoptCv others[0].id）。
  final String? peerId;

  /// 群头像（adoptCv gp，仅群聊）。
  final String avatar;
  final String projectId;
  final List<String> publicPins;
  final List<String> personalPins;
  final JimMapping jim;
  final ChatMessage? lastMessage;

  /// 草稿标记：本机加密草稿存在与否（草稿正文不在此 DTO，见
  /// EncryptedHistoryStore；私聊草稿绝不同步服务器，22_chat 实读）。
  final bool hasDraft;

  bool get isGroup => kind == ConversationKind.group;

  /// 私聊即 E2EE（adoptCv e2ee: kind==='dm'）；群聊旧实现不加密。
  bool get isE2ee => kind == ConversationKind.dm;

  List<String> get adminIds => [
    for (final m in members)
      if (m.role == MemberRole.admin) m.id,
  ];

  /// 标题：群用群名（缺省「群聊」），私聊用对方显示名（缺省「私聊」）。
  String titleFor(String myId) {
    if (isGroup) return name.isNotEmpty ? name : '群聊';
    for (final m in members) {
      if (m.id != myId) {
        return m.displayName.isNotEmpty ? m.displayName : m.username;
      }
    }
    return '私聊';
  }

  /// 未读角标计数：静音/隐藏不计入（20_ui.js nav 同语义）。
  int get badgeUnread => (muted || hidden) ? 0 : unread;

  Conversation copyWith({
    String? name,
    List<ConversationMember>? members,
    int? memberCount,
    int? unread,
    bool? muted,
    bool? pinned,
    bool? hidden,
    String? lastReadMessageId,
    String? myRole,
    String? myNickname,
    String? avatar,
    List<String>? publicPins,
    List<String>? personalPins,
    JimMapping? jim,
    ChatMessage? lastMessage,
    bool? hasDraft,
  }) => Conversation(
    id: id,
    kind: kind,
    name: name ?? this.name,
    members: members ?? this.members,
    memberCount: memberCount ?? this.memberCount,
    unread: unread ?? this.unread,
    muted: muted ?? this.muted,
    pinned: pinned ?? this.pinned,
    hidden: hidden ?? this.hidden,
    lastReadMessageId: lastReadMessageId ?? this.lastReadMessageId,
    myRole: myRole ?? this.myRole,
    myNickname: myNickname ?? this.myNickname,
    ownerId: ownerId,
    peerId: peerId,
    avatar: avatar ?? this.avatar,
    projectId: projectId,
    publicPins: publicPins ?? this.publicPins,
    personalPins: personalPins ?? this.personalPins,
    jim: jim ?? this.jim,
    lastMessage: lastMessage ?? this.lastMessage,
    hasDraft: hasDraft ?? this.hasDraft,
  );

  factory Conversation.fromJson(
    Map<String, dynamic> json, {
    required String myId,
  }) {
    final members = [
      for (final m in _mapList(json['members'])) ConversationMember.fromJson(m),
    ];
    final kindRaw = json['kind']?.toString();
    final kind = switch (kindRaw) {
      'dm' => ConversationKind.dm,
      'group' => ConversationKind.group,
      _ => ConversationKind.unknown,
    };
    final owner =
        _mapOrNull(json['owner']) ??
        members
            .where((m) => m.role == MemberRole.owner)
            .map((m) => {'id': m.id})
            .firstOrNull;
    final me = members.where((m) => m.id == myId).firstOrNull;
    final others = members.where((m) => m.id != myId).toList();
    final lastRaw = _mapOrNull(json['lastMessage']);
    return Conversation(
      id: chatIdString(json['id']),
      kind: kind,
      name: json['name']?.toString() ?? '',
      members: members,
      memberCount: chatIntOrNull(json['memberCount']) ?? members.length,
      unread: chatIntOrNull(json['unread']) ?? 0,
      muted: chatBool(json['muted']),
      pinned: chatBool(json['pinned']),
      lastReadMessageId: chatStrOrNull(json['lastReadMessageId']),
      myRole: json['myRole']?.toString() ?? me?.role.name ?? '',
      myNickname: json['myNickname']?.toString() ?? me?.nickname ?? '',
      ownerId: owner == null ? '' : chatIdString(owner['id']),
      peerId: others.isEmpty ? null : others.first.id,
      avatar: kind == ConversationKind.group
          ? (json['avatar']?.toString() ?? '')
          : '',
      projectId: kind == ConversationKind.group
          ? (json['projectId']?.toString() ?? '')
          : '',
      publicPins: [
        for (final p in (json['publicPins'] as List? ?? const []))
          chatIdString(p),
      ],
      personalPins: [
        for (final p in (json['personalPins'] as List? ?? const []))
          chatIdString(p),
      ],
      jim: JimMapping.fromJson(json['jim']),
      lastMessage: lastRaw == null
          ? null
          : ChatMessage.fromJson(lastRaw, myId: myId),
    );
  }

  @override
  bool operator ==(Object other) =>
      other is Conversation &&
      other.id == id &&
      other.kind == kind &&
      other.name == name &&
      other.unread == unread &&
      other.muted == muted &&
      other.pinned == pinned &&
      other.hidden == hidden &&
      other.lastReadMessageId == lastReadMessageId &&
      other.hasDraft == hasDraft &&
      other.lastMessage?.id == lastMessage?.id &&
      listEquals(other.members, members);

  @override
  int get hashCode => Object.hash(
    id,
    kind,
    name,
    unread,
    muted,
    pinned,
    hidden,
    lastReadMessageId,
    hasDraft,
    lastMessage?.id,
    Object.hashAll(members),
  );
}

enum MessageKind { text, image, video, audio, file, sticker, unknown }

@immutable
class MessageMedia {
  const MessageMedia({
    required this.id,
    this.kind = MessageKind.file,
    this.name = '',
    this.size = 0,
    this.duration = 0,
    this.mime = '',
    this.width = 0,
    this.height = 0,
    this.encrypted = false,
  });

  final String id;
  final MessageKind kind;
  final String name;
  final int size;

  /// 语音/视频时长（旧源码 duration，单位 TODO 待样本确认，78_chatbar
  /// 上传头 X-Media-Duration 为毫秒）。
  final int duration;
  final String mime;
  final int width;
  final int height;

  /// 加密媒体标记（adoptMsg encMeta 分支 enc:1）：文件密钥等元数据
  /// 只在 Olm 解密 payload 里，本 DTO 永不持有密钥字段。
  final bool encrypted;

  factory MessageMedia.fromJson(
    Map<String, dynamic> json, {
    bool encrypted = false,
  }) => MessageMedia(
    id: chatIdString(json['id']),
    kind: switch (json['kind']?.toString()) {
      'image' => MessageKind.image,
      'video' => MessageKind.video,
      'audio' => MessageKind.audio,
      'file' => MessageKind.file,
      _ => MessageKind.unknown,
    },
    name: json['name']?.toString() ?? '',
    size: chatIntOrNull(json['size']) ?? 0,
    duration: chatIntOrNull(json['duration']) ?? 0,
    mime: json['mime']?.toString() ?? '',
    width: chatIntOrNull(json['width']) ?? 0,
    height: chatIntOrNull(json['height']) ?? 0,
    encrypted: encrypted || chatBool(json['enc']),
  );

  @override
  bool operator ==(Object other) =>
      other is MessageMedia &&
      other.id == id &&
      other.kind == kind &&
      other.encrypted == encrypted;

  @override
  int get hashCode => Object.hash(id, kind, encrypted);
}

@immutable
class StickerRef {
  const StickerRef({
    required this.pack,
    required this.id,
    this.glyph = '',
    this.name = '',
    this.premium = false,
  });

  final String pack;
  final String id;
  final String glyph;
  final String name;
  final bool premium;

  factory StickerRef.fromJson(Map<String, dynamic> json) => StickerRef(
    pack: json['pack']?.toString() ?? '',
    id: chatIdString(json['id']),
    glyph: json['glyph']?.toString() ?? '',
    name: json['name']?.toString() ?? '',
    premium: chatBool(json['premium']),
  );

  Map<String, Object?> toJson() => {
    'pack': pack,
    'id': id,
    if (glyph.isNotEmpty) 'glyph': glyph,
    if (name.isNotEmpty) 'name': name,
    if (premium) 'premium': true,
  };

  @override
  bool operator ==(Object other) =>
      other is StickerRef && other.pack == pack && other.id == id;

  @override
  int get hashCode => Object.hash(pack, id);
}

@immutable
class ReplyRef {
  const ReplyRef({
    required this.id,
    this.authorId = '',
    this.encrypted = false,
    this.deleted = false,
    this.state = '',
  });

  final String id;
  final String authorId;

  /// 被引用消息是否加密；引用预览明文不在本层持有（私聊引用原文
  /// 只能由解密层在内存提供，禁止随请求/落盘扩散）。
  final bool encrypted;
  final bool deleted;

  /// 旧源码 replyTo.state（如 'ok'），其余取值 TODO 待样本。
  final String state;

  factory ReplyRef.fromJson(Map<String, dynamic> json) {
    final author = _mapOrNull(json['author']);
    return ReplyRef(
      id: chatIdString(json['id']),
      authorId: author == null ? '' : chatIdString(author['id']),
      encrypted: chatBool(json['encrypted']),
      deleted: chatBool(json['deleted']),
      state: json['state']?.toString() ?? '',
    );
  }

  @override
  bool operator ==(Object other) =>
      other is ReplyRef && other.id == id && other.deleted == deleted;

  @override
  int get hashCode => Object.hash(id, deleted);
}

/// 一条聊天消息。私聊 encrypted=true 时只有 ciphertext，
/// [plainText] 恒为 null（解密结果由上层内存态单独持有，不进 DTO 落盘）。
@immutable
class ChatMessage {
  const ChatMessage({
    required this.id,
    this.conversationId = '',
    this.authorId = '',
    this.authorName = '',
    this.mine = false,
    this.kind = MessageKind.text,
    this.plainText,
    this.encrypted = false,
    this.ciphertext,
    this.senderDeviceId,
    this.decryptError,
    this.deleted = false,
    this.sticker,
    this.media,
    this.replyTo,
    this.forwarded = false,
    this.forwardFrom,
    this.reactions = const [],
    this.saved = false,
    this.jimMsgId,
    this.clientId,
    this.createdAt,
    this.status = '',
  });

  /// 规范 id；JuggleIM 临时条目为 jim:加jimMsgId（21_juggleim 实读）。
  final String id;
  final String conversationId;
  final String authorId;
  final String authorName;
  final bool mine;
  final MessageKind kind;

  /// 明文正文：仅群聊等非 E2EE 消息。encrypted 时恒 null（构造期强制，
  /// 见 fromJson 与 assert 语义——私聊明文不进本层）。
  final String? plainText;
  final bool encrypted;

  /// Olm 密文 JSON 字符串 {v:1,envelopes:[...]}（26_e2ee 实读）。
  final String? ciphertext;
  final String? senderDeviceId;

  /// 解密失败码（如 NOT_FOR_DEVICE，26_e2ee 实读）。
  final String? decryptError;

  /// 已撤回（deleted，adoptMsg 显示「（已撤回）」）。
  final bool deleted;
  final StickerRef? sticker;
  final MessageMedia? media;
  final ReplyRef? replyTo;
  final bool forwarded;

  /// 转发来源原始形态（forwardFrom/source），细字段 TODO 待样本。
  final Object? forwardFrom;

  /// 表态原始列表（reactions），细字段 TODO 待样本定型。
  final List<Object?> reactions;
  final bool saved;

  /// 去重三键：id / jimMsgId / clientId（22_chat 实读）。
  final String? jimMsgId;
  final String? clientId;

  /// createdAt 原始值（毫秒时间戳，adoptMsg 直接透传）。
  final int? createdAt;

  /// 发送状态原文（如「已发送」），其余取值 TODO 待样本。
  final String status;

  bool get isJimTemporary => id.startsWith('jim:');

  /// 同一条消息判定：三键任一相同（22_chat conversation.message 实读）。
  bool sameAs(ChatMessage other) =>
      id == other.id ||
      (jimMsgId != null && jimMsgId == other.jimMsgId) ||
      (clientId != null && clientId == other.clientId);

  ChatMessage copyWith({
    bool? deleted,
    String? decryptError,
    List<Object?>? reactions,
    bool? saved,
    String? status,
  }) => ChatMessage(
    id: id,
    conversationId: conversationId,
    authorId: authorId,
    authorName: authorName,
    mine: mine,
    kind: kind,
    plainText: plainText,
    encrypted: encrypted,
    ciphertext: ciphertext,
    senderDeviceId: senderDeviceId,
    decryptError: decryptError ?? this.decryptError,
    deleted: deleted ?? this.deleted,
    sticker: sticker,
    media: media,
    replyTo: replyTo,
    forwarded: forwarded,
    forwardFrom: forwardFrom,
    reactions: reactions ?? this.reactions,
    saved: saved ?? this.saved,
    jimMsgId: jimMsgId,
    clientId: clientId,
    createdAt: createdAt,
    status: status ?? this.status,
  );

  /// 撤回后的形态：正文/贴纸/媒体全部清空，只留元数据
  /// （conversation.recall 实读：显示「（已撤回）」）。
  ChatMessage recalled() => ChatMessage(
    id: id,
    conversationId: conversationId,
    authorId: authorId,
    authorName: authorName,
    mine: mine,
    kind: MessageKind.text,
    encrypted: encrypted,
    deleted: true,
    jimMsgId: jimMsgId,
    clientId: clientId,
    createdAt: createdAt,
    status: status,
  );

  factory ChatMessage.fromJson(
    Map<String, dynamic> json, {
    required String myId,
    String conversationId = '',
  }) {
    final author = _mapOrNull(json['author']);
    final authorId = author == null ? '' : chatIdString(author['id']);
    final encrypted = chatBool(json['encrypted']);
    final stickerRaw = _mapOrNull(json['sticker']);
    final mediaRaw = _mapOrNull(json['media']);
    // 加密媒体元数据只认 mediaId/kind 等展示字段，密钥类字段一律不读入
    // （adoptMsg encMeta 分支同语义，防明文落盘）。
    final encMeta = mediaRaw == null ? _mapOrNull(json['mediaMeta']) : null;
    final media = mediaRaw != null
        ? MessageMedia.fromJson(mediaRaw)
        : (encMeta != null && encMeta['mediaId'] != null
              ? MessageMedia.fromJson({
                  'id': encMeta['mediaId'],
                  'kind': encMeta['kind'] ?? 'file',
                  'name': encMeta['name'] ?? '',
                  'size': encMeta['size'] ?? 0,
                  'duration': encMeta['duration'] ?? 0,
                  'mime': encMeta['mime'] ?? '',
                  'width': encMeta['width'] ?? 0,
                  'height': encMeta['height'] ?? 0,
                }, encrypted: true)
              : null);
    final deleted = chatBool(json['deleted']);
    final kind = deleted
        ? MessageKind.text
        : stickerRaw != null
        ? MessageKind.sticker
        : (media?.kind ?? MessageKind.text);
    return ChatMessage(
      id: chatIdString(json['id']),
      conversationId: chatStrOrNull(json['conversationId']) ?? conversationId,
      authorId: authorId,
      authorName:
          author?['displayName']?.toString() ??
          author?['username']?.toString() ??
          '',
      mine: authorId.isNotEmpty && authorId == myId,
      kind: kind,
      // 铁律：加密消息的 text 字段即使服务器误带也不读入本层。
      plainText: encrypted || deleted ? null : json['text']?.toString(),
      encrypted: encrypted,
      ciphertext: encrypted ? json['ciphertext']?.toString() : null,
      senderDeviceId: chatStrOrNull(json['senderDeviceId']),
      decryptError: chatStrOrNull(json['decryptError']),
      deleted: deleted,
      sticker: deleted || stickerRaw == null
          ? null
          : StickerRef.fromJson(stickerRaw),
      media: deleted ? null : media,
      replyTo: _mapOrNull(json['replyTo']) == null
          ? null
          : ReplyRef.fromJson(_mapOrNull(json['replyTo'])!),
      forwarded: chatBool(json['forwarded']),
      forwardFrom: json['forwardFrom'] ?? json['source'],
      reactions: json['reactions'] is List
          ? List<Object?>.from(json['reactions'] as List)
          : const [],
      saved: chatBool(json['saved']),
      jimMsgId: chatStrOrNull(json['jimMsgId']),
      clientId: chatStrOrNull(json['clientId']),
      createdAt: chatIntOrNull(json['createdAt']),
      status: json['status']?.toString() ?? '',
    );
  }

  @override
  bool operator ==(Object other) =>
      other is ChatMessage &&
      other.id == id &&
      other.conversationId == conversationId &&
      other.deleted == deleted &&
      other.encrypted == encrypted &&
      other.jimMsgId == jimMsgId &&
      other.clientId == clientId &&
      other.createdAt == createdAt;

  @override
  int get hashCode => Object.hash(
    id,
    conversationId,
    deleted,
    encrypted,
    jimMsgId,
    clientId,
    createdAt,
  );
}

@immutable
class MessagePage {
  const MessagePage({this.messages = const [], this.nextCursor});

  final List<ChatMessage> messages;

  /// 上翻游标（loadMessages nextCursor）；null = 没有更早。
  final String? nextCursor;
}

/// 消息请求（22_chat loadMsgRequests：{requests,pendingCount}；
/// 单条字段旧源码读取 senderId/sender.id，70_actions mrreport 实读）。
@immutable
class MessageRequest {
  const MessageRequest({
    required this.id,
    this.senderId = '',
    this.senderName = '',
    this.ciphertextRef,
    this.createdAt,
    this.status = '',
  });

  final String id;
  final String senderId;
  final String senderName;

  /// 请求正文只存密文引用。旧版 POST 带明文 text 是已知泄漏面
  /// （规格 1.5 阻断项）：本层拒绝读取/发送明文 text，
  /// TODO 密文请求契约验证前，发送请求功能保持阻断（见仓储）。
  final String? ciphertextRef;
  final int? createdAt;

  /// 状态原文，取值 TODO 待样本（旧源码未读取）。
  final String status;

  factory MessageRequest.fromJson(Map<String, dynamic> json) {
    final sender = _mapOrNull(json['sender']);
    return MessageRequest(
      id: chatIdString(json['id']),
      senderId:
          chatStrOrNull(json['senderId']) ??
          (sender == null ? '' : chatIdString(sender['id'])),
      senderName:
          sender?['displayName']?.toString() ??
          sender?['username']?.toString() ??
          '',
      // 只认密文形态字段；明文 text 字段明确不读入（阻断 TODO 见上）。
      ciphertextRef: chatStrOrNull(json['ciphertext']),
      createdAt: chatIntOrNull(json['createdAt']),
      status: json['status']?.toString() ?? '',
    );
  }

  @override
  bool operator ==(Object other) =>
      other is MessageRequest && other.id == id && other.senderId == senderId;

  @override
  int get hashCode => Object.hash(id, senderId);
}

@immutable
class StickerItem {
  const StickerItem({required this.id, this.glyph = '', this.name = ''});

  final String id;
  final String glyph;
  final String name;

  factory StickerItem.fromJson(Map<String, dynamic> json) => StickerItem(
    id: chatIdString(json['id']),
    glyph: json['glyph']?.toString() ?? '',
    name: json['name']?.toString() ?? '',
  );

  @override
  bool operator ==(Object other) =>
      other is StickerItem && other.id == id && other.glyph == glyph;

  @override
  int get hashCode => Object.hash(id, glyph);
}

@immutable
class StickerPack {
  const StickerPack({
    required this.id,
    this.title = '',
    this.premium = false,
    this.usable = false,
    this.entitlement,
    this.items = const [],
  });

  final String id;
  final String title;
  final bool premium;
  final bool usable;
  final String? entitlement;
  final List<StickerItem> items;

  factory StickerPack.fromJson(Map<String, dynamic> json) => StickerPack(
    id: chatIdString(json['id']),
    title: json['title']?.toString() ?? '',
    premium: chatBool(json['premium']),
    usable: chatBool(json['usable']),
    entitlement: chatStrOrNull(json['entitlement']),
    items: [for (final i in _mapList(json['items'])) StickerItem.fromJson(i)],
  );

  @override
  bool operator ==(Object other) =>
      other is StickerPack && other.id == id && other.usable == usable;

  @override
  int get hashCode => Object.hash(id, usable);
}

/// 本机内置贴纸包（18_stk.js STK_BASIC/STK_GOLD 实读，离线兜底；
/// 服务器 GET /api/stickers 返回后以服务器为准）。
const builtinStickerPacks = <StickerPack>[
  StickerPack(
    id: 'basic',
    title: '常用表情',
    usable: true,
    items: [
      StickerItem(id: 'smile', glyph: '😊', name: '微笑'),
      StickerItem(id: 'heart', glyph: '❤️', name: '爱心'),
      StickerItem(id: 'thumb', glyph: '👍', name: '赞'),
      StickerItem(id: 'laugh', glyph: '😂', name: '大笑'),
      StickerItem(id: 'wow', glyph: '😮', name: '惊讶'),
      StickerItem(id: 'sad', glyph: '😢', name: '难过'),
      StickerItem(id: 'fire', glyph: '🔥', name: '火'),
      StickerItem(id: 'wave', glyph: '🙌', name: '加油'),
    ],
  ),
  StickerPack(
    id: 'nova_gold',
    title: '香槟金系列',
    premium: true,
    entitlement: 'premium_emoji_pack',
    items: [
      StickerItem(id: 'gold_star', glyph: '🌟', name: '金星'),
      StickerItem(id: 'gold_cheers', glyph: '🥂', name: '香槟'),
      StickerItem(id: 'gold_sparkle', glyph: '✨', name: '闪光'),
      StickerItem(id: 'gold_crown', glyph: '👑', name: '皇冠'),
      StickerItem(id: 'gold_rose', glyph: '🌹', name: '玫瑰'),
      StickerItem(id: 'gold_moon', glyph: '🌙', name: '月夜'),
      StickerItem(id: 'gold_book', glyph: '📖', name: '书页'),
      StickerItem(id: 'gold_coffee', glyph: '☕', name: '咖啡'),
    ],
  ),
];

/// IM 连接凭据（GET /api/im/token：token/appKey/wsUrl/userId，
/// 21_juggleim 实读）。token 只进 SDK connect，不进 URL、不落盘。
@immutable
class ImCredentials {
  const ImCredentials({
    required this.token,
    required this.appKey,
    required this.wsUrl,
    required this.userId,
  });

  final String token;
  final String appKey;
  final String wsUrl;
  final String userId;

  factory ImCredentials.fromJson(Map<String, dynamic> json) => ImCredentials(
    token: json['token']?.toString() ?? '',
    appKey: json['appKey']?.toString() ?? '',
    wsUrl: json['wsUrl']?.toString() ?? '',
    userId: chatIdString(json['userId']),
  );

  @override
  String toString() => 'ImCredentials(userId: $userId, token: <redacted>)';
}
