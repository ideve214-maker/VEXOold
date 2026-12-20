import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/data/post_dto.dart';
import '../../feed/state/post_entities.dart';
import '../data/community_dto.dart';
import '../data/community_repository.dart';

/// 单个频道的消息状态。
@immutable
class ChannelMessagesState {
  const ChannelMessagesState({
    this.messages = const [],
    this.pins = const [],
    this.cursor,
    this.loading = false,
    this.loadingMore = false,
    this.error,
  });

  /// 时间正序（旧在前新在后，照旧版列表顺序）。
  final List<ChannelMessageDto> messages;
  final List<String> pins;
  final String? cursor;
  final bool loading;
  final bool loadingMore;
  final String? error;

  bool get hasMore => cursor != null;

  ChannelMessagesState copyWith({
    List<ChannelMessageDto>? messages,
    List<String>? pins,
    String? cursor,
    bool clearCursor = false,
    bool? loading,
    bool? loadingMore,
    String? error,
    bool clearError = false,
  }) => ChannelMessagesState(
    messages: messages ?? this.messages,
    pins: pins ?? this.pins,
    cursor: clearCursor ? null : (cursor ?? this.cursor),
    loading: loading ?? this.loading,
    loadingMore: loadingMore ?? this.loadingMore,
    error: clearError ? null : (error ?? this.error),
  );
}

/// 社区状态（阶段4）：发现/已加入、详情、成员角色、邀请码、频道消息。
///
/// - 按账号隔离：一个实例只服务一个 accountId，provider 随当前账号
///   切换重建（在途响应另有 AuthenticatedClient 代次守卫）；
/// - 单条 patch：加入/退出/角色/移出只改目标社区一条、列表顺序不动
///   （点击不回顶部）；成员增删保持其余顺序，失败回滚原位置；
/// - 乐观更新：加入/退出/申请/角色/移出/改名/置顶/删消息先改本地，
///   服务器失败回滚快照；同社区同成员操作串行排队防并发乱序；
/// - 权限先过纯逻辑（canCommunity/canManageMember/assignableRoles），
///   无权限本地直接拒绝不发请求，服务器仍是最终裁判；
/// - 详情 403/404/410 记录 CommunityGoneInfo，下架/不存在时从列表
///   移除（照 cmGoneHandle），封禁保留条目。
class CommunityController extends ChangeNotifier {
  CommunityController({
    required this.accountId,
    required CommunityRepository repository,
  }) : _repository = repository;

  final String accountId;
  final CommunityRepository _repository;

  List<CommunityDto> _communities = const [];
  final Map<String, List<CommunityInviteDto>> _invites = {};
  final Map<String, ChannelMessagesState> _channelMessages = {};
  final Map<String, CommunityGoneInfo> _gone = {};
  final Map<String, Future<bool>> _queues = {};
  bool _loading = false;
  String? _error;
  bool _disposed = false;
  int _tmpSeq = 0;

  List<CommunityDto> get communities => _communities;
  List<CommunityDto> get joinedCommunities =>
      List.unmodifiable(_communities.where((c) => c.joined));
  List<CommunityDto> get discoverCommunities =>
      List.unmodifiable(_communities.where((c) => !c.joined));
  bool get loading => _loading;
  String? get error => _error;

  CommunityDto? communityOf(String id) {
    for (final c in _communities) {
      if (c.id == id) return c;
    }
    return null;
  }

  List<CommunityInviteDto> invitesOf(String communityId) =>
      _invites[communityId] ?? const [];

  ChannelMessagesState channelMessagesOf(String channelId) =>
      _channelMessages[channelId] ?? const ChannelMessagesState();

