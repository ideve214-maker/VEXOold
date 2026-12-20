import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'community_dto.dart';

/// 社区详情不可访问（403/404/410）时抛，携带申诉信息。
class CommunityGoneException implements Exception {
  const CommunityGoneException(this.info);
  final CommunityGoneInfo info;
  @override
  String toString() => 'CommunityGoneException(${info.status} ${info.code})';
}

/// 邀请码加入结果。旧版 joincode 只看 200 后重拉列表，
/// 回包是否带 community 未证实，TODO 待样本；带了才解析。
class JoinCodeResult {
  const JoinCodeResult({this.community});
  final CommunityDto? community;
}

/// CommunityController 依赖的最小接口（测试可注入假实现）。
abstract interface class CommunityRepository {
  Future<List<CommunityDto>> fetchCommunities({
    required bool mine,
    CancelToken? cancel,
  });
  Future<CommunityDto> fetchCommunity(String id, {CancelToken? cancel});
  Future<CommunityDto> createCommunity(CreateCommunityInput input);
  Future<CommunityDto?> editCommunity(String id, EditCommunityInput input);

  /// 私密申请。返回 true = 申请待审（r.j.pending），false = 已直接加入。
  Future<bool> applyCommunity(String id);
  Future<void> joinCommunity(String id);
  Future<void> leaveCommunity(String id);
  Future<void> dissolveCommunity(String id);
  Future<List<CommunityInviteDto>> fetchInvites(String communityId);
  Future<CommunityInviteDto> createInvite(String communityId);
  Future<void> revokeInvite(String communityId, String inviteId);
  Future<JoinCodeResult> joinByCode(String code);
  Future<void> setMemberRole(
    String communityId,
    String userId,
    CommunityRole role,
  );
  Future<void> kickMember(String communityId, String userId);
  Future<ChannelDto> createChannel(
    String communityId,
    CreateChannelInput input,
  );
  Future<void> renameChannel(String channelId, String name);
  Future<void> deleteChannel(String channelId);
  Future<ChannelMessagesResult> fetchChannelMessages(
    String channelId, {
    String? cursor,
    CancelToken? cancel,
  });
  Future<ChannelMessageDto> sendChannelMessage(
    String channelId, {
    String? text,
    String? mediaId,
  });

  /// 置顶/取消置顶/删除频道消息。返回服务器 pins（回包无 pins 为 null）。
  Future<List<String>?> channelMessageAction(String action, String messageId);
  Future<void> appealCommunity(String communityId, String body);
}

/// 社区接口仓储。路径照 API清单.md 与旧源码：
/// GET /api/communities[?mine=1]、POST /api/communities、
/// GET /api/communities/:id、POST .../edit|apply|join|leave|dissolve、
/// GET/POST .../invites、POST .../invites/revoke、POST /api/communities/join-code、
/// POST .../role|kick|channels、POST /api/channels/:id/rename|delete、
/// GET/POST /api/channels/:id/messages、
/// POST /api/channel-messages/:id/{pin,unpin,delete}、POST /api/appeals。
class HttpCommunityRepository implements CommunityRepository {
  HttpCommunityRepository(this._client);

  final AuthenticatedClient _client;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  CommunityDto _communityOf(Map<String, dynamic> json) {
    final c = json['community'];
    if (c is! Map) throw const ApiFailure(200, 'BAD_RESPONSE');
    return CommunityDto.fromJson(Map<String, dynamic>.from(c));
  }

