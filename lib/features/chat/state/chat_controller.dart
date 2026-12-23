import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../feed/state/post_entities.dart' show currentAccountIdProvider;
import '../data/chat_dto.dart';
import '../data/chat_repository.dart';
import '../data/e2ee_engine.dart';
import '../data/events_client.dart';
import '../data/juggleim_adapter.dart';
import '../data/stage5/private_ciphertext_client.dart';
import '../data/stage5/integration/providers.dart';
import '../data/stage5/encrypted_attachment.dart';
import '../data/stage5/olm_envelope_validation.dart';

/// 聊天状态层（阶段5）。
///
/// - 按账号隔离：provider 随账号切换重建，旧账号消息/草稿不串；
/// - 会话排序：置顶在前，其余保持服务器/最近活动顺序（30_tabs 实读
///   sort by pin，稳定排序不打乱同组顺序）；
/// - 未读：新消息到达且未打开该会话时 +1（applyEvent 实读）；
///   角标 = 非静音非隐藏会话未读 + 消息请求待处理数（20_ui nav 实读）；
/// - 消息合并去重三键 id/jimMsgId/clientId；jim: 临时条目被 SSE
///   规范消息原位替换，顺序不变（点击/刷新不跳位同原则）；
/// - 私聊发送只走密文：claim 对端密钥 → E2eeEngine.encrypt →
///   仓储 sendEncrypted；加密失败 fail closed 不发；
/// - 单条 patch（置顶/静音/隐藏/删除）乐观更新 + 失败回滚原位置。
enum MergeOutcome { added, replacedTemporary, duplicate, ignored }

class ChatController extends ChangeNotifier {
  ChatController({
    required this.accountId,
    required ChatRepository repository,
    required E2eeEngine e2ee,
    required E2eeKeysRepository keysRepository,
    required EncryptedHistoryStore historyStore,
    JuggleImAdapter? jimAdapter,
    PrivateCiphertextClient? privateClient,
    String Function()? clientIdGen,
    DateTime Function()? clock,
  }) : _repository = repository,
       _e2ee = e2ee,
       _keys = keysRepository,
       _history = historyStore,
       _jim = jimAdapter,
       _private = privateClient,
       _clientIdGen =
           clientIdGen ??
           (() =>
               'c${DateTime.now().millisecondsSinceEpoch}-'
               '${DateTime.now().microsecondsSinceEpoch % 46656}'),
       _clock = clock ?? DateTime.now;

  final String accountId;
  final ChatRepository _repository;
  final E2eeEngine _e2ee;
  final E2eeKeysRepository _keys;
  final EncryptedHistoryStore _history;
  final JuggleImAdapter? _jim;
  final PrivateCiphertextClient? _private;
  final String Function() _clientIdGen;
  final DateTime Function() _clock;

  List<Conversation> _conversations = const [];
  final Map<String, List<ChatMessage>> _messages = {};
  final Map<String, String?> _cursors = {};
  List<MessageRequest> _requests = const [];
  int _pendingRequests = 0;
  List<StickerPack> _stickerPacks = builtinStickerPacks;
  final Map<String, ({String userId, int untilMs})> _typing = {};
  final Set<String> _draftCids = {};
  String? _openConversationId;
  bool _loading = false;
  String? _error;
  bool _disposed = false;
  int _lastTypingSentMs = 0;
  JimConnectionState _jimState = JimConnectionState.disconnected;
  bool _imUnavailable = false;
  StreamSubscription<JimRawMessage>? _jimSub;
  StreamSubscription<JimRawMessage>? _jimRecallSub;
  StreamSubscription<ServerEvent>? _eventsSub;

  /// friend.* 事件回调（旧版触发 loadFriends，属 relations 域，
  /// 本层只转发不越界处理）。
  void Function(ServerEvent event)? onFriendEvent;

  List<Conversation> get conversations => _conversations;
  List<Conversation> get visibleConversations =>
      _conversations.where((c) => !c.hidden).toList(growable: false);
  List<Conversation> get hiddenConversations =>
      _conversations.where((c) => c.hidden).toList(growable: false);
  List<MessageRequest> get requests => _requests;
  int get pendingRequests => _pendingRequests;
  List<StickerPack> get stickerPacks => _stickerPacks;
  bool get loading => _loading;
  String? get error => _error;
  String? get openConversationId => _openConversationId;
  JimConnectionState get jimState => _jimState;