  CommunityGoneInfo? goneOf(String communityId) => _gone[communityId];

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  /// 同 key 操作串行（并发审批/角色变更本地一致）。
  Future<bool> _enqueue(String key, Future<bool> Function() run) {
    // 队列空时立即执行，乐观更新同步生效；忙时排队串行。
    final prev = _queues[key];
    final Future<bool> next = (prev == null ? run() : prev.then((_) => run()))
        .catchError((Object e) {
          _error = e.toString();
          _notify();
          return false;
        });
    _queues[key] = next;
    next.whenComplete(() {
      if (_queues[key] == next) _queues.remove(key);
    });
    return next;
  }

  void _patchCommunity(String id, CommunityDto Function(CommunityDto) f) {
    _communities = List.unmodifiable([
      for (final c in _communities) c.id == id ? f(c) : c,
    ]);
  }

  /// 发现+已加入合并加载（照 loadCommunities：我的在前且算已加入，
  /// 申请中除外；发现列表补未见过的）。
  Future<bool> loadCommunities() async {
    _loading = true;
    _notify();
    try {
      final results = await Future.wait([
        _repository.fetchCommunities(mine: true),
        _repository.fetchCommunities(mine: false),
      ]);
      final map = <String, CommunityDto>{};
      for (final c in results[0]) {
        map[c.id] = c.pending
            ? c
            : c.copyWith(
                joined: true,
                joinStatus: CommunityJoinStatus.joined,
                myRole: c.myRole == CommunityRole.none
                    ? CommunityRole.member
                    : c.myRole,
              );
      }
      for (final c in results[1]) {
        map.putIfAbsent(c.id, () => c);
      }
      _communities = List.unmodifiable(map.values);
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  /// 详情加载：单条 patch 不动顺序；详情成员为空时保留已有成员
  /// （照 loadCommunity 的 mb 合并）。不可访问记录 gone 信息。
  Future<bool> loadCommunity(String id) async {
    try {
      final detail = await _repository.fetchCommunity(id);
      _gone.remove(id);
      final existing = communityOf(id);
      if (existing == null) {
        _communities = List.unmodifiable([..._communities, detail]);
      } else {
        _patchCommunity(
          id,
          (_) => detail.members.isEmpty && existing.members.isNotEmpty
              ? detail.copyWith(members: existing.members)
              : detail,
        );
      }
      _error = null;
      _notify();
      return true;
    } on CommunityGoneException catch (e) {
      _gone[id] = e.info;
      if (e.info.shouldDropFromList) {
        _communities = List.unmodifiable(_communities.where((c) => c.id != id));
      }
      _error = e.info.userMessage;
      _notify();
      return false;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<bool> createCommunity(CreateCommunityInput input) async {
    if (input.validate() != null) return false;
    try {
      final created = await _repository.createCommunity(input);
      // 旧版 unshift 到已加入列表头。
      _communities = List.unmodifiable([
        created,
        ..._communities.where((c) => c.id != created.id),
      ]);
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<bool> editCommunity(String id, EditCommunityInput input) {
    final c = communityOf(id);
    if (c == null || !c.can(CommunityAction.editInfo)) {
      return Future.value(false);
    }
    if (input.validate() != null) return Future.value(false);
    return _enqueue('cm:$id', () async {
      final snapshot = c;
      _patchCommunity(
        id,
        (x) => x.copyWith(
          name: input.name?.trim(),
          description: input.description?.trim(),
          cover: input.cover,
          avatar: input.avatar,
        ),
      );
      _notify();
      try {
        final updated = await _repository.editCommunity(id, input);
        if (updated != null) {
          _patchCommunity(
            id,
            (x) => updated.members.isEmpty && x.members.isNotEmpty
                ? updated.copyWith(members: x.members)
                : updated,
          );
        }
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchCommunity(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 公开社区直接加入（乐观，失败回滚；成功后拉详情校准）。
  Future<bool> joinCommunity(String id) {
    final c = communityOf(id);
    if (c == null || !c.canJoinDirectly) return Future.value(false);
    return _enqueue('cm:$id', () async {
      final snapshot = communityOf(id)!;
      _patchCommunity(
        id,
        (x) => x.copyWith(
          joined: true,
          joinStatus: CommunityJoinStatus.joined,
          myRole: CommunityRole.member,
          memberCount: x.memberCount + 1,
        ),
      );
      _notify();
      try {
        await _repository.joinCommunity(id);
      } catch (e) {
        _patchCommunity(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
      _error = null;
      _notify();
      // 旧版 join 后 loadCommunity 校准；失败保留乐观值。
      await loadCommunity(id);
      return true;
    });
  }

  /// 私密社区申请加入。服务器可能直接通过（pending=false）。
  Future<bool> applyCommunity(String id) {
    final c = communityOf(id);
    if (c == null || !c.canApply) return Future.value(false);
    return _enqueue('cm:$id', () async {
      final snapshot = communityOf(id)!;
      _patchCommunity(
        id,
        (x) => x.copyWith(joinStatus: CommunityJoinStatus.pending),
      );
      _notify();
      try {
        final pending = await _repository.applyCommunity(id);
        if (!pending) {
          _patchCommunity(
            id,
            (x) => x.copyWith(
              joined: true,
              joinStatus: CommunityJoinStatus.joined,
              myRole: CommunityRole.member,
              memberCount: x.memberCount + 1,
            ),
          );
        }
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchCommunity(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 退出（所有者不能退出，照 leave2 的 r!='所有者'）。
  Future<bool> leaveCommunity(String id) {
    final c = communityOf(id);
    if (c == null || !c.joined || c.myRole == CommunityRole.owner) {
      return Future.value(false);
    }
    return _enqueue('cm:$id', () async {
      final snapshot = communityOf(id)!;
      _patchCommunity(
        id,
        (x) => x.copyWith(
          joined: false,
          joinStatus: CommunityJoinStatus.none,
          myRole: CommunityRole.none,
          memberCount: x.memberCount > 0 ? x.memberCount - 1 : 0,
          members: List.unmodifiable(
            x.members.where((m) => m.userId != accountId),
          ),
        ),
      );
      _notify();
      try {
        await _repository.leaveCommunity(id);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchCommunity(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 解散（仅所有者，服务器确认后才移除，照 dis2）。
  Future<bool> dissolveCommunity(String id) {
    final c = communityOf(id);
    if (c == null || !c.can(CommunityAction.dissolve)) {
      return Future.value(false);
    }
    return _enqueue('cm:$id', () async {
      try {
        await _repository.dissolveCommunity(id);
      } catch (e) {
        _error = e.toString();
        _notify();
        return false;
      }
      for (final ch in c.channels) {
        _channelMessages.remove(ch.id);
      }
      _invites.remove(id);
      _communities = List.unmodifiable(_communities.where((x) => x.id != id));
      _error = null;
      _notify();
      return true;
    });
  }

  Future<bool> loadInvites(String communityId) async {
    final c = communityOf(communityId);
    if (c == null || !c.can(CommunityAction.invite)) return false;
    try {
      _invites[communityId] = await _repository.fetchInvites(communityId);
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<CommunityInviteDto?> createInvite(String communityId) async {
    final c = communityOf(communityId);
    if (c == null || !c.can(CommunityAction.invite)) return null;
    try {
      final invite = await _repository.createInvite(communityId);
      _invites[communityId] = List.unmodifiable([
        invite,
        ...invitesOf(communityId).where((i) => i.id != invite.id),
      ]);
      _error = null;
      _notify();
      return invite;
    } catch (e) {
      _error = e.toString();
      _notify();
      return null;
    }
  }

  Future<bool> revokeInvite(String communityId, String inviteId) async {
    final c = communityOf(communityId);
    if (c == null || !c.can(CommunityAction.invite)) return false;
    final snapshot = invitesOf(communityId);
    _invites[communityId] = List.unmodifiable([
      for (final i in snapshot)
        i.id == inviteId ? i.copyWith(revoked: true) : i,
    ]);
    _notify();
    try {
      await _repository.revokeInvite(communityId, inviteId);
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _invites[communityId] = snapshot;
      _error = e.toString();
      _notify();
      return false;
    }
  }

  /// 邀请码加入：成功后重拉列表校准（照 joincode）。
  Future<bool> joinByCode(String code) async {
    if (code.trim().isEmpty) return false;
    try {
      final result = await _repository.joinByCode(code);
      final community = result.community;
      if (community != null && communityOf(community.id) == null) {
        _communities = List.unmodifiable([community, ..._communities]);
      }
      _error = null;
      _notify();
      await loadCommunities();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  /// 设置成员角色：先过 assignable 矩阵，乐观 patch 顺序不变。
  Future<bool> setMemberRole(
    String communityId,
    String userId,
    CommunityRole role,
  ) {
    final c = communityOf(communityId);
    final target = c?.memberOf(userId);
    if (c == null || target == null || userId == accountId) {
      return Future.value(false);
    }
    if (!assignableRoles(c.myRole, target.role).contains(role)) {
      return Future.value(false);
    }
    return _enqueue('member:$communityId:$userId', () async {
      final snapshot = communityOf(communityId)!;
      _patchCommunity(
        communityId,
        (x) => x.copyWith(
          members: List.unmodifiable([
            for (final m in x.members)
              m.userId == userId ? m.copyWith(role: role) : m,
          ]),
        ),
      );
      _notify();
      try {
        await _repository.setMemberRole(communityId, userId, role);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchCommunity(communityId, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 移出成员：canManage 矩阵，乐观移除失败回滚原位置。
  Future<bool> kickMember(String communityId, String userId) {
    final c = communityOf(communityId);
    final target = c?.memberOf(userId);
    if (c == null || target == null || userId == accountId) {
      return Future.value(false);
    }
    if (!canManageMember(c.myRole, target.role)) return Future.value(false);
    return _enqueue('member:$communityId:$userId', () async {
      final snapshot = communityOf(communityId)!;
      _patchCommunity(
        communityId,
        (x) => x.copyWith(
          members: List.unmodifiable(
            x.members.where((m) => m.userId != userId),
          ),
          memberCount: x.memberCount > 0 ? x.memberCount - 1 : 0,
        ),
      );
      _notify();
      try {
        await _repository.kickMember(communityId, userId);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchCommunity(communityId, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> createChannel(String communityId, CreateChannelInput input) {
    final c = communityOf(communityId);
    if (c == null || !c.can(CommunityAction.addChannel)) {
      return Future.value(false);
    }
    if (input.validate() != null) return Future.value(false);
    // 旧版本地同名拦截（mkch 演示分支）；联网版服务器裁判，这里同样先拦。
    final name = input.name.trim().toLowerCase();
    if (c.channels.any((ch) => ch.name.toLowerCase() == name)) {
      return Future.value(false);
    }
    return _enqueue('cm:$communityId', () async {
      try {
        final channel = await _repository.createChannel(communityId, input);
        _patchCommunity(
          communityId,
          (x) =>
              x.copyWith(channels: List.unmodifiable([...x.channels, channel])),
        );
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> renameChannel(
    String communityId,
    String channelId,
    String name,
  ) {
    final c = communityOf(communityId);
    if (c == null || !c.can(CommunityAction.editChannel)) {
      return Future.value(false);
    }
    if (name.trim().runes.isEmpty || name.trim().runes.length > 20) {
      return Future.value(false);
    }
    return _enqueue('cm:$communityId', () async {
      final snapshot = communityOf(communityId)!;
      _patchCommunity(
        communityId,
        (x) => x.copyWith(
          channels: List.unmodifiable([
            for (final ch in x.channels)
              ch.id == channelId ? ch.copyWith(name: name.trim()) : ch,
          ]),
        ),
      );
      _notify();
      try {
        await _repository.renameChannel(channelId, name);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchCommunity(communityId, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> deleteChannel(String communityId, String channelId) {
    final c = communityOf(communityId);
    if (c == null || !c.can(CommunityAction.delChannel)) {
      return Future.value(false);
    }
    return _enqueue('cm:$communityId', () async {
      try {
        await _repository.deleteChannel(channelId);
      } catch (e) {
        _error = e.toString();
        _notify();
        return false;
      }
      _channelMessages.remove(channelId);
      _patchCommunity(
        communityId,
        (x) => x.copyWith(
          channels: List.unmodifiable(
            x.channels.where((ch) => ch.id != channelId),
          ),
        ),
      );
      _error = null;
      _notify();
      return true;
    });
  }

  CommunityDto? _communityOfChannel(String channelId) {
    for (final c in _communities) {
      if (c.channels.any((ch) => ch.id == channelId)) return c;
    }
    return null;
  }

  ChannelDto? _channelOf(String channelId) {
    for (final c in _communities) {
      for (final ch in c.channels) {
        if (ch.id == channelId) return ch;
      }
    }
    return null;
  }

  void _setChannelState(String channelId, ChannelMessagesState state) {
    _channelMessages[channelId] = state;
    _notify();
  }

  /// 频道消息首屏（旧版整表替换；本地乐观临时消息保留在尾部）。
  Future<bool> loadChannelMessages(String channelId) async {
    final prev = channelMessagesOf(channelId);
    _setChannelState(channelId, prev.copyWith(loading: true, clearError: true));
    try {
      final result = await _repository.fetchChannelMessages(channelId);
      final pending = prev.messages.where((m) => m.pending).toList();
      final ids = result.messages.map((m) => m.id).toSet();
      _setChannelState(
        channelId,
        ChannelMessagesState(
          messages: List.unmodifiable([
            ...result.messages,
            ...pending.where((m) => !ids.contains(m.id)),
          ]),
          pins: result.pins,
          cursor: result.nextCursor,
        ),
      );
      return true;
    } catch (e) {
      _setChannelState(
        channelId,
        channelMessagesOf(
          channelId,
        ).copyWith(loading: false, error: e.toString()),
      );
      return false;
    }
  }

  /// 向上翻页：旧页 prepend、按 id 去重、顺序稳定；并发同游标只发一次。
  Future<bool> loadMoreChannelMessages(String channelId) async {
    final state = channelMessagesOf(channelId);
    final cursor = state.cursor;
    if (cursor == null || state.loadingMore || state.loading) return false;
    _setChannelState(channelId, state.copyWith(loadingMore: true));
    try {
      final result = await _repository.fetchChannelMessages(
        channelId,
        cursor: cursor,
      );
      final current = channelMessagesOf(channelId);
      final known = current.messages.map((m) => m.id).toSet();
      _setChannelState(
        channelId,
        current.copyWith(
          messages: List.unmodifiable([
            ...result.messages.where((m) => !known.contains(m.id)),
            ...current.messages,
          ]),
          // 翻页回包 pins 以服务器为准（若带回）。
          pins: result.pins.isNotEmpty ? result.pins : current.pins,
          cursor: result.nextCursor,
          clearCursor: result.nextCursor == null,
          loadingMore: false,
          clearError: true,
        ),
      );
      return true;
    } catch (e) {
      _setChannelState(
        channelId,
        channelMessagesOf(
          channelId,
        ).copyWith(loadingMore: false, error: e.toString()),
      );
      return false;
    }
  }

  /// 发送频道消息：乐观临时条目，成功原位替换，失败移除（照 cmsend）。
  /// 公告频道版主以上、@所有人管理员以上（msgPerm 语义）。
  Future<bool> sendChannelMessage(
    String channelId, {
    String? text,
    String? mediaId,
  }) async {
    final community = _communityOfChannel(channelId);
    final channel = _channelOf(channelId);
    if (community == null || channel == null) return false;
    if (!community.canPostIn(channel)) return false;
    final t = text?.trim() ?? '';
    if (t.contains('@所有人') && !community.can(CommunityAction.atAll)) {
      return false;
    }
    if (t.isEmpty && (mediaId == null || mediaId.isEmpty)) return false;
    final tmpId = 'tmp-${++_tmpSeq}';
    final tmp = ChannelMessageDto(
      id: tmpId,
      author: AuthorDto(id: accountId),
      text: t,
      createdAtMs: DateTime.now().millisecondsSinceEpoch,
      pending: true,
    );
    final prev = channelMessagesOf(channelId);
    _setChannelState(
      channelId,
      prev.copyWith(messages: List.unmodifiable([...prev.messages, tmp])),
    );
    try {
      final sent = await _repository.sendChannelMessage(
        channelId,
        text: t.isEmpty ? null : t,
        mediaId: mediaId,
      );
      final current = channelMessagesOf(channelId);
      final i = current.messages.indexWhere((m) => m.id == tmpId);
      final messages = [...current.messages];
      if (i >= 0) {
        messages[i] = sent;
      } else if (!messages.any((m) => m.id == sent.id)) {
        messages.add(sent);
      }
      _setChannelState(
        channelId,
        current.copyWith(messages: List.unmodifiable(messages)),
      );
      return true;
    } catch (e) {
      final current = channelMessagesOf(channelId);
      _setChannelState(
        channelId,
        current.copyWith(
          messages: List.unmodifiable(
            current.messages.where((m) => m.id != tmpId),
          ),
          error: e.toString(),
        ),
      );
      return false;
    }
  }

  /// 置顶/取消置顶/删除消息（chMsgAct）：权限照 msgPerm，
  /// 删自己的消息不需要管理等级。乐观更新，失败回滚。
  Future<bool> channelMessageAction(
    String channelId,
    String action,
    String messageId,
  ) async {
    final community = _communityOfChannel(channelId);
    if (community == null || !community.joined) return false;
    final state = channelMessagesOf(channelId);
    ChannelMessageDto? message;
    for (final m in state.messages) {
      if (m.id == messageId) message = m;
    }
    final allowed = switch (action) {
      'pin' || 'unpin' => community.can(CommunityAction.pinMsg),
      'delete' =>
        (message?.isMine(accountId) ?? false) ||
            community.can(CommunityAction.delMsg),
      _ => false,
    };
    if (!allowed) return false;
    final snapshot = state;
    final pins = [...state.pins];
    if (action == 'pin' && !pins.contains(messageId)) pins.add(messageId);
    if (action == 'unpin') pins.remove(messageId);
    if (action == 'delete') pins.remove(messageId);
    _setChannelState(
      channelId,
      state.copyWith(
        pins: List.unmodifiable(pins),
        messages: action == 'delete'
            ? List.unmodifiable(state.messages.where((m) => m.id != messageId))
            : state.messages,
      ),
    );
    try {
      final serverPins = await _repository.channelMessageAction(
        action,
        messageId,
      );
      if (serverPins != null) {
        _setChannelState(
          channelId,
          channelMessagesOf(channelId).copyWith(pins: serverPins),
        );
      }
      return true;
    } catch (e) {
      _setChannelState(channelId, snapshot.copyWith(error: e.toString()));
      return false;
    }
  }

  /// 社区下架申诉（cmAppealSend：至少 4 字，成功后本地标 pending）。
  Future<bool> appealCommunity(String communityId, String body) async {
    if (body.trim().runes.length < 4) return false;
    try {
      await _repository.appealCommunity(communityId, body);
      final gone = _gone[communityId];
      if (gone != null) {
        _gone[communityId] = gone.copyWith(
          appealable: false,
          appealStatus: 'pending',
        );
      }
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }
}

final communityControllerProvider = ChangeNotifierProvider<CommunityController>(
  (ref) {
    final accountId = ref.watch(currentAccountIdProvider);
    return CommunityController(
      accountId: accountId,
      repository: ref.watch(communityRepositoryProvider),
    );
  },
);
