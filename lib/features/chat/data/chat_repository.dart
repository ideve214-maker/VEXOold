import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../auth/session.dart';
import '../../profile/data/profile_dto.dart';
import 'chat_dto.dart';
import 'e2ee_engine.dart';
import 'stage5/private_receipt.dart';

/// 聊天仓储（阶段5 数据层）。路径照 API清单.md 与旧源码实读：
/// - GET/POST /api/conversations、GET /api/conversations/:cid
/// - POST /api/conversations/:cid/{read,pin,mute,delete,rename,avatar,
///   members,kick,leave,role,dissolve,nickname,typing}
/// - GET/POST /api/conversations/:cid/messages（limit/cursor/after）
/// - POST /api/messages/:id/forward、/pin、/unpin
/// - GET/POST /api/message-requests、POST /api/message-requests/:id/{accept,delete,block}
/// - GET /api/stickers、POST /api/stickers/use
/// - GET /api/im/token
/// - 群草稿 GET/PUT/DELETE /api/conversations/:cid/draft
///   （私聊草稿只存本机加密存储，绝不走此接口，22_chat 实读）
///
/// 铁律：
/// - 私聊发送只接受 [EncryptedEnvelope] 密文，本仓储没有明文入参通道；
///   内容检查/翻译/举报路径本层不存在，不携带私聊原文；
/// - 消息请求发送：旧版明文 text 是阻断项（规格 1.5），
///   [sendMessageRequest] 在密文契约验证前明确抛错拒绝；
/// - token 只进 Authorization 头（AuthenticatedClient 保证），不进 URL。

/// 发送结果：服务器回的规范消息（adoptMsg 同语义）。
typedef SendResult = ChatMessage;

abstract interface class ChatRepository {
  Future<List<Conversation>> fetchConversations({CancelToken? cancel});
  Future<Conversation?> fetchConversation(String id, {CancelToken? cancel});

  /// 建私聊；非好友时服务器回 NOT_FRIENDS，抛 ApiFailure 原样上抛，
  /// 上层转消息请求流程（22_chat openDm 实读）。
  Future<Conversation> openDm(String userId);
  Future<Conversation> createGroup(String name, List<String> userIds);

  /// 标记已读，返回 (unread, lastReadMessageId)（22_chat markConvRead）。
  Future<(int, String?)> markRead(String conversationId);

  Future<void> setPinned(String conversationId, bool pin);
  Future<void> setMuted(String conversationId, bool mute);

  /// 删除会话（70_actions cvdel2：404 视为已删）。
  Future<void> deleteConversation(String conversationId);
  Future<void> renameGroup(String conversationId, String name);
  Future<void> setGroupAvatar(String conversationId, String avatar);
  Future<void> addMember(String conversationId, String userId);
  Future<void> kickMember(String conversationId, String userId);

  /// 退群；transferTo 非空为转让群主后退（70_actions gown）。
  Future<void> leaveGroup(String conversationId, {String? transferTo});
  Future<void> setMemberRole(
    String conversationId,
    String userId, {
    required bool admin,
  });
  Future<void> dissolveGroup(String conversationId);
  Future<void> setMyNickname(String conversationId, String nickname);

  /// 输入中提示（22_chat sendTyping，2 秒节流在状态层）。
  Future<void> sendTyping(String conversationId);

  /// 历史分页：cursor 上翻（loadMessages），limit 默认 50。
  Future<MessagePage> fetchMessages(
    String conversationId, {
    String? cursor,
    int limit = 50,
    CancelToken? cancel,
  });

  /// 重连补拉：after=最后一条规范 id（catchUpMessages 实读）。
  Future<List<ChatMessage>> fetchMessagesAfter(
    String conversationId, {
    required String afterId,
    int limit = 50,
    CancelToken? cancel,
  });

  /// 私聊发送：只收密文信封。body 形态照 22_chat sendNet dm 分支：
  /// {clientId,encrypted:true,ciphertext,senderDeviceId[,replyToId]}，
  /// 绝不带 text/sticker/mediaId（服务器对加密消息拒带 mediaId）。
  Future<SendResult> sendEncrypted({
    required String conversationId,
    required String clientId,
    required EncryptedEnvelope envelope,
    String? replyToId,
  });