  /// IM 未配置（503）时为 true，走 SSE 老路（21_juggleim 实读）。
  bool get imUnavailable => _imUnavailable;

  int get badgeCount =>
      _conversations.fold(0, (sum, c) => sum + c.badgeUnread) +
      _pendingRequests;

  Conversation? conversationById(String id) =>
      _conversations.where((c) => c.id == id).firstOrNull;

  List<ChatMessage> messagesOf(String conversationId) =>
      List.unmodifiable(_messages[conversationId] ?? const []);

  bool hasMoreMessages(String conversationId) =>
      _cursors[conversationId] != null;

  bool isTyping(String conversationId) {
    final t = _typing[conversationId];
    return t != null && t.untilMs > _clock().millisecondsSinceEpoch;
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  /// 置顶在前、组内保持原顺序的稳定排序。
  List<Conversation> _sorted(List<Conversation> list) {
    final pinned = list.where((c) => c.pinned).toList();
    final rest = list.where((c) => !c.pinned).toList();
    return [...pinned, ...rest];
  }

  Conversation _withDraftMark(Conversation c) =>
      c.copyWith(hasDraft: _draftCids.contains(c.id));

  Future<bool> loadConversations() async {
    _loading = true;
    _notify();
    try {
      final list = await _repository.fetchConversations();
      // 本机隐藏标记按账号保留（服务器无此字段，70_actions 实读）。
      final hiddenIds = {
        for (final c in _conversations)
          if (c.hidden) c.id,
      };
      _conversations = _sorted([
        for (final c in list)
          _withDraftMark(c.copyWith(hidden: hiddenIds.contains(c.id))),
      ]);
      _error = null;
      return true;
    } on ApiFailure catch (e) {
      _error = e.code;
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  Future<Conversation?> loadConversation(String id) async {
    final c = await _repository.fetchConversation(id);
    if (c == null) return null;
    _upsertConversation(_withDraftMark(c));
    _notify();
    return conversationById(id);
  }

  void _upsertConversation(Conversation c, {bool toFront = false}) {
    final i = _conversations.indexWhere((x) => x.id == c.id);
    if (i < 0) {
      _conversations = _sorted([c, ..._conversations]);
    } else if (toFront) {
      final next = [..._conversations]..removeAt(i);
      _conversations = _sorted([c, ...next]);
    } else {
      final next = [..._conversations];
      next[i] = c;
      _conversations = _sorted(next);
    }
  }

  Future<Conversation> openDm(String userId) async {
    final c = await _repository.openDm(userId);
    _upsertConversation(_withDraftMark(c), toFront: true);
    _notify();
    return c;
  }

  Future<Conversation> createGroup(String name, List<String> userIds) async {
    final c = await _repository.createGroup(name, userIds);
    _upsertConversation(_withDraftMark(c), toFront: true);
    _notify();
    return c;
  }

  void setOpenConversation(String? id) {
    _openConversationId = id;
  }

  Future<void> markRead(String conversationId) async {
    final (unread, lastRead) = await _repository.markRead(conversationId);
    final c = conversationById(conversationId);
    if (c != null) {
      _upsertConversation(
        c.copyWith(unread: unread, lastReadMessageId: lastRead),
      );
      _notify();
    }
  }

  /// 单条乐观 patch + 失败回滚（其余顺序不变）。
  Future<bool> _patchConversation(
    String id,
    Conversation Function(Conversation) patch,
    Future<void> Function() request,
  ) async {
    final i = _conversations.indexWhere((c) => c.id == id);
    if (i < 0) return false;
    final before = _conversations;
    final next = [..._conversations];
    next[i] = patch(next[i]);
    _conversations = _sorted(next);
    _notify();
    try {
      await request();
      return true;
    } on ApiFailure catch (e) {
      _conversations = before;
      _error = e.code;
      _notify();
      return false;
    }
  }

  Future<bool> setPinned(String id, bool pin) => _patchConversation(
    id,
    (c) => c.copyWith(pinned: pin),
    () => _repository.setPinned(id, pin),
  );

  Future<bool> setMuted(String id, bool mute) => _patchConversation(
    id,
    (c) => c.copyWith(muted: mute),
    () => _repository.setMuted(id, mute),
  );

  /// 隐藏/恢复：纯本机标记，无服务器请求（70_actions cvhide/unhide）。
  void setHidden(String id, bool hidden) {
    final i = _conversations.indexWhere((c) => c.id == id);
    if (i < 0) return;
    final next = [..._conversations];
    next[i] = next[i].copyWith(hidden: hidden);
    _conversations = _sorted(next);
    _notify();
  }

  Future<bool> deleteConversation(String id) async {
    final before = _conversations;
    _conversations = _conversations.where((c) => c.id != id).toList();
    _messages.remove(id);
    _cursors.remove(id);
    _notify();
    try {
      await _repository.deleteConversation(id);
      return true;
    } on ApiFailure catch (e) {
      _conversations = before;
      _error = e.code;
      _notify();
      return false;
    }
  }

  // ---- 消息 ----

  Future<bool> loadMessages(String conversationId) async {
    try {
      final page = await _repository.fetchMessages(conversationId);
      _messages[conversationId] = [...page.messages];
      _cursors[conversationId] = page.nextCursor;
      _notify();
      return true;
    } on ApiFailure catch (e) {
      _error = e.code;
      _notify();
      return false;
    }
  }

  /// 上翻更早：cursor 页前置拼接，三键去重（loadMessages 实读）。
  Future<bool> loadMoreMessages(String conversationId) async {
    final cursor = _cursors[conversationId];
    if (cursor == null) return false;
    try {
      final page = await _repository.fetchMessages(
        conversationId,
        cursor: cursor,
      );
      final old = _messages[conversationId] ?? const <ChatMessage>[];
      final fresh = page.messages
          .where((m) => !old.any((x) => x.sameAs(m)))
          .toList();
      _messages[conversationId] = [...fresh, ...old];
      _cursors[conversationId] = page.nextCursor;
      _notify();
      return true;
    } on ApiFailure catch (e) {
      _error = e.code;
      _notify();
      return false;
    }
  }

  /// 重连补拉：after=最后一条规范 id（catchUpMessages 实读；
  /// jim: 临时条目不作游标）。
  Future<void> catchUpMessages(String conversationId) async {
    final arr = _messages[conversationId] ?? const <ChatMessage>[];
    final lastCanonical = arr.where((m) => !m.isJimTemporary).lastOrNull;
    if (lastCanonical == null) {
      await loadMessages(conversationId);
      return;
    }
    final page = await _repository.fetchMessagesAfter(
      conversationId,
      afterId: lastCanonical.id,
    );
    for (final m in page) {
      mergeMessage(conversationId, m, countUnread: false);
    }
    _notify();
  }

  /// 消息合并（applyEvent conversation.message 实读语义）：
  /// - 三键任一相同 = 同一条；
  /// - 已有 jim: 临时条目、来的是规范消息 → 原位替换（顺序不变）；
  /// - 已有规范消息、重复到达 → duplicate 忽略；
  /// - 新消息追加，会话移到最前（置顶组内），未打开时未读 +1。
  MergeOutcome mergeMessage(
    String conversationId,
    ChatMessage message, {
    bool countUnread = true,
  }) {
    final arr = [...(_messages[conversationId] ?? const <ChatMessage>[])];
    final dup = arr.indexWhere((x) => x.sameAs(message));
    if (dup >= 0) {
      if (arr[dup].isJimTemporary && !message.isJimTemporary) {
        arr[dup] = message;
        _messages[conversationId] = arr;
        _touchConversation(conversationId, message, added: false);
        _notify();
        return MergeOutcome.replacedTemporary;
      }
      return MergeOutcome.duplicate;
    }
    arr.add(message);
    _messages[conversationId] = arr;
    _touchConversation(
      conversationId,
      message,
      added: countUnread && _openConversationId != conversationId,
    );
    _notify();
    return MergeOutcome.added;
  }

  void _touchConversation(
    String conversationId,
    ChatMessage message, {
    required bool added,
  }) {
    final c = conversationById(conversationId);
    if (c == null) return;
    _upsertConversation(
      c.copyWith(lastMessage: message, unread: added ? c.unread + 1 : c.unread),
      toFront: true,
    );
  }

  /// 撤回：按 id 或 jimMsgId 匹配（conversation.recall 实读）。
  bool applyRecall(String conversationId, ChatMessage recalledRef) {
    final arr = _messages[conversationId];
    if (arr == null) return false;
    final i = arr.indexWhere(
      (x) =>
          x.id == recalledRef.id ||
          (recalledRef.jimMsgId != null && x.jimMsgId == recalledRef.jimMsgId),
    );
    if (i < 0) return false;
    final next = [...arr];
    next[i] = next[i].recalled();
    _messages[conversationId] = next;
    _notify();
    return true;
  }

  bool get canSendPrivateText => !_disposed && _private?.textEnabled == true;

  bool get canSendPrivateAttachment =>
      !_disposed && _private?.flags.encryptedAttachments == true;

  Future<String?> pendingTextId(String cid) async {
    final c = conversationById(cid);
    if (!canSendPrivateText || c == null || !c.isE2ee || c.peerId == null) {
      return null;
    }
    return (await _private!.pendingText(cid, c.peerId!))?.clientId;
  }

  Future<ChatMessage> retryPrivateText(String cid, String id) async {
    final c = conversationById(cid);
    if (!canSendPrivateText || c == null || !c.isE2ee || c.peerId == null) {
      throw const E2eeException('PRIVATE_SEND_DISABLED');
    }
    final peer = c.peerId!;
    final saved = await _private!.pendingText(cid, peer);
    if (_disposed || saved == null || saved.clientId != id) {
      throw const E2eeException('OUTBOX_MISSING');
    }
    final response = await _private.retryText(
      cid,
      peer,
      id,
      saved.body['replyToId'] as String?,
    );
    final sent = _sentDm(response, cid, id);
    mergeMessage(cid, sent, countUnread: false);
    return sent;
  }

  /// 文本先原子提交密文与棘轮。失败时仅显式重发已存的密文。
  Future<ChatMessage> sendDmPayload(
    String conversationId,
    E2eePayload payload, {
    String? replyToId,
  }) async {
    final conv = conversationById(conversationId);
    if (conv == null) {
      throw const E2eeException('NO_CONVERSATION', '会话尚未加载，消息没有发出');
    }
    if (!conv.isE2ee || conv.peerId == null) {
      throw const E2eeException('NOT_DM', '无法确定私聊对方，消息没有发出');
    }
    if (payload.type == 'media') {
      throw const E2eeException('ENCRYPTED_ATTACHMENT_REQUIRED');
    }
    if (payload.type == 'text') {
      if (!canSendPrivateText) {
        throw const E2eeException('PRIVATE_SEND_DISABLED');
      }
      final id = _clientIdGen();
      final response = await _private!.sendText(
        conversationId: conversationId,
        peerId: conv.peerId!,
        clientId: id,
        payload: payload,
        replyToId: replyToId,
        claim: () => _claim(conv.peerId!),
      );
      final sent = _sentDm(response, conversationId, id);
      mergeMessage(conversationId, sent, countUnread: false);
      try {
        await clearDraft(conversationId);
      } catch (_) {
        // A confirmed message must never be sent again due to local draft IO.
        _error = '消息已发送，草稿清理失败';
        _notify();
      }
      return sent;
    }
    final peerKeys = await _claim(conv.peerId!);
    final envelope = await _e2ee.encrypt(
      peerId: conv.peerId!,
      peerKeys: peerKeys,
      payload: payload,
    );
    if (_disposed) throw const E2eeException('ACCOUNT_CLOSED');
    final sent = await _repository.sendEncrypted(
      conversationId: conversationId,
      clientId: _clientIdGen(),
      envelope: envelope,
      replyToId: replyToId,
    );
    if (!sent.encrypted ||
        sent.ciphertext == null ||
        sent.conversationId != conversationId) {
      throw const E2eeException('INVALID_ENCRYPTED_RESPONSE');
    }
    mergeMessage(conversationId, sent, countUnread: false);
    await clearDraft(conversationId);
    return sent;
  }

  Future<ChatMessage> sendGroupText(
    String conversationId,
    String text, {
    String? replyToId,
    StickerRef? sticker,
    String? mediaId,
  }) async {
    if (conversationById(conversationId)?.isGroup != true) {
      throw const E2eeException('GROUP_REQUIRED');
    }
    final sent = await _repository.sendGroupMessage(
      conversationId: conversationId,
      clientId: _clientIdGen(),
      text: text,
      replyToId: replyToId,
      sticker: sticker,
      mediaId: mediaId,
    );
    mergeMessage(conversationId, sent, countUnread: false);
    await clearDraft(conversationId);
    return sent;
  }

  /// 贴纸发送：私聊走加密载荷且不调 stickers/use（18_stk 实读）；
  /// 群聊先登记 use 再发明文贴纸消息。
  Future<ChatMessage> sendSticker(
    String conversationId,
    StickerRef sticker,
  ) async {
    final conv = conversationById(conversationId);
    if (conv == null) {
      throw const E2eeException('NO_CONVERSATION', '会话尚未加载，消息没有发出');
    }
    if (conv.isE2ee) {
      return sendDmPayload(
        conversationId,
        E2eePayload.sticker(sticker, text: sticker.glyph),
      );
    }
    if (!conv.isGroup) throw const E2eeException('GROUP_REQUIRED');
    final used = await _repository.useSticker(sticker.pack, sticker.id);
    return sendGroupText(conversationId, used.glyph, sticker: used);
  }

  Future<List<ClaimedDeviceKey>> _claim(String peer) async {
    if (_disposed || peer.isEmpty) throw const E2eeException('NO_PEER');
    final device = await _e2ee.ensureDevice();
    if (_disposed) throw const E2eeException('ACCOUNT_CLOSED');
    return _keys.claim(peerId: peer, myDeviceId: device.deviceId);
  }

  /// The legacy repository's plaintext request endpoint stays blocked.
  Future<void> sendEncryptedRequest(
    String peer,
    E2eePayload payload, {
    required String clientId,
  }) async {
    final client = _private;
    if (client == null ||
        !client.flags.canSendRequests ||
        peer.trim().isEmpty ||
        clientId.trim().isEmpty ||
        payload.type != 'text') {
      throw const E2eeException('ENCRYPTED_MESSAGE_REQUEST_UNAVAILABLE');
    }
    await client.requestMessage(
      userId: peer,
      claim: () => _claim(peer),
      payload: payload,
      clientId: clientId,
    );
  }

  ChatMessage _sentDm(
    Map<String, Object?> response,
    String cid,
    String clientId,
  ) {
    final raw = response['message'];
    if (_disposed ||
        raw is! Map ||
        raw['encrypted'] != true ||
        raw['ciphertext'] is! String ||
        !isLegacyOlmEnvelope(raw['ciphertext'] as String)) {
      throw const E2eeException('INVALID_ENCRYPTED_RESPONSE');
    }
    final message = ChatMessage.fromJson(
      Map<String, dynamic>.from(raw),
      myId: accountId,
      conversationId: cid,
    );
    if (message.id.isEmpty ||
        message.conversationId != cid ||
        (message.clientId != null && message.clientId != clientId)) {
      throw const E2eeException('INVALID_ENCRYPTED_RESPONSE');
    }
    return message;
  }

  Future<ChatMessage> sendPrivateAttachment(
    String cid, {
    required String clientId,
    required Uint8List bytes,
    required String fileName,
    required String mime,
    Uint8List? thumbnail,
    String? replyToId,
    required E2eePayload Function(AttachmentSecret, AttachmentSecret?)
    buildPayload,
  }) async {
    final client = _private;
    final c = conversationById(cid);
    if (client == null ||
        !client.flags.encryptedAttachments ||
        c == null ||
        !c.isE2ee ||
        c.peerId == null) {
      throw const E2eeException('ENCRYPTED_ATTACHMENT_UNAVAILABLE');
    }
    final response = await client.sendAttachment(
      conversationId: cid,
      peerId: c.peerId!,
      peerKeys: await _claim(c.peerId!),
      bytes: bytes,
      thumbnail: thumbnail,
      fileName: fileName,
      mime: mime,
      clientId: clientId,
      replyToId: replyToId,
      buildPayload: buildPayload,
    );
    final sent = _sentDm(response, cid, clientId);
    mergeMessage(cid, sent, countUnread: false);
    await clearDraft(cid);
    return sent;
  }

  /// 私聊图片：加密附件链（encryptAndUpload → grant-first →
  /// Olm 密封 media payload），密钥类字段只进加密包。
  Future<ChatMessage> sendPrivateImage(
    String cid, {
    required Uint8List bytes,
    required String fileName,
    required String mime,
    String? replyToId,
  }) => sendPrivateAttachment(
    cid,
    clientId: _clientIdGen(),
    bytes: bytes,
    fileName: fileName,
    mime: mime,
    replyToId: replyToId,
    buildPayload: (secret, thumb) => E2eePayload.media({
      ...secret.toOlmPayloadMetadata(),
      'kind': 'image',
      if (thumb != null) 'thumbnail': thumb.toOlmPayloadMetadata(),
    }),
  );

  Future<ChatMessage> sendPrivateMedia(
    String cid, {
    required Uint8List bytes,
    required String fileName,
    required String mime,
    required String kind,
    int? durationMs,
    String? replyToId,
  }) => sendPrivateAttachment(
    cid,
    clientId: _clientIdGen(),
    bytes: bytes,
    fileName: fileName,
    mime: mime,
    replyToId: replyToId,
    buildPayload: (secret, thumb) => E2eePayload.media({
      ...secret.toOlmPayloadMetadata(),
      'kind': kind,
      'name': fileName,
      'size': bytes.length,
      if (durationMs != null) 'duration': durationMs,
    }),
  );

  Future<ChatMessage> forwardPrivateAttachment({
    required String sourceMessageId,
    required String destConversationId,
    required String clientId,
    required AttachmentSecret original,
    AttachmentSecret? originalThumbnail,
    required E2eePayload Function(AttachmentSecret, AttachmentSecret?)
    buildPayload,
  }) async {
    final client = _private;
    final dest = conversationById(destConversationId);
    if (client == null ||
        !client.flags.encryptedForwards ||
        !client.flags.encryptedAttachments ||
        dest == null ||
        !dest.isE2ee ||
        dest.peerId == null) {
      throw const E2eeException('ENCRYPTED_FORWARD_UNAVAILABLE');
    }
    final response = await client.forwardAttachment(
      originalMessageId: sourceMessageId,
      conversationId: destConversationId,
      peerId: dest.peerId!,
      peerKeys: await _claim(dest.peerId!),
      original: original,
      originalThumbnail: originalThumbnail,
      buildPayload: buildPayload,
      clientId: clientId,
    );
    final sent = _sentDm(response, destConversationId, clientId);
    mergeMessage(destConversationId, sent, countUnread: false);
    return sent;
  }

  /// 转发：私聊目标重加密（明文包由上层解密后传入内存），
  /// 群聊目标明文（22_chat doForward 实读）。
  Future<ChatMessage> forward({
    required String sourceMessageId,
    required String destConversationId,
    E2eePayload? dmPayload,
    String? groupPlainText,
  }) async {
    final dest = conversationById(destConversationId);
    if (dest == null) {
      throw const E2eeException('NO_CONVERSATION', '目标会话尚未加载');
    }
    final clientId = 'fwd${_clientIdGen()}';
    final ChatMessage sent;
    if (dest.isE2ee) {
      final client = _private;
      if (client == null ||
          !client.flags.encryptedForwards ||
          dmPayload == null ||
          dmPayload.type != 'text' ||
          dest.peerId == null) {
        throw const E2eeException('ENCRYPTED_FORWARD_UNAVAILABLE');
      }
      final response = await client.forwardPrivate(
        originalMessageId: sourceMessageId,
        conversationId: destConversationId,
        peerId: dest.peerId!,
        peerKeys: await _claim(dest.peerId!),
        reencryptedPayload: dmPayload,
        clientId: clientId,
      );
      sent = _sentDm(response, destConversationId, clientId);
    } else {
      if (!dest.isGroup || dmPayload != null) {
        throw const E2eeException('GROUP_REQUIRED');
      }
      if (groupPlainText == null) {
        throw ArgumentError('群聊转发需要 groupPlainText');
      }
      sent = await _repository.forwardMessage(
        sourceMessageId: sourceMessageId,
        destConversationId: destConversationId,
        clientId: clientId,
        plainText: groupPlainText,
      );
    }
    mergeMessage(destConversationId, sent, countUnread: false);
    return sent;
  }

  // ---- 草稿（密文层）----

  /// 保存草稿密文并打标记。明文草稿加密（本地 DEK）TODO 上层完成，
  /// 本层只收密文（assertCiphertextOnly 守卫在 store 内）。
  Future<void> saveDraftCiphertext(
    String conversationId,
    String ciphertext,
  ) async {
    await _history.putDraftCiphertext(
      accountId: accountId,
      conversationId: conversationId,
      ciphertext: ciphertext,
    );
    _draftCids.add(conversationId);
    final c = conversationById(conversationId);
    if (c != null) _upsertConversation(c.copyWith(hasDraft: true));
    _notify();
  }

  Future<String?> draftCiphertext(String conversationId) => _history
      .getDraftCiphertext(accountId: accountId, conversationId: conversationId);

  Future<void> clearDraft(String conversationId) async {
    await _history.clearDraft(
      accountId: accountId,
      conversationId: conversationId,
    );
    _draftCids.remove(conversationId);
    final c = conversationById(conversationId);
    if (c != null && c.hasDraft) {
      _upsertConversation(c.copyWith(hasDraft: false));
      _notify();
    }
  }

  // ---- 输入中 ----

  /// 2 秒节流（22_chat sendTyping 实读）。
  Future<void> sendTyping(String conversationId) async {
    final now = _clock().millisecondsSinceEpoch;
    if (now - _lastTypingSentMs < 2000) return;
    _lastTypingSentMs = now;
    await _repository.sendTyping(conversationId);
  }

  void noteTyping(String conversationId, String userId, {int? untilMs}) {
    _typing[conversationId] = (
      userId: userId,
      untilMs: untilMs ?? _clock().millisecondsSinceEpoch + 5000,
    );
    _notify();
  }

  // ---- 消息请求 ----

  Future<bool> loadRequests() async {
    try {
      final result = await _repository.fetchMessageRequests();
      _requests = result.requests;
      _pendingRequests = result.pendingCount;
      _notify();
      return true;
    } on ApiFailure catch (e) {
      _error = e.code;
      _notify();
      return false;
    }
  }

  /// accept/delete/block；accept 回会话时并入列表（mracc 实读）。
  Future<Conversation?> actRequest(String id, String action) async {
    final conv = await _repository.actMessageRequest(id, action);
    _requests = _requests.where((r) => r.id != id).toList();
    if (_pendingRequests > 0) _pendingRequests--;
    if (conv != null) _upsertConversation(_withDraftMark(conv), toFront: true);
    _notify();
    return conv;
  }

  // ---- 贴纸包 ----

  Future<void> loadStickerPacks() async {
    try {
      final packs = await _repository.fetchStickerPacks();
      if (packs.isNotEmpty) _stickerPacks = packs;
      _notify();
    } on ApiFailure {
      // 离线保留内置包（18_stk 兜底语义）。
    }
  }

  // ---- 实时事件分发 ----

  /// SSE 事件分发（applyEvent 实读）。未知事件忽略不崩。
  void applyServerEvent(ServerEvent event) {
    final data = event.dataMap;
    switch (event.event) {
      case 'conversation.message':
        final raw = data?['message'];
        if (raw is! Map) return;
        final msg = ChatMessage.fromJson(
          Map<String, dynamic>.from(raw),
          myId: accountId,
          conversationId: data?['conversationId']?.toString() ?? '',
        );
        final cid = msg.conversationId.isNotEmpty
            ? msg.conversationId
            : data?['conversationId']?.toString() ?? '';
        if (cid.isEmpty) return;
        if (conversationById(cid) == null) {
          // 未知会话：拉列表补齐（applyEvent 同语义），消息先合并。
          mergeMessage(cid, msg);
          loadConversations();
        } else {
          mergeMessage(cid, msg);
        }
      case 'conversation.recall':
        final raw = data?['message'];
        if (raw is! Map) return;
        final ref = ChatMessage.fromJson(
          Map<String, dynamic>.from(raw),
          myId: accountId,
        );
        final cid = data?['conversationId']?.toString() ?? ref.conversationId;
        if (cid.isNotEmpty) applyRecall(cid, ref);
      case 'conversation.reaction':
        final cid = data?['conversationId']?.toString();
        final mid = data?['messageId']?.toString();
        final arr = cid == null ? null : _messages[cid];
        if (arr == null || mid == null) return;
        final i = arr.indexWhere((x) => x.id == mid);
        if (i < 0) return;
        final next = [...arr];
        next[i] = next[i].copyWith(
          reactions: data?['reactions'] is List
              ? List<Object?>.from(data!['reactions'] as List)
              : const [],
        );
        _messages[cid!] = next;
        _notify();
      case 'conversation.typing':
        final cid = data?['conversationId']?.toString();
        if (cid == null) return;
        if (data?['on'] == false) {
          _typing.remove(cid);
          _notify();
        } else {
          noteTyping(
            cid,
            data?['userId']?.toString() ?? '',
            untilMs: chatIntOrNull(data?['until']),
          );
        }
      case 'conversation.updated':
        final cid = data?['conversationId']?.toString();
        final c = cid == null ? null : conversationById(cid);
        if (c != null && data!.containsKey('avatar')) {
          _upsertConversation(
            c.copyWith(avatar: data['avatar']?.toString() ?? ''),
          );
          _notify();
        }
      case 'conversation.dissolved':
        final cid = data?['conversationId']?.toString();
        if (cid == null) return;
        _conversations = _conversations.where((c) => c.id != cid).toList();
        _messages.remove(cid);
        _cursors.remove(cid);
        _notify();
      case 'draft.sync':
        // 私聊草稿不同步（applyEvent 实读：dm 直接忽略）；
        // 群草稿只更新标记，正文由打开会话时 fetchGroupDraft 拉。
        final cid = data?['conversationId']?.toString();
        if (cid == null) return;
        final c = conversationById(cid);
        if (c == null || !c.isGroup) return;
        final draft = data?['draft'];
        final has =
            data?['cleared'] != true &&
            draft is Map &&
            (draft['text']?.toString().isNotEmpty ?? false);
        if (has) {
          _draftCids.add(cid);
        } else {
          _draftCids.remove(cid);
        }
        _upsertConversation(c.copyWith(hasDraft: has));
        _notify();
      default:
        if (event.event.startsWith('friend.')) onFriendEvent?.call(event);
      // 其余事件 TODO 待样本，透传忽略。
    }
  }

  void attachEvents(EventsClient client, {Stream<ServerEvent>? filtered}) {
    _eventsSub?.cancel();
    _eventsSub = (filtered ?? client.events).listen(applyServerEvent);
  }

  /// JuggleIM 启动：取凭据 → connect → 订阅收件/撤回。
  /// 503 = 未配置，回退 SSE（imUnavailable=true），不抛错。
  Future<bool> startJim() async {
    final jim = _jim;
    if (jim == null) return false;
    try {
      final credentials = await _repository.fetchImCredentials();
      if (_disposed) return false;
      await jim.connect(credentials);
      if (_disposed) {
        await jim.disconnect();
        return false;
      }
    } on ApiFailure catch (e) {
      if (e.status == 503) {
        _imUnavailable = true;
        _jimState = JimConnectionState.disconnected;
        _notify();
        return false;
      }
      rethrow;
    }
    _jimState = jim.state;
    _jimSub?.cancel();
    _jimRecallSub?.cancel();
    _jimSub = jim.incoming.listen((raw) {
      final conv = jimConversationOf(raw, _conversations);
      // 未启用 jim 的会话不收 SDK 消息（jimOnMessage 实读）。
      if (conv == null || !conv.jim.enabled) return;
      final msg = jimToChatMessage(raw, conv, myId: accountId);
      if (msg != null) mergeMessage(conv.id, msg);
    });
    _jimRecallSub = jim.recalled.listen((raw) {
      final conv = jimConversationOf(raw, _conversations);
      if (conv == null || !conv.jim.enabled) return;
      applyRecall(
        conv.id,
        ChatMessage(id: 'jim:${raw.messageId}', jimMsgId: raw.messageId),
      );
    });
    _notify();
    return true;
  }

  Future<void> stopJim() async {
    await _jimSub?.cancel();
    await _jimRecallSub?.cancel();
    await _jim?.disconnect();
    _jimState = JimConnectionState.disconnected;
    _notify();
  }

  @override
  void dispose() {
    _disposed = true;
    _jimSub?.cancel();
    _jimRecallSub?.cancel();
    _eventsSub?.cancel();
    super.dispose();
  }
}

final chatControllerProvider = ChangeNotifierProvider<ChatController>((ref) {
  final receiver = ref.watch(stage5ReceiverProvider);
  final controller = ChatController(
    accountId: ref.watch(currentAccountIdProvider),
    repository: ref.watch(chatRepositoryProvider),
    e2ee: ref.watch(e2eeEngineProvider),
    keysRepository: ref.watch(e2eeKeysRepositoryProvider),
    historyStore: ref.watch(encryptedHistoryStoreProvider),
    privateClient: ref.watch(privateCiphertextClientProvider),
    jimAdapter: receiver?.adapter,
  );
  if (receiver != null) {
    attachReceiver(
      receiver,
      (stream) => controller.attachEvents(receiver.client, filtered: stream),
      () async {
        await controller.startJim();
      },
    );
    if (receiver.sdk != null) {
      ref.onDispose(() => stopController(controller.stopJim));
    }
  }
  // ChangeNotifierProvider 自动 dispose，勿重复 onDispose。
  return controller;
});