  @override
  Future<List<CommunityDto>> fetchCommunities({
    required bool mine,
    CancelToken? cancel,
  }) async {
    final reply = await _client.get(
      '/api/communities',
      query: {if (mine) 'mine': 1},
      cancel: cancel,
    );
    final json = _okJson(reply);
    final list = json['communities'];
    return list is List
        ? List<CommunityDto>.unmodifiable([
            for (final e in list)
              if (e is Map) CommunityDto.fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
  }

  @override
  Future<CommunityDto> fetchCommunity(String id, {CancelToken? cancel}) async {
    final cid = checkedCommunityId(id);
    final reply = await _client.get('/api/communities/$cid', cancel: cancel);
    if (!reply.ok) {
      if (reply.status == 403 || reply.status == 404 || reply.status == 410) {
        throw CommunityGoneException(
          CommunityGoneInfo.fromError(cid, reply.status, reply.json),
        );
      }
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return _communityOf(reply.json);
  }

  @override
  Future<CommunityDto> createCommunity(CreateCommunityInput input) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    final reply = await _client.post('/api/communities', body: input.toJson());
    return _communityOf(_okJson(reply));
  }

  @override
  Future<CommunityDto?> editCommunity(
    String id,
    EditCommunityInput input,
  ) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    final reply = await _client.post(
      '/api/communities/${checkedCommunityId(id)}/edit',
      body: input.toJson(),
    );
    final json = _okJson(reply);
    // saveCmLook 读 r.j.community；cmedit2 不读回包。缺失返回 null。
    return json['community'] is Map ? _communityOf(json) : null;
  }

  @override
  Future<bool> applyCommunity(String id) async {
    final reply = await _client.post(
      '/api/communities/${checkedCommunityId(id)}/apply',
    );
    final json = _okJson(reply);
    return profileBool(json['pending']);
  }

  @override
  Future<void> joinCommunity(String id) async {
    _okJson(
      await _client.post('/api/communities/${checkedCommunityId(id)}/join'),
    );
  }

  @override
  Future<void> leaveCommunity(String id) async {
    _okJson(
      await _client.post('/api/communities/${checkedCommunityId(id)}/leave'),
    );
  }

  @override
  Future<void> dissolveCommunity(String id) async {
    _okJson(
      await _client.post('/api/communities/${checkedCommunityId(id)}/dissolve'),
    );
  }

  @override
  Future<List<CommunityInviteDto>> fetchInvites(String communityId) async {
    final reply = await _client.get(
      '/api/communities/${checkedCommunityId(communityId)}/invites',
    );
    final json = _okJson(reply);
    final list = json['invites'];
    return list is List
        ? List<CommunityInviteDto>.unmodifiable([
            for (final e in list)
              if (e is Map)
                CommunityInviteDto.fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
  }

  @override
  Future<CommunityInviteDto> createInvite(String communityId) async {
    final reply = await _client.post(
      '/api/communities/${checkedCommunityId(communityId)}/invites',
    );
    final json = _okJson(reply);
    final invite = json['invite'];
    if (invite is! Map) throw const ApiFailure(200, 'BAD_RESPONSE');
    return CommunityInviteDto.fromJson(Map<String, dynamic>.from(invite));
  }

  @override
  Future<void> revokeInvite(String communityId, String inviteId) async {
    _okJson(
      await _client.post(
        '/api/communities/${checkedCommunityId(communityId)}/invites/revoke',
        // 旧版 {id} 原样发（字符串形态来自 data-v 拼接）。
        body: {'id': userIdBody(inviteId)},
      ),
    );
  }

  @override
  Future<JoinCodeResult> joinByCode(String code) async {
    final trimmed = code.trim();
    if (trimmed.isEmpty) throw ArgumentError('请输入邀请码');
    final reply = await _client.post(
      '/api/communities/join-code',
      body: {'code': trimmed},
    );
    final json = _okJson(reply);
    return JoinCodeResult(
      community: json['community'] is Map ? _communityOf(json) : null,
    );
  }

  @override
  Future<void> setMemberRole(
    String communityId,
    String userId,
    CommunityRole role,
  ) async {
    _okJson(
      await _client.post(
        '/api/communities/${checkedCommunityId(communityId)}/role',
        // 旧版 {userId:Number(u)||u, role:'管理员'} 中文角色原样发。
        body: {'userId': userIdBody(userId), 'role': role.label},
      ),
    );
  }

  @override
  Future<void> kickMember(String communityId, String userId) async {
    _okJson(
      await _client.post(
        '/api/communities/${checkedCommunityId(communityId)}/kick',
        body: {'userId': userIdBody(userId)},
      ),
    );
  }

  @override
  Future<ChannelDto> createChannel(
    String communityId,
    CreateChannelInput input,
  ) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    final reply = await _client.post(
      '/api/communities/${checkedCommunityId(communityId)}/channels',
      body: input.toJson(),
    );
    final json = _okJson(reply);
    final channel = json['channel'];
    if (channel is! Map) throw const ApiFailure(200, 'BAD_RESPONSE');
    return ChannelDto.fromJson(Map<String, dynamic>.from(channel));
  }

  @override
  Future<void> renameChannel(String channelId, String name) async {
    final n = name.trim();
    if (n.runes.isEmpty || n.runes.length > 20) {
      throw ArgumentError('频道名需要 1 到 20 个字');
    }
    _okJson(
      await _client.post(
        '/api/channels/${checkedCommunityId(channelId)}/rename',
        body: {'name': n},
      ),
    );
  }

  @override
  Future<void> deleteChannel(String channelId) async {
    _okJson(
      await _client.post(
        '/api/channels/${checkedCommunityId(channelId)}/delete',
      ),
    );
  }

  @override
  Future<ChannelMessagesResult> fetchChannelMessages(
    String channelId, {
    String? cursor,
    CancelToken? cancel,
  }) async {
    final reply = await _client.get(
      '/api/channels/${checkedCommunityId(channelId)}/messages',
      // TODO 分页参数名未证实（旧版不带参），暂按信息流 cursor 约定。
      query: {if (cursor != null) 'cursor': cursor},
      cancel: cancel,
    );
    return ChannelMessagesResult.fromJson(_okJson(reply));
  }

  @override
  Future<ChannelMessageDto> sendChannelMessage(
    String channelId, {
    String? text,
    String? mediaId,
  }) async {
    final t = text?.trim();
    if ((t == null || t.isEmpty) && (mediaId == null || mediaId.isEmpty)) {
      throw ArgumentError('消息不能为空');
    }
    final reply = await _client.post(
      '/api/channels/${checkedCommunityId(channelId)}/messages',
      // 旧版文字 {text}、媒体 {mediaId}（78_chatbar），二选一。
      body: {
        if (mediaId != null && mediaId.isNotEmpty)
          'mediaId': userIdBody(mediaId)
        else
          'text': t,
      },
    );
    final json = _okJson(reply);
    final message = json['message'];
    if (message is! Map) throw const ApiFailure(200, 'BAD_RESPONSE');
    return ChannelMessageDto.fromJson(Map<String, dynamic>.from(message));
  }

  @override
  Future<List<String>?> channelMessageAction(
    String action,
    String messageId,
  ) async {
    if (action != 'pin' && action != 'unpin' && action != 'delete') {
      throw ArgumentError('Unsupported channel message action: $action');
    }
    final reply = await _client.post(
      '/api/channel-messages/${checkedCommunityId(messageId)}/$action',
    );
    final json = _okJson(reply);
    final pins = json['pins'];
    return pins is List
        ? List<String>.unmodifiable([for (final e in pins) profileIdString(e)])
        : null;
  }

  @override
  Future<void> appealCommunity(String communityId, String body) async {
    final text = body.trim();
    if (text.runes.length < 4 || text.runes.length > 4000) {
      throw ArgumentError('请填写至少 4 个字的申诉理由');
    }
    _okJson(
      await _client.post(
        '/api/appeals',
        body: {
          'kind': 'community',
          'related': communityId,
          'communityId': communityId,
          'body': text,
        },
      ),
    );
  }
}

final communityRepositoryProvider = Provider<CommunityRepository>(
  (ref) => HttpCommunityRepository(ref.watch(authenticatedClientProvider)),
);