  /// 群聊发送（群聊旧实现不加密）：{clientId,text[,replyToId,sticker,mediaId]}。
  Future<SendResult> sendGroupMessage({
    required String conversationId,
    required String clientId,
    required String text,
    String? replyToId,
    StickerRef? sticker,
    String? mediaId,
  });

  /// 转发到目标会话。私聊目标必须传密文信封（重加密，22_chat doForward）；
  /// 群聊目标传明文 text。二者必居其一，否则 ArgumentError。
  Future<SendResult> forwardMessage({
    required String sourceMessageId,
    required String destConversationId,
    required String clientId,
    EncryptedEnvelope? envelope,
    String? plainText,
  });

  /// 置顶/取消置顶消息，返回 (publicPins, personalPins)
  /// （70_actions pinm/unpinm：kind public/personal）。
  Future<(List<String>, List<String>)> setMessagePinned(
    String messageId, {
    required bool pinned,
    required bool public,
  });

  /// 群草稿同步（仅群聊调用；私聊草稿走 EncryptedHistoryStore）。
  Future<({String text, String? replyToId, int? updatedAt})?> fetchGroupDraft(
    String conversationId,
  );
  Future<void> saveGroupDraft(
    String conversationId, {
    required String text,
    String? replyToId,
  });
  Future<void> clearGroupDraft(String conversationId);

  Future<({List<MessageRequest> requests, int pendingCount})>
  fetchMessageRequests({CancelToken? cancel});

  /// 发送消息请求：**阻断**。旧契约 {userId,text} 明文泄漏
  /// （规格 1.5 发布阻断项），密文请求契约验证前明确拒绝，
  /// 不偷偷删功能也不降级明文。TODO 契约验证后实现。
  Future<MessageRequest> sendMessageRequest(String userId);

  /// 处理消息请求：accept/delete/block（22_chat actMsgRequest）。
  /// accept 时服务器可能回 conversation（70_actions mracc 实读）。
  Future<Conversation?> actMessageRequest(String id, String action);

  Future<List<StickerPack>> fetchStickerPacks({CancelToken? cancel});

  /// 群聊贴纸使用登记（18_stk：私聊不调此接口，避免暴露贴纸选择）。
  Future<StickerRef> useSticker(String pack, String id);

  /// IM 连接凭据；未配置时服务器 503，抛 ApiFailure(503)，
  /// 上层回退 SSE（21_juggleim 实读）。
  Future<ImCredentials> fetchImCredentials({CancelToken? cancel});
}

class HttpChatRepository implements ChatRepository {
  HttpChatRepository(this._client, {required String Function() myIdOf})
    : _myIdOf = myIdOf;

  final AuthenticatedClient _client;
  final String Function() _myIdOf;

  String get _myId => _myIdOf();

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  List<Map<String, dynamic>> _listOf(Object? v) => v is List
      ? [
          for (final e in v)
            if (e is Map) Map<String, dynamic>.from(e),
        ]
      : const [];

  Conversation _conv(Map<String, dynamic> json) =>
      Conversation.fromJson(json, myId: _myId);

  ChatMessage _msg(Map<String, dynamic> json, String conversationId) =>
      ChatMessage.fromJson(json, myId: _myId, conversationId: conversationId);

  String _cid(String id) => checkedChatId(id);

  @override
  Future<List<Conversation>> fetchConversations({CancelToken? cancel}) async {
    final json = _okJson(
      await _client.get('/api/conversations', cancel: cancel),
    );
    return [for (final c in _listOf(json['conversations'])) _conv(c)];
  }

  @override
  Future<Conversation?> fetchConversation(
    String id, {
    CancelToken? cancel,
  }) async {
    final reply = await _client.get(
      '/api/conversations/${_cid(id)}',
      cancel: cancel,
    );
    if (reply.status == 404) return null;
    final json = _okJson(reply);
    final raw = json['conversation'];
    return raw is Map ? _conv(Map<String, dynamic>.from(raw)) : null;
  }

  @override
  Future<Conversation> openDm(String userId) async {
    final json = _okJson(
      await _client.post(
        '/api/conversations',
        body: {'kind': 'dm', 'userId': userIdBody(userId)},
      ),
    );
    return _conv(Map<String, dynamic>.from(json['conversation'] as Map));
  }

  @override
  Future<Conversation> createGroup(String name, List<String> userIds) async {
    final json = _okJson(
      await _client.post(
        '/api/conversations',
        body: {
          'kind': 'group',
          'name': name,
          'userIds': [for (final u in userIds) userIdBody(u)],
        },
      ),
    );
    return _conv(Map<String, dynamic>.from(json['conversation'] as Map));
  }

  @override
  Future<(int, String?)> markRead(String conversationId) async {
    final json = _okJson(
      await _client.post(
        '/api/conversations/${_cid(conversationId)}/read',
        body: const {},
      ),
    );
    return (
      chatIntOrNull(json['unread']) ?? 0,
      chatStrOrNull(json['lastReadMessageId']),
    );
  }

  Future<void> _post(String path, [Object? body = const {}]) async {
    _okJson(await _client.post(path, body: body));
  }

  @override
  Future<void> setPinned(String conversationId, bool pin) =>
      _post('/api/conversations/${_cid(conversationId)}/pin', {'pin': pin});

  @override
  Future<void> setMuted(String conversationId, bool mute) =>
      _post('/api/conversations/${_cid(conversationId)}/mute', {'mute': mute});

  @override
  Future<void> deleteConversation(String conversationId) async {
    final reply = await _client.post(
      '/api/conversations/${_cid(conversationId)}/delete',
      body: const {},
    );
    if (reply.status == 404) return;
    _okJson(reply);
  }

  @override
  Future<void> renameGroup(String conversationId, String name) => _post(
    '/api/conversations/${_cid(conversationId)}/rename',
    {'name': name},
  );

  @override
  Future<void> setGroupAvatar(String conversationId, String avatar) => _post(
    '/api/conversations/${_cid(conversationId)}/avatar',
    {'avatar': avatar},
  );

  @override
  Future<void> addMember(String conversationId, String userId) => _post(
    '/api/conversations/${_cid(conversationId)}/members',
    {'userId': userIdBody(userId)},
  );

  @override
  Future<void> kickMember(String conversationId, String userId) => _post(
    '/api/conversations/${_cid(conversationId)}/kick',
    {'userId': userIdBody(userId)},
  );

  @override
  Future<void> leaveGroup(String conversationId, {String? transferTo}) => _post(
    '/api/conversations/${_cid(conversationId)}/leave',
    {if (transferTo != null) 'transferTo': userIdBody(transferTo)},
  );

  @override
  Future<void> setMemberRole(
    String conversationId,
    String userId, {
    required bool admin,
  }) => _post('/api/conversations/${_cid(conversationId)}/role', {
    'userId': userIdBody(userId),
    'role': admin ? 'admin' : 'member',
  });

  @override
  Future<void> dissolveGroup(String conversationId) =>
      _post('/api/conversations/${_cid(conversationId)}/dissolve');

  @override
  Future<void> setMyNickname(String conversationId, String nickname) => _post(
    '/api/conversations/${_cid(conversationId)}/nickname',
    {'nickname': nickname},
  );

  @override
  Future<void> sendTyping(String conversationId) =>
      _post('/api/conversations/${_cid(conversationId)}/typing', {'on': true});

  @override
  Future<MessagePage> fetchMessages(
    String conversationId, {
    String? cursor,
    int limit = 50,
    CancelToken? cancel,
  }) async {
    final json = _okJson(
      await _client.get(
        '/api/conversations/${_cid(conversationId)}/messages',
        query: {'limit': limit, if (cursor != null) 'cursor': cursor},
        cancel: cancel,
      ),
    );
    return MessagePage(
      messages: [
        for (final m in _listOf(json['messages'])) _msg(m, conversationId),
      ],
      nextCursor: chatStrOrNull(json['nextCursor']),
    );
  }

  @override
  Future<List<ChatMessage>> fetchMessagesAfter(
    String conversationId, {
    required String afterId,
    int limit = 50,
    CancelToken? cancel,
  }) async {
    final json = _okJson(
      await _client.get(
        '/api/conversations/${_cid(conversationId)}/messages',
        query: {'after': afterId, 'limit': limit},
        cancel: cancel,
      ),
    );
    return [for (final m in _listOf(json['messages'])) _msg(m, conversationId)];
  }

  @override
  Future<SendResult> sendEncrypted({
    required String conversationId,
    required String clientId,
    required EncryptedEnvelope envelope,
    String? replyToId,
  }) async {
    assertCiphertextOnly(envelope.ciphertext);
    final json = _okJson(
      await _client.post(
        '/api/conversations/${_cid(conversationId)}/messages',
        body: {
          'clientId': clientId,
          if (replyToId != null) 'replyToId': replyToId,
          'encrypted': true,
          'ciphertext': envelope.ciphertext,
          'senderDeviceId': envelope.senderDeviceId,
        },
      ),
    );
    verifyPrivateReceipt(
      json,
      target: conversationId,
      clientId: clientId,
      senderDeviceId: envelope.senderDeviceId,
      ciphertext: envelope.ciphertext,
    );
    return _msg(
      Map<String, dynamic>.from(json['message'] as Map),
      conversationId,
    );
  }

  @override
  Future<SendResult> sendGroupMessage({
    required String conversationId,
    required String clientId,
    required String text,
    String? replyToId,
    StickerRef? sticker,
    String? mediaId,
  }) async {
    final json = _okJson(
      await _client.post(
        '/api/conversations/${_cid(conversationId)}/messages',
        body: {
          'clientId': clientId,
          'text': text,
          if (replyToId != null) 'replyToId': replyToId,
          if (sticker != null)
            'sticker': {'pack': sticker.pack, 'id': sticker.id},
          if (mediaId != null) 'mediaId': mediaId,
        },
      ),
    );
    return _msg(
      Map<String, dynamic>.from(json['message'] as Map),
      conversationId,
    );
  }

  @override
  Future<SendResult> forwardMessage({
    required String sourceMessageId,
    required String destConversationId,
    required String clientId,
    EncryptedEnvelope? envelope,
    String? plainText,
  }) async {
    if ((envelope == null) == (plainText == null)) {
      throw ArgumentError('forward 必须且只能传 envelope（私聊）或 plainText（群聊）');
    }
    if (envelope != null) assertCiphertextOnly(envelope.ciphertext);
    final json = _okJson(
      await _client.post(
        '/api/messages/${checkedChatId(sourceMessageId)}/forward',
        body: {
          'conversationId': destConversationId,
          'clientId': clientId,
          if (envelope != null) ...{
            'encrypted': true,
            'ciphertext': envelope.ciphertext,
            'senderDeviceId': envelope.senderDeviceId,
          } else
            'text': plainText,
        },
      ),
    );
    if (envelope != null) {
      verifyPrivateReceipt(
        json,
        target: destConversationId,
        clientId: clientId,
        senderDeviceId: envelope.senderDeviceId,
        ciphertext: envelope.ciphertext,
      );
    }
    return _msg(
      Map<String, dynamic>.from(json['message'] as Map),
      destConversationId,
    );
  }

  @override
  Future<(List<String>, List<String>)> setMessagePinned(
    String messageId, {
    required bool pinned,
    required bool public,
  }) async {
    final json = _okJson(
      await _client.post(
        '/api/messages/${checkedChatId(messageId)}/${pinned ? 'pin' : 'unpin'}',
        body: {'kind': public ? 'public' : 'personal'},
      ),
    );
    List<String> ids(Object? v) => [
      for (final e in (v as List? ?? const [])) chatIdString(e),
    ];
    return (ids(json['publicPins']), ids(json['personalPins']));
  }

  @override
  Future<({String text, String? replyToId, int? updatedAt})?> fetchGroupDraft(
    String conversationId,
  ) async {
    // AuthenticatedClient 只有 get/post；草稿 PUT/DELETE 需 request 直达。
    final reply = await _client.request(
      'GET',
      '/api/conversations/${_cid(conversationId)}/draft',
    );
    final json = _okJson(reply);
    final draft = json['draft'];
    if (draft is! Map) return null;
    final d = Map<String, dynamic>.from(draft);
    return (
      text: d['text']?.toString() ?? '',
      replyToId: chatStrOrNull(d['replyToId']),
      updatedAt: chatIntOrNull(d['updatedAt']),
    );
  }

  @override
  Future<void> saveGroupDraft(
    String conversationId, {
    required String text,
    String? replyToId,
  }) async {
    _okJson(
      await _client.request(
        'PUT',
        '/api/conversations/${_cid(conversationId)}/draft',
        body: {'text': text, 'replyToId': replyToId},
      ),
    );
  }

  @override
  Future<void> clearGroupDraft(String conversationId) async {
    _okJson(
      await _client.request(
        'DELETE',
        '/api/conversations/${_cid(conversationId)}/draft',
      ),
    );
  }

  @override
  Future<({List<MessageRequest> requests, int pendingCount})>
  fetchMessageRequests({CancelToken? cancel}) async {
    final json = _okJson(
      await _client.get('/api/message-requests', cancel: cancel),
    );
    final requests = [
      for (final r in _listOf(json['requests'])) MessageRequest.fromJson(r),
    ];
    return (
      requests: requests,
      pendingCount: chatIntOrNull(json['pendingCount']) ?? requests.length,
    );
  }

  @override
  Future<MessageRequest> sendMessageRequest(String userId) async {
    // 阻断 TODO：旧契约 POST /api/message-requests {userId,text} 为明文，
    // 规格 1.5 列为发布阻断项。密文请求契约（对方设备密钥领取、
    // 服务端只存密文）验证前，本层明确拒绝，不发送明文。
    throw const E2eeException(
      'MESSAGE_REQUEST_PLAINTEXT_BLOCKED',
      '消息请求密文契约未验证，拒绝明文发送（规格 1.5 阻断项）',
    );
  }

  @override
  Future<Conversation?> actMessageRequest(String id, String action) async {
    if (!const {'accept', 'delete', 'block'}.contains(action)) {
      throw ArgumentError('Unsupported message-request action: $action');
    }
    final json = _okJson(
      await _client.post(
        '/api/message-requests/${checkedChatId(id)}/$action',
        body: const {},
      ),
    );
    final raw = json['conversation'];
    return raw is Map ? _conv(Map<String, dynamic>.from(raw)) : null;
  }

  @override
  Future<List<StickerPack>> fetchStickerPacks({CancelToken? cancel}) async {
    final json = _okJson(await _client.get('/api/stickers', cancel: cancel));
    // TODO 响应键名：18_stk loadStickers 存整包 r.j，stkPacks 读 .packs。
    return [for (final p in _listOf(json['packs'])) StickerPack.fromJson(p)];
  }

  @override
  Future<StickerRef> useSticker(String pack, String id) async {
    final json = _okJson(
      await _client.post('/api/stickers/use', body: {'pack': pack, 'id': id}),
    );
    return StickerRef.fromJson(
      Map<String, dynamic>.from(json['sticker'] as Map),
    );
  }

  @override
  Future<ImCredentials> fetchImCredentials({CancelToken? cancel}) async {
    final json = _okJson(await _client.get('/api/im/token', cancel: cancel));
    return ImCredentials.fromJson(json);
  }
}

final chatRepositoryProvider = Provider<ChatRepository>((ref) {
  return HttpChatRepository(
    ref.watch(authenticatedClientProvider),
    myIdOf: () => ref.read(sessionProvider).user?['id']?.toString() ?? '',
  );
});
