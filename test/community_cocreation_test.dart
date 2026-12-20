import 'dart:async';

import 'package:client/core/network/api_client.dart';
import 'package:client/core/network/authenticated_client.dart';
import 'package:client/features/auth/session.dart';
import 'package:client/features/cocreation/data/cocreation_dto.dart';
import 'package:client/features/cocreation/data/cocreation_repository.dart';
import 'package:client/features/cocreation/state/cocreation_controller.dart';
import 'package:client/features/community/data/community_dto.dart';
import 'package:client/features/community/data/community_repository.dart';
import 'package:client/features/community/state/community_controller.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'feed_fakes.dart';

// 本文件所有 fixture 均为 mock：按旧源码（21_cm / 15_perm / 70_actions /
// 79_v2 / 79b_ai）实际读取的键手写，不是生产服务器真实响应，不含真实 token。

AuthenticatedClient clientWith(FakeTransport transport) => AuthenticatedClient(
  transport.call,
  AuthSessionBinding(bearerOf: () => 'test-token'),
  sleeper: (_) async {},
);

Map<String, dynamic> authorJson(int id, [String? name]) => {
  'id': id,
  'displayName': name ?? '用户$id',
  'username': 'user$id',
  'avatar': {'letter': '用', 'color': '#3A3F46'},
};

Map<String, dynamic> communityJson({
  int id = 10,
  String name = '夜读角',
  bool joined = true,
  String role = '管理员',
  String visibility = 'public',
  String? joinStatus,
}) => {
  'id': id,
  'name': name,
  'description': '只讨论句子',
  'memberCount': 128,
  'joined': joined,
  'role': role,
  'visibility': visibility,
  if (joinStatus != null) 'joinStatus': joinStatus,
  'channels': [
    {'id': 100, 'name': '大厅', 'kind': '文字', 'isDefault': true},
    {'id': 101, 'name': '公告', 'kindKey': 'announce'},
  ],
  'members': [
    {...authorJson(1, '我'), 'role': role},
    {...authorJson(2, '版主乙'), 'role': '版主'},
    {...authorJson(3, '成员丙'), 'role': '成员'},
    {...authorJson(4, '所有者丁'), 'role': '所有者'},
  ],
  'owner': authorJson(4, '所有者丁'),
};

CommunityDto communityDto({
  String id = '10',
  CommunityRole myRole = CommunityRole.admin,
  bool joined = true,
  CommunityVisibility visibility = CommunityVisibility.public,
  CommunityJoinStatus joinStatus = CommunityJoinStatus.joined,
  int memberCount = 128,
}) => CommunityDto(
  id: id,
  name: '夜读角',
  description: '只讨论句子',
  memberCount: memberCount,
  joined: joined,
  myRole: myRole,
  visibility: visibility,
  joinStatus: joinStatus,
  channels: const [
    ChannelDto(id: '100', name: '大厅', isDefault: true),
    ChannelDto(id: '101', name: '公告', kind: ChannelKind.announce),
  ],
  members: [
    CommunityMemberDto(
      user: const AuthorDto(id: '1'),
      role: myRole,
    ),
    const CommunityMemberDto(
      user: AuthorDto(id: '2'),
      role: CommunityRole.moderator,
    ),
    const CommunityMemberDto(
      user: AuthorDto(id: '3'),
      role: CommunityRole.member,
    ),
    const CommunityMemberDto(
      user: AuthorDto(id: '4'),
      role: CommunityRole.owner,
    ),
  ],
);

class FakeCommunityRepository implements CommunityRepository {
  List<CommunityDto> mine = const [];
  List<CommunityDto> discover = const [];
  CommunityDto? detail;
  Object? detailError;
  List<CommunityInviteDto> invites = const [];
  ChannelMessagesResult messagesResult = const ChannelMessagesResult();
  ChannelMessagesResult moreMessagesResult = const ChannelMessagesResult();
  bool applyPending = true;
  final Set<String> failOps = {};
  final List<String> calls = [];

  void _maybeFail(String op) {
    calls.add(op);
    if (failOps.contains(op)) throw const ApiFailure(500, 'BOOM');
  }

  @override
  Future<List<CommunityDto>> fetchCommunities({
    required bool mine,
    CancelToken? cancel,
  }) async {
    calls.add('fetchCommunities:$mine');
    return mine ? this.mine : discover;
  }

  @override
  Future<CommunityDto> fetchCommunity(String id, {CancelToken? cancel}) async {
    calls.add('fetchCommunity:$id');
    if (detailError != null) throw detailError!;
    return detail!;
  }

  @override
  Future<CommunityDto> createCommunity(CreateCommunityInput input) async {
    _maybeFail('create');
    return communityDto(id: '99', myRole: CommunityRole.owner);
  }

  @override
  Future<CommunityDto?> editCommunity(
    String id,
    EditCommunityInput input,
  ) async {
    _maybeFail('edit');
    return null;
  }

  @override
  Future<bool> applyCommunity(String id) async {
    _maybeFail('apply');
    return applyPending;
  }

  @override
  Future<void> joinCommunity(String id) async => _maybeFail('join');

  @override
  Future<void> leaveCommunity(String id) async => _maybeFail('leave');

  @override
  Future<void> dissolveCommunity(String id) async => _maybeFail('dissolve');

  @override
  Future<List<CommunityInviteDto>> fetchInvites(String communityId) async {
    calls.add('invites');
    return invites;
  }

  @override
  Future<CommunityInviteDto> createInvite(String communityId) async {
    _maybeFail('createInvite');
    return const CommunityInviteDto(id: '7', code: 'ABC123', maxUses: 5);
  }

  @override
  Future<void> revokeInvite(String communityId, String inviteId) async =>
      _maybeFail('revokeInvite');

  @override
  Future<JoinCodeResult> joinByCode(String code) async {
    _maybeFail('joinByCode');
    return const JoinCodeResult();
  }

  @override
  Future<void> setMemberRole(
    String communityId,
    String userId,
    CommunityRole role,
  ) async => _maybeFail('setRole');

  @override
  Future<void> kickMember(String communityId, String userId) async =>
      _maybeFail('kick');

  @override
  Future<ChannelDto> createChannel(
    String communityId,
    CreateChannelInput input,
  ) async {
    _maybeFail('createChannel');
    return ChannelDto(id: '102', name: input.name, kind: input.kind);
  }

  @override
  Future<void> renameChannel(String channelId, String name) async =>
      _maybeFail('renameChannel');

  @override
  Future<void> deleteChannel(String channelId) async =>
      _maybeFail('deleteChannel');

  @override
  Future<ChannelMessagesResult> fetchChannelMessages(
    String channelId, {
    String? cursor,
    CancelToken? cancel,
  }) async {
    calls.add('messages:$channelId:$cursor');
    return cursor == null ? messagesResult : moreMessagesResult;
  }

  @override
  Future<ChannelMessageDto> sendChannelMessage(
    String channelId, {
    String? text,
    String? mediaId,
  }) async {
    _maybeFail('send');
    return ChannelMessageDto(
      id: '500',
      author: const AuthorDto(id: '1'),
      text: text ?? '',
    );
  }

  @override
  Future<List<String>?> channelMessageAction(
    String action,
    String messageId,
  ) async {
    _maybeFail('msgAction');
    return null;
  }

  @override
  Future<void> appealCommunity(String communityId, String body) async =>
      _maybeFail('appeal');
}

ExchangePostDto exchangeDto({
  String id = '20',
  bool mine = false,
  ExchangeStatus status = ExchangeStatus.open,
}) => ExchangePostDto(
  id: id,
  author: AuthorDto(id: mine ? '1' : '2'),
  category: ExchangeCategory.music,
  offers: '吉他入门',
  wants: '想学剪辑',
  status: status,
  mine: mine,
);

ProjectDto projectDto({
  String id = '30',
  ProjectStatus status = ProjectStatus.recruiting,
  ProjectMyStatus myStatus = ProjectMyStatus.none,
  bool isOwner = false,
  int memberCount = 2,
  int capacity = 5,
  List<ProjectRequestDto> requests = const [],
  List<ProjectMemberDto> members = const [],
  List<ProjectTaskDto> tasks = const [],
  List<ProjectNoticeDto> notices = const [],
  List<ProjectLinkDto> links = const [],
  List<ProjectFileDto> files = const [],
}) => ProjectDto(
  id: id,
  title: '校园二手书小程序',
  goal: '做出来',
  skills: const ['前端'],
  capacity: capacity,
  status: status,
  memberCount: memberCount,
  myStatus: myStatus,
  isOwner: isOwner,
  owner: const AuthorDto(id: '9'),
  progress: ProjectProgress.fromTasks(tasks),
  members: members,
  requests: requests,
  tasks: tasks,
  notices: notices,
  links: links,
  files: files,
);

class FakeCocreationRepository implements CocreationRepository {
  List<ExchangePostDto> exchange = const [];
  ExchangePostDto? createdPost;
  ExchangeMatchResult matchResult = const ExchangeMatchResult();
  List<ProjectDto> projects = const [];
  ProjectDto? detail;
  final Set<String> failOps = {};
  final List<String> calls = [];
  Completer<void>? approveGate;

  void _maybeFail(String op) {
    calls.add(op);
    if (failOps.contains(op)) throw const ApiFailure(500, 'BOOM');
  }

  @override
  Future<List<ExchangePostDto>> fetchExchange({
    ExchangeCategory? category,
    String? query,
    bool mine = false,
    CancelToken? cancel,
  }) async {
    calls.add('fetchExchange');
    return exchange;
  }

  @override
  Future<ExchangePostDto?> createExchange(ExchangeInput input) async {
    _maybeFail('createExchange');
    return createdPost;
  }

  @override
  Future<ExchangePostDto?> editExchange(String id, ExchangeInput input) async {
    _maybeFail('editExchange');
    return null;
  }

  @override
  Future<void> closeExchange(String id) async => _maybeFail('closeExchange');

  @override
  Future<void> reopenExchange(String id) async => _maybeFail('reopenExchange');

  @override
  Future<ConsultResult> consultExchange(String id) async {
    _maybeFail('consult');
    return const ConsultResult(conversationId: 'cv1');
  }

  @override
  Future<ExchangeMatchResult> fetchExchangeMatch({CancelToken? cancel}) async {
    calls.add('match');
    if (failOps.contains('match')) throw const ApiFailure(429, 'RATE');
    return matchResult;
  }

  @override
  Future<List<ProjectDto>> fetchProjects({
    bool mine = false,
    ProjectStatus? status,
    String? query,
    CancelToken? cancel,
  }) async {
    calls.add('fetchProjects');
    return projects;
  }

  @override
  Future<ProjectDto> fetchProject(String id, {CancelToken? cancel}) async {
    calls.add('fetchProject:$id');
    return detail!;
  }

  @override
  Future<ProjectDto> createProject(ProjectInput input) async {
    _maybeFail('createProject');
    return projectDto(
      id: '31',
      isOwner: true,
      myStatus: ProjectMyStatus.active,
    );
  }

  @override
  Future<void> editProject(String id, ProjectInput input) async =>
      _maybeFail('editProject');

  @override
  Future<void> applyProject(String id, String message) async =>
      _maybeFail('applyProject');

  @override
  Future<void> approveProjectRequest(String id, String userId) async {
    calls.add('approve');
    if (approveGate != null) await approveGate!.future;
    if (failOps.contains('approve')) throw const ApiFailure(500, 'BOOM');
  }

  @override
  Future<void> rejectProjectRequest(String id, String userId) async =>
      _maybeFail('reject');

  @override
  Future<void> leaveProject(String id) async => _maybeFail('leaveProject');

  @override
  Future<void> cancelProject(String id) async => _maybeFail('cancelProject');

  @override
  Future<void> completeProject(String id, CompleteProjectInput input) async =>
      _maybeFail('completeProject');

  @override
  Future<void> setProjectLead(String id, String userId, bool on) async =>
      _maybeFail('setLead');

  @override
  Future<void> addProjectTask(
    String id,
    String title, {
    String? assigneeId,
  }) async => _maybeFail('addTask');

  @override
  Future<void> setProjectTaskStatus(
    String id,
    String taskId,
    ProjectTaskStatus status,
  ) async => _maybeFail('taskStatus');

  @override
  Future<void> deleteProjectTask(String id, String taskId) async =>
      _maybeFail('deleteTask');

  @override
  Future<void> addProjectPost(String id, ProjectPostInput input) async =>
      _maybeFail('addPost');

  @override
  Future<void> deleteProjectPost(String id, String postId) async =>
      _maybeFail('deletePost');
}

void main() {
  group('社区角色矩阵（15_perm 纯逻辑）', () {
    test('canCommunity 四级角色 × 动作', () {
      const owner = CommunityRole.owner;
      const admin = CommunityRole.admin;
      const mod = CommunityRole.moderator;
      const member = CommunityRole.member;
      const none = CommunityRole.none;
      // 发言：成员起；公告/置顶/删消息/邀请：版主起；
      // @所有人/频道管理/踢人/编辑资料：管理员起；解散/设管理员：所有者。
      expect(canCommunity(member, CommunityAction.post), isTrue);
      expect(canCommunity(member, CommunityAction.postAnnounce), isFalse);
      expect(canCommunity(mod, CommunityAction.postAnnounce), isTrue);
      expect(canCommunity(mod, CommunityAction.pinMsg), isTrue);
      expect(canCommunity(mod, CommunityAction.invite), isTrue);
      expect(canCommunity(mod, CommunityAction.atAll), isFalse);
      expect(canCommunity(mod, CommunityAction.kick), isFalse);
      expect(canCommunity(admin, CommunityAction.atAll), isTrue);
      expect(canCommunity(admin, CommunityAction.addChannel), isTrue);
      expect(canCommunity(admin, CommunityAction.editInfo), isTrue);
      expect(canCommunity(admin, CommunityAction.dissolve), isFalse);
      expect(canCommunity(admin, CommunityAction.setAdmin), isFalse);
      expect(canCommunity(owner, CommunityAction.dissolve), isTrue);
      expect(canCommunity(owner, CommunityAction.setAdmin), isTrue);
      for (final action in CommunityAction.values) {
        expect(canCommunity(none, action), isFalse, reason: '$action');
      }
    });

    test('canManage / assignable 只能管理比自己低的', () {
      const owner = CommunityRole.owner;
      const admin = CommunityRole.admin;
      const mod = CommunityRole.moderator;
      const member = CommunityRole.member;
      expect(canManageMember(owner, admin), isTrue);
      expect(canManageMember(owner, owner), isFalse);
      expect(canManageMember(admin, mod), isTrue);
      expect(canManageMember(admin, admin), isFalse);
      expect(canManageMember(admin, owner), isFalse);
      expect(canManageMember(mod, member), isFalse);
      expect(assignableRoles(owner, member), [
        CommunityRole.admin,
        CommunityRole.moderator,
        CommunityRole.member,
      ]);
      expect(assignableRoles(admin, member), [
        CommunityRole.moderator,
        CommunityRole.member,
      ]);
      expect(assignableRoles(admin, owner), isEmpty);
      expect(assignableRoles(mod, member), isEmpty);
    });

    test('角色解析与频道发言权限', () {
      expect(CommunityRole.parse('所有者'), CommunityRole.owner);
      expect(CommunityRole.parse('版主'), CommunityRole.moderator);
      expect(CommunityRole.parse(''), CommunityRole.none);
      expect(CommunityRole.parse(null), CommunityRole.none);
      final member = communityDto(myRole: CommunityRole.member);
      expect(member.canPostIn(member.channels[0]), isTrue);
      expect(member.canPostIn(member.channels[1]), isFalse);
      final mod = communityDto(myRole: CommunityRole.moderator);
      expect(mod.canPostIn(mod.channels[1]), isTrue);
      final outsider = communityDto(joined: false, myRole: CommunityRole.none);
      expect(outsider.canPostIn(outsider.channels[0]), isFalse);
    });
  });

  group('社区 DTO 解析', () {
    test('adoptCm 字段：频道 kind、成员角色、joinStatus、封面头像', () {
      final c = CommunityDto.fromJson({
        ...communityJson(joinStatus: 'pending'),
        'joined': false,
        'role': '',
        'visibility': 'private',
        'cover': 'cover1',
        'avatar': 'ava1',
        'banned': false,
      });
      expect(c.id, '10');
      expect(c.channels[0].kind, ChannelKind.text);
      expect(c.channels[0].isDefault, isTrue);
      expect(c.channels[1].kind, ChannelKind.announce);
      expect(c.members.map((m) => m.role), [
        CommunityRole.admin,
        CommunityRole.moderator,
        CommunityRole.member,
        CommunityRole.owner,
      ]);
      expect(c.pending, isTrue);
      expect(c.canApply, isFalse);
      expect(c.cover, 'cover1');
      expect(c.avatar, 'ava1');
      expect(c.owner?.id, '4');
    });

    test('邀请码与频道消息解析', () {
      final invite = CommunityInviteDto.fromJson({
        'id': 7,
        'code': 'ABC123',
        'revoked': false,
        'uses': 5,
        'maxUses': 5,
        'expiresAt': 1893456000000,
      });
      expect(invite.exhausted, isTrue);
      expect(invite.expiresAt, 1893456000000);
      final result = ChannelMessagesResult.fromJson({
        'messages': [
          {
            'id': 500,
            'text': '你好',
            'author': authorJson(2),
            'createdAtUtc': '2026-12-20T00:00:00Z',
          },
        ],
        'pins': [500, '501'],
        'nextCursor': 'cur1',
      });
      expect(result.messages.single.author?.id, '2');
      expect(result.messages.single.createdAtMs, isNotNull);
      expect(result.pins, ['500', '501']);
      expect(result.hasMore, isTrue);
      expect(ChannelMessagesResult.fromJson({'messages': []}).hasMore, isFalse);
    });

    test('gone 信息分类与文案', () {
      final taken = CommunityGoneInfo.fromError('10', 403, {
        'error': {
          'code': 'TAKEN_DOWN',
          'isOwner': true,
          'appealable': true,
          'communityName': '夜读角',
        },
      });
      expect(taken.kind, CommunityGoneKind.takenDown);
      expect(taken.shouldDropFromList, isTrue);
      expect(taken.userMessage, contains('提交申诉'));
      final banned = CommunityGoneInfo.fromError('10', 403, {
        'error': {'code': 'BANNED', 'message': '你已被封禁'},
      });
      expect(banned.kind, CommunityGoneKind.banned);
      expect(banned.shouldDropFromList, isFalse);
      expect(banned.userMessage, '你已被封禁');
      final gone = CommunityGoneInfo.fromError('10', 404, {'error': {}});
      expect(gone.kind, CommunityGoneKind.gone);
      expect(gone.shouldDropFromList, isTrue);
    });
  });

  group('CommunityRepository 契约', () {
    test('列表/创建/邀请码/角色/频道路径与 body', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'communities': [communityJson()],
        }),
        ApiReply(200, {'community': communityJson()}),
        ApiReply(200, {}),
        ApiReply(200, {
          'invite': {'id': 7, 'code': 'ABC123'},
        }),
        ApiReply(200, {}),
        ApiReply(200, {}),
        ApiReply(200, {
          'channel': {'id': 102, 'name': '公告2', 'kind': 'announce'},
        }),
      ]);
      final repo = HttpCommunityRepository(clientWith(transport));
      final list = await repo.fetchCommunities(mine: true);
      expect(list.single.name, '夜读角');
      expect(transport.calls[0].path, '/api/communities');
      expect(transport.calls[0].query, {'mine': 1});
      await repo.createCommunity(
        const CreateCommunityInput(
          name: '新小组',
          description: '简介',
          visibility: CommunityVisibility.private,
        ),
      );
      expect(transport.calls[1].body, {
        'name': '新小组',
        'description': '简介',
        'visibility': 'private',
      });
      await repo.joinByCode(' ABC123 ');
      expect(transport.calls[2].path, '/api/communities/join-code');
      expect(transport.calls[2].body, {'code': 'ABC123'});
      final invite = await repo.createInvite('10');
      expect(invite.code, 'ABC123');
      expect(transport.calls[3].path, '/api/communities/10/invites');
      await repo.setMemberRole('10', '3', CommunityRole.moderator);
      expect(transport.calls[4].path, '/api/communities/10/role');
      expect(transport.calls[4].body, {'userId': 3, 'role': '版主'});
      await repo.kickMember('10', '3');
      expect(transport.calls[5].path, '/api/communities/10/kick');
      final channel = await repo.createChannel(
        '10',
        const CreateChannelInput(name: '公告2', kind: ChannelKind.announce),
      );
      expect(channel.kind, ChannelKind.announce);
      expect(transport.calls[6].body, {'name': '公告2', 'kind': 'announce'});
    });

    test('频道消息发送/置顶/申诉与详情 gone 异常', () async {
      final transport = FakeTransport([
        ApiReply(200, {
          'message': {'id': 500, 'text': '你好', 'author': authorJson(1)},
        }),
        ApiReply(200, {
          'message': {'id': 501, 'author': authorJson(1)},
        }),
        ApiReply(200, {
          'pins': [500],
        }),
        ApiReply(200, {}),
        ApiReply(403, {
          'error': {'code': 'BANNED', 'message': '封禁中'},
        }),
      ]);
      final repo = HttpCommunityRepository(clientWith(transport));
      final sent = await repo.sendChannelMessage('100', text: '你好');
      expect(sent.id, '500');
      expect(transport.calls[0].body, {'text': '你好'});
      await repo.sendChannelMessage('100', mediaId: '88');
      expect(transport.calls[1].body, {'mediaId': 88});
      final pins = await repo.channelMessageAction('pin', '500');
      expect(pins, ['500']);
      expect(transport.calls[2].path, '/api/channel-messages/500/pin');
      await repo.appealCommunity('10', '这是误判请复核');
      expect(transport.calls[3].path, '/api/appeals');
      expect((transport.calls[3].body as Map)['kind'], 'community');
      await expectLater(
        repo.fetchCommunity('10'),
        throwsA(isA<CommunityGoneException>()),
      );
    });
  });

  group('CommunityController 加入/申请/退出/邀请', () {
    CommunityController controllerWith(FakeCommunityRepository repo) =>
        CommunityController(accountId: '1', repository: repo);

    test('合并加载：我的在前算已加入，发现补齐不重复', () async {
      final repo = FakeCommunityRepository()
        ..mine = [
          communityDto(
            id: '10',
            myRole: CommunityRole.none,
            joined: false,
            joinStatus: CommunityJoinStatus.none,
          ),
          communityDto(
            id: '11',
            joined: false,
            joinStatus: CommunityJoinStatus.pending,
          ),
        ]
        ..discover = [
          communityDto(id: '10', joined: false, myRole: CommunityRole.none),
          communityDto(id: '12', joined: false, myRole: CommunityRole.none),
        ];
      final c = controllerWith(repo);
      expect(await c.loadCommunities(), isTrue);
      expect(c.communities.map((x) => x.id), ['10', '11', '12']);
      expect(c.communityOf('10')!.joined, isTrue);
      expect(c.communityOf('10')!.myRole, CommunityRole.member);
      expect(c.communityOf('11')!.pending, isTrue);
      expect(c.joinedCommunities.map((x) => x.id), ['10']);
    });

    test('加入乐观成功校准；失败回滚', () async {
      final repo = FakeCommunityRepository()
        ..mine = const []
        ..discover = [
          communityDto(
            joined: false,
            myRole: CommunityRole.none,
            joinStatus: CommunityJoinStatus.none,
            memberCount: 10,
          ),
        ]
        ..detail = communityDto(memberCount: 11);
      final c = controllerWith(repo);
      await c.loadCommunities();
      expect(await c.joinCommunity('10'), isTrue);
      expect(c.communityOf('10')!.joined, isTrue);
      expect(c.communityOf('10')!.memberCount, 11);

      final repo2 = FakeCommunityRepository()
        ..discover = [
          communityDto(
            joined: false,
            myRole: CommunityRole.none,
            joinStatus: CommunityJoinStatus.none,
            memberCount: 10,
          ),
        ]
        ..failOps.add('join');
      final c2 = controllerWith(repo2);
      await c2.loadCommunities();
      expect(await c2.joinCommunity('10'), isFalse);
      expect(c2.communityOf('10')!.joined, isFalse);
      expect(c2.communityOf('10')!.memberCount, 10);
    });

    test('私密申请 pending；所有者不能退出；成员退出回滚', () async {
      final repo = FakeCommunityRepository()
        ..discover = [
          communityDto(
            joined: false,
            myRole: CommunityRole.none,
            joinStatus: CommunityJoinStatus.none,
            visibility: CommunityVisibility.private,
          ),
        ];
      final c = controllerWith(repo);
      await c.loadCommunities();
      expect(await c.joinCommunity('10'), isFalse, reason: '私密不能直接加入');
      expect(await c.applyCommunity('10'), isTrue);
      expect(c.communityOf('10')!.pending, isTrue);

      final ownerRepo = FakeCommunityRepository()
        ..mine = [communityDto(myRole: CommunityRole.owner)];
      final owner = controllerWith(ownerRepo);
      await owner.loadCommunities();
      expect(await owner.leaveCommunity('10'), isFalse);
      expect(ownerRepo.calls.where((x) => x == 'leave'), isEmpty);

      final memberRepo = FakeCommunityRepository()
        ..mine = [communityDto(myRole: CommunityRole.member)]
        ..failOps.add('leave');
      final member = controllerWith(memberRepo);
      await member.loadCommunities();
      expect(await member.leaveCommunity('10'), isFalse);
      expect(member.communityOf('10')!.joined, isTrue);
      expect(member.communityOf('10')!.memberCount, 128);
    });

    test('邀请码生成/撤销回滚；邀请码加入重拉列表', () async {
      final repo = FakeCommunityRepository()
        ..mine = [communityDto()]
        ..invites = const [CommunityInviteDto(id: '5', code: 'OLD111')];
      final c = controllerWith(repo);
      await c.loadCommunities();
      expect(await c.loadInvites('10'), isTrue);
      final invite = await c.createInvite('10');
      expect(invite?.code, 'ABC123');
      expect(c.invitesOf('10').map((i) => i.id), ['7', '5']);
      repo.failOps.add('revokeInvite');
      expect(await c.revokeInvite('10', '7'), isFalse);
      expect(c.invitesOf('10').first.revoked, isFalse);
      repo.failOps.remove('revokeInvite');
      expect(await c.revokeInvite('10', '7'), isTrue);
      expect(c.invitesOf('10').first.revoked, isTrue);
      expect(await c.joinByCode('ABC123'), isTrue);
      expect(repo.calls, contains('joinByCode'));
    });

    test('详情下架移除列表并申诉标 pending；封禁保留', () async {
      final repo = FakeCommunityRepository()
        ..mine = [communityDto()]
        ..detailError = CommunityGoneException(
          CommunityGoneInfo.fromError('10', 403, {
            'error': {
              'code': 'TAKEN_DOWN',
              'isOwner': true,
              'appealable': true,
            },
          }),
        );
      final c = controllerWith(repo);
      await c.loadCommunities();
      expect(await c.loadCommunity('10'), isFalse);
      expect(c.communities, isEmpty);
      expect(c.goneOf('10')!.kind, CommunityGoneKind.takenDown);
      expect(await c.appealCommunity('10', '这是误判请复核'), isTrue);
      expect(c.goneOf('10')!.appealStatus, 'pending');
      expect(c.goneOf('10')!.appealable, isFalse);
    });
  });

  group('CommunityController 成员与频道', () {
    test('角色设置矩阵：管理员设版主可、设管理员不可、动所有者不可', () async {
      final repo = FakeCommunityRepository()..mine = [communityDto()];
      final c = CommunityController(accountId: '1', repository: repo);
      await c.loadCommunities();
      expect(await c.setMemberRole('10', '3', CommunityRole.admin), isFalse);
      expect(await c.setMemberRole('10', '4', CommunityRole.member), isFalse);
      expect(await c.setMemberRole('10', '3', CommunityRole.moderator), isTrue);
      expect(c.communityOf('10')!.memberOf('3')!.role, CommunityRole.moderator);
      expect(c.communityOf('10')!.members.map((m) => m.userId), [
        '1',
        '2',
        '3',
        '4',
      ], reason: '单条 patch 顺序不变');
      repo.failOps.add('setRole');
      expect(await c.setMemberRole('10', '3', CommunityRole.member), isFalse);
      expect(
        c.communityOf('10')!.memberOf('3')!.role,
        CommunityRole.moderator,
        reason: '失败回滚',
      );
    });

    test('移出成员失败回滚原位置；版主无权移出', () async {
      final repo = FakeCommunityRepository()
        ..mine = [communityDto()]
        ..failOps.add('kick');
      final c = CommunityController(accountId: '1', repository: repo);
      await c.loadCommunities();
      expect(await c.kickMember('10', '3'), isFalse);
      expect(c.communityOf('10')!.members.map((m) => m.userId), [
        '1',
        '2',
        '3',
        '4',
      ]);
      expect(c.communityOf('10')!.memberCount, 128);
      repo.failOps.remove('kick');
      expect(await c.kickMember('10', '3'), isTrue);
      expect(c.communityOf('10')!.memberCount, 127);

      final modRepo = FakeCommunityRepository()
        ..mine = [communityDto(myRole: CommunityRole.moderator)];
      final mod = CommunityController(accountId: '1', repository: modRepo);
      await mod.loadCommunities();
      expect(await mod.kickMember('10', '3'), isFalse);
      expect(modRepo.calls.where((x) => x == 'kick'), isEmpty);
    });

    test('频道消息分页 prepend 去重、发送乐观替换/失败移除、置顶权限', () async {
      ChannelMessageDto msg(String id, String author) => ChannelMessageDto(
        id: id,
        author: AuthorDto(id: author),
        text: 'm$id',
      );
      final repo = FakeCommunityRepository()
        ..mine = [communityDto()]
        ..messagesResult = ChannelMessagesResult(
          messages: [msg('3', '2'), msg('4', '3')],
          pins: const ['4'],
          nextCursor: 'cur1',
        )
        ..moreMessagesResult = ChannelMessagesResult(
          messages: [msg('1', '2'), msg('2', '3'), msg('3', '2')],
        );
      final c = CommunityController(accountId: '1', repository: repo);
      await c.loadCommunities();
      expect(await c.loadChannelMessages('100'), isTrue);
      expect(c.channelMessagesOf('100').hasMore, isTrue);
      expect(await c.loadMoreChannelMessages('100'), isTrue);
      expect(c.channelMessagesOf('100').messages.map((m) => m.id), [
        '1',
        '2',
        '3',
        '4',
      ]);
      expect(c.channelMessagesOf('100').hasMore, isFalse);
      expect(await c.loadMoreChannelMessages('100'), isFalse);

      expect(await c.sendChannelMessage('100', text: '新消息'), isTrue);
      expect(c.channelMessagesOf('100').messages.last.id, '500');
      expect(c.channelMessagesOf('100').messages.last.pending, isFalse);
      repo.failOps.add('send');
      expect(await c.sendChannelMessage('100', text: '发不出'), isFalse);
      expect(
        c.channelMessagesOf('100').messages.any((m) => m.text == '发不出'),
        isFalse,
      );

      // 管理员可置顶；公告频道管理员可发言，普通成员不可。
      repo.failOps.remove('send');
      expect(await c.channelMessageAction('100', 'pin', '3'), isTrue);
      expect(c.channelMessagesOf('100').pins, contains('3'));
      expect(await c.sendChannelMessage('101', text: '公告'), isTrue);

      final memberRepo = FakeCommunityRepository()
        ..mine = [communityDto(myRole: CommunityRole.member)];
      final member = CommunityController(
        accountId: '1',
        repository: memberRepo,
      );
      await member.loadCommunities();
      expect(await member.sendChannelMessage('101', text: '公告'), isFalse);
      expect(
        await member.sendChannelMessage('100', text: '@所有人 看这里'),
        isFalse,
        reason: '@所有人需管理员',
      );
    });
  });

  group('共创 DTO 与权限', () {
    test('技能交换/匹配解析与咨询草稿', () {
      final post = ExchangePostDto.fromJson({
        'id': 20,
        'category': 'music',
        'offers': '吉他入门',
        'wants': '想学剪辑',
        'status': 'open',
        'mine': false,
        'author': authorJson(2),
      });
      expect(post.category.label, '音乐');
      expect(post.canConsult, isTrue);
      final match = ExchangeMatchResult.fromJson({
        'source': 'rule',
        'items': [
          {
            'post': {
              'id': 20,
              'category': 'music',
              'offers': '吉他',
              'wants': '剪辑',
              'status': 'open',
              'author': authorJson(2),
            },
            'mutual': true,
            'reason': '互相匹配',
          },
        ],
      });
      expect(match.isRuleFallback, isTrue);
      expect(match.items.single.mutual, isTrue);
      final consult = ConsultResult.fromJson({
        'conversation': {'id': 'cv9'},
        'post': {
          'id': 20,
          'offers': '吉他入门',
          'wants': '剪辑',
          'author': authorJson(2),
        },
      });
      expect(consult.conversationId, 'cv9');
      expect(consult.draftPrefill(post), contains('吉他入门'));
    });

    test('项目解析：成员/申请/任务/进度/成果与权限判定', () {
      final p = ProjectDto.fromJson({
        'id': 30,
        'title': '校园二手书小程序',
        'goal': '做出来',
        'skills': ['前端', 'UI'],
        'capacity': 5,
        'status': 'recruiting',
        'memberCount': 2,
        'myStatus': 'requested',
        'isOwner': false,
        'owner': authorJson(9),
        'conversationId': 'cv30',
        'progress': {'total': 2, 'done': 1, 'percent': 50},
        'members': [
          {...authorJson(9), 'role': 'owner'},
          {...authorJson(8), 'role': 'lead'},
        ],
        'requests': [
          {'user': authorJson(7), 'message': '我会前端'},
        ],
        'tasks': [
          {
            'id': 1,
            'title': '首页',
            'status': 'done',
            'assignee': authorJson(8),
            'createdBy': 9,
          },
        ],
        'notices': [
          {'id': 1, 'body': '公告', 'author': authorJson(9)},
        ],
        'links': [
          {
            'id': 2,
            'url': 'https://github.com/x',
            'title': '仓库',
            'link': {
              'provider': 'github',
              'label': 'GitHub',
              'host': 'github.com',
            },
            'author': authorJson(8),
          },
        ],
        'files': [
          {
            'id': 3,
            'title': '说明.pdf',
            'media': {'id': 88, 'name': '说明.pdf'},
            'author': authorJson(8),
          },
        ],
        'showcase': null,
      });
      expect(p.status.label, '招募中');
      expect(p.myStatus, ProjectMyStatus.requested);
      expect(p.canApply, isFalse, reason: '已申请不能重复申请');
      expect(p.members[1].role, ProjectMemberRole.lead);
      expect(p.requests.single.message, '我会前端');
      expect(p.tasks.single.isDone, isTrue);
      expect(p.links.single.provider, 'github');
      expect(p.files.single.mediaId, '88');
      expect(p.conversationId, 'cv30');

      final open = projectDto();
      expect(open.canApply, isTrue);
      expect(projectDto(memberCount: 5).canApply, isFalse, reason: '满员');
      final owner = projectDto(isOwner: true, myStatus: ProjectMyStatus.active);
      expect(owner.canEdit, isTrue);
      expect(owner.canAddNotice, isTrue);
      expect(owner.canLeave, isFalse);
      final member = projectDto(myStatus: ProjectMyStatus.active);
      expect(member.canAddTask, isTrue);
      expect(member.canAddNotice, isFalse);
      expect(member.canLeave, isTrue);
      final done = projectDto(
        status: ProjectStatus.completed,
        isOwner: true,
        myStatus: ProjectMyStatus.active,
      );
      expect(done.canEdit, isFalse);
      expect(done.canAddTask, isFalse);
    });

    test('入参校验照旧版上限', () {
      expect(
        const ExchangeInput(
          category: ExchangeCategory.unknown,
          offers: 'a',
          wants: 'b',
        ).validate(),
        '请选择分类',
      );
      expect(ProjectInput.parseSkills('前端, UI，文案、运营'), [
        '前端',
        'UI',
        '文案',
        '运营',
      ]);
      expect(
        const ProjectInput(title: 't', goal: 'g', capacity: 51).validate(),
        contains('2 到 50'),
      );
      expect(
        CompleteProjectInput.parseLinks('https://a https://b'),
        hasLength(2),
      );
      expect(
        const ProjectPostInput.link(url: 'ftp://x').validate(),
        contains('http'),
      );
    });
  });

  group('CocreationRepository 契约', () {
    test('交换查询/咨询不带消息内容/匹配', () async {
      final transport = FakeTransport([
        ApiReply(200, {'posts': []}),
        ApiReply(200, {
          'conversation': {'id': 'cv1'},
        }),
        ApiReply(200, {'items': [], 'need': 'post'}),
      ]);
      final repo = HttpCocreationRepository(clientWith(transport));
      await repo.fetchExchange(
        category: ExchangeCategory.music,
        query: '吉他',
        mine: true,
      );
      expect(transport.calls[0].path, '/api/exchange');
      expect(transport.calls[0].query, {
        'category': 'music',
        'q': '吉他',
        'mine': 1,
      });
      final consult = await repo.consultExchange('20');
      expect(consult.conversationId, 'cv1');
      expect(transport.calls[1].path, '/api/exchange/20/consult');
      expect(transport.calls[1].body, isEmpty, reason: '不发明文字段');
      final match = await repo.fetchExchangeMatch();
      expect(match.needsOwnPost, isTrue);
    });

    test('项目筛选 mine/status 二选一与写操作路径', () async {
      final transport = FakeTransport([
        ApiReply(200, {'projects': []}),
        ApiReply(200, {'projects': []}),
        ApiReply(200, {}),
        ApiReply(200, {}),
        ApiReply(200, {}),
        ApiReply(200, {}),
        ApiReply(200, {}),
      ]);
      final repo = HttpCocreationRepository(clientWith(transport));
      await repo.fetchProjects(mine: true, status: ProjectStatus.recruiting);
      expect(transport.calls[0].query, {'mine': 1});
      await repo.fetchProjects(status: ProjectStatus.active, query: '书');
      expect(transport.calls[1].query, {'status': 'active', 'q': '书'});
      await repo.applyProject('30', '我会前端');
      expect(transport.calls[2].path, '/api/projects/30/apply');
      expect(transport.calls[2].body, {'message': '我会前端'});
      await repo.approveProjectRequest('30', '7');
      expect(transport.calls[3].path, '/api/projects/30/requests/7/approve');
      await repo.setProjectLead('30', '8', true);
      expect(transport.calls[4].path, '/api/projects/30/members/8/lead');
      expect(transport.calls[4].body, {'on': true});
      await repo.addProjectTask('30', '首页', assigneeId: '8');
      expect(transport.calls[5].body, {'title': '首页', 'assigneeId': 8});
      await repo.addProjectPost(
        '30',
        const ProjectPostInput.file(mediaId: '88', title: '说明.pdf'),
      );
      expect(transport.calls[6].body, {
        'kind': 'file',
        'mediaId': 88,
        'title': '说明.pdf',
      });
    });
  });

  group('CocreationController 技能交换', () {
    test('发布乐观替换、失败移除、关闭回滚、咨询草稿', () async {
      final repo = FakeCocreationRepository()
        ..exchange = [exchangeDto(id: '20', mine: true)]
        ..createdPost = exchangeDto(id: '21', mine: true);
      final c = CocreationController(accountId: '1', repository: repo);
      await c.loadExchange();
      expect(
        await c.publishExchange(
          const ExchangeInput(
            category: ExchangeCategory.dev,
            offers: 'Python',
            wants: '吉他',
          ),
        ),
        isTrue,
      );
      expect(c.exchangePosts.map((x) => x.id), ['21', '20']);
      expect(c.exchangePosts.first.pending, isFalse);

      repo.failOps.add('createExchange');
      expect(
        await c.publishExchange(
          const ExchangeInput(
            category: ExchangeCategory.dev,
            offers: 'Python',
            wants: '吉他',
          ),
        ),
        isFalse,
      );
      expect(c.exchangePosts.map((x) => x.id), ['21', '20']);

      repo.failOps.add('closeExchange');
      expect(await c.closeExchange('20'), isFalse);
      expect(c.exchangeOf('20')!.isOpen, isTrue, reason: '失败回滚');
      repo.failOps.remove('closeExchange');
      expect(await c.closeExchange('20'), isTrue);
      expect(c.exchangeOf('20')!.isOpen, isFalse);
      expect(await c.reopenExchange('20'), isTrue);

      repo.exchange = [exchangeDto(id: '22')];
      await c.loadExchange();
      final consult = await c.consultExchange('22');
      expect(consult?.conversationId, 'cv1');
      expect(consult?.draft, contains('吉他入门'));
      expect(await c.closeExchange('22'), isFalse, reason: '不是我的不能关');
    });

    test('匹配加载与 429 错误保留', () async {
      final repo = FakeCocreationRepository()
        ..matchResult = ExchangeMatchResult(
          items: [ExchangeMatchItem(post: exchangeDto(), mutual: true)],
          source: 'ai',
        );
      final c = CocreationController(accountId: '1', repository: repo);
      expect(await c.loadMatch(), isTrue);
      expect(c.match!.items.single.mutual, isTrue);
      repo.failOps.add('match');
      expect(await c.loadMatch(), isFalse);
      expect(c.matchError, contains('429'));
      expect(c.match, isNotNull, reason: '失败保留上次匹配');
    });
  });

  group('CocreationController 项目', () {
    ProjectDto ownerProject(FakeCocreationRepository repo) {
      final p = projectDto(
        isOwner: true,
        myStatus: ProjectMyStatus.active,
        memberCount: 2,
        members: const [
          ProjectMemberDto(
            user: AuthorDto(id: '1'),
            role: ProjectMemberRole.owner,
          ),
          ProjectMemberDto(
            user: AuthorDto(id: '8'),
            role: ProjectMemberRole.member,
          ),
        ],
        requests: [
          ProjectRequestDto(
            user: const AuthorDto(id: '7'),
            message: '我会前端',
          ),
        ],
      );
      repo.projects = [p];
      repo.detail = p;
      return p;
    }

    test('申请乐观与回滚；满员/已申请拒绝', () async {
      final repo = FakeCocreationRepository()..projects = [projectDto()];
      final c = CocreationController(accountId: '1', repository: repo);
      await c.loadProjects();
      expect(await c.applyProject('30', '我会前端'), isTrue);
      expect(c.projectOf('30')!.myStatus, ProjectMyStatus.requested);
      expect(await c.applyProject('30', '再来'), isFalse);

      final repo2 = FakeCocreationRepository()
        ..projects = [projectDto()]
        ..failOps.add('applyProject');
      final c2 = CocreationController(accountId: '1', repository: repo2);
      await c2.loadProjects();
      expect(await c2.applyProject('30', '我会前端'), isFalse);
      expect(c2.projectOf('30')!.myStatus, ProjectMyStatus.none);
    });

    test('审核通过：申请移除+成员数+1；并发重复审核只生效一次', () async {
      final repo = FakeCocreationRepository();
      ownerProject(repo);
      repo.approveGate = Completer<void>();
      final c = CocreationController(accountId: '1', repository: repo);
      await c.loadProjects();
      await c.loadProject('30');
      final first = c.reviewProjectRequest('30', '7', approve: true);
      final second = c.reviewProjectRequest('30', '7', approve: true);
      final reject = c.reviewProjectRequest('30', '7', approve: false);
      // 乐观迁移已发生，重复审核本地直接拒绝。
      expect(c.projectOf('30')!.requests, isEmpty);
      expect(c.projectOf('30')!.memberCount, 3);
      repo.detail = projectDto(
        isOwner: true,
        myStatus: ProjectMyStatus.active,
        memberCount: 3,
        members: const [
          ProjectMemberDto(
            user: AuthorDto(id: '1'),
            role: ProjectMemberRole.owner,
          ),
          ProjectMemberDto(
            user: AuthorDto(id: '8'),
            role: ProjectMemberRole.member,
          ),
          ProjectMemberDto(
            user: AuthorDto(id: '7'),
            role: ProjectMemberRole.member,
          ),
        ],
      );
      repo.approveGate!.complete();
      expect(await first, isTrue);
      expect(await second, isFalse);
      expect(await reject, isFalse);
      expect(repo.calls.where((x) => x == 'approve'), hasLength(1));
      expect(c.projectOf('30')!.memberCount, 3);
      expect(c.projectOf('30')!.memberOf('7'), isNotNull);
    });

    test('审核拒绝与失败回滚；非发起人不能审核', () async {
      final repo = FakeCocreationRepository();
      ownerProject(repo);
      repo.failOps.add('reject');
      final c = CocreationController(accountId: '1', repository: repo);
      await c.loadProjects();
      await c.loadProject('30');
      expect(await c.reviewProjectRequest('30', '7', approve: false), isFalse);
      expect(c.projectOf('30')!.requests, hasLength(1), reason: '失败回滚');
      repo.failOps.remove('reject');
      repo.detail = projectDto(
        isOwner: true,
        myStatus: ProjectMyStatus.active,
        memberCount: 2,
      );
      expect(await c.reviewProjectRequest('30', '7', approve: false), isTrue);
      expect(c.projectOf('30')!.requests, isEmpty);
      expect(c.projectOf('30')!.memberCount, 2);

      final memberRepo = FakeCocreationRepository()
        ..projects = [
          projectDto(
            myStatus: ProjectMyStatus.active,
            requests: [ProjectRequestDto(user: const AuthorDto(id: '7'))],
          ),
        ];
      final member = CocreationController(
        accountId: '1',
        repository: memberRepo,
      );
      await member.loadProjects();
      expect(
        await member.reviewProjectRequest('30', '7', approve: true),
        isFalse,
      );
    });

    test('负责人切换、任务增删改与进度、公告权限、资料删除', () async {
      final repo = FakeCocreationRepository();
      final base = projectDto(
        isOwner: true,
        myStatus: ProjectMyStatus.active,
        members: const [
          ProjectMemberDto(
            user: AuthorDto(id: '1'),
            role: ProjectMemberRole.owner,
          ),
          ProjectMemberDto(
            user: AuthorDto(id: '8'),
            role: ProjectMemberRole.member,
          ),
        ],
        tasks: const [
          ProjectTaskDto(id: '1', title: '首页', createdBy: '8'),
          ProjectTaskDto(
            id: '2',
            title: '接口',
            status: ProjectTaskStatus.done,
            createdBy: '1',
          ),
        ],
        links: const [
          ProjectLinkDto(
            id: '5',
            url: 'https://github.com/x',
            author: AuthorDto(id: '8'),
          ),
        ],
      );
      repo.projects = [base];
      repo.detail = base;
      final c = CocreationController(accountId: '1', repository: repo);
      await c.loadProjects();
      await c.loadProject('30');
      expect(c.projectOf('30')!.progress.percent, 50);

      expect(await c.setProjectLead('30', '8', true), isTrue);
      expect(c.projectOf('30')!.memberOf('8')!.role, ProjectMemberRole.lead);
      expect(
        await c.setProjectLead('30', '1', false),
        isFalse,
        reason: '发起人不可改',
      );

      expect(await c.toggleProjectTask('30', '1'), isTrue);
      expect(c.projectOf('30')!.progress.percent, 100);
      repo.failOps.add('taskStatus');
      expect(await c.toggleProjectTask('30', '1'), isFalse);
      expect(c.projectOf('30')!.progress.percent, 100, reason: '失败回滚');
      repo.failOps.remove('taskStatus');

      repo.detail = c
          .projectOf('30')!
          .copyWith(
            tasks: [
              ...c.projectOf('30')!.tasks,
              const ProjectTaskDto(id: '3', title: '测试', createdBy: '1'),
            ],
            progress: ProjectProgress.fromTasks([
              ...c.projectOf('30')!.tasks,
              const ProjectTaskDto(id: '3', title: '测试'),
            ]),
          );
      expect(await c.addProjectTask('30', '测试', assigneeId: '8'), isTrue);
      expect(c.projectOf('30')!.tasks.map((t) => t.id), ['1', '2', '3']);

      expect(
        await c.addProjectPost('30', const ProjectPostInput.notice('开工')),
        isTrue,
      );
      expect(await c.deleteProjectPost('30', '5'), isTrue, reason: '发起人可删他人链接');
      expect(c.projectOf('30')!.links, isEmpty);
    });

    test('完成/取消/退出状态迁移', () async {
      final repo = FakeCocreationRepository();
      ownerProject(repo);
      final c = CocreationController(accountId: '1', repository: repo);
      await c.loadProjects();
      await c.loadProject('30');
      repo.detail = projectDto(
        status: ProjectStatus.completed,
        isOwner: true,
        myStatus: ProjectMyStatus.active,
      );
      expect(
        await c.completeProject(
          '30',
          const CompleteProjectInput(summary: '做成了', links: ['https://a']),
        ),
        isTrue,
      );
      expect(c.projectOf('30')!.status, ProjectStatus.completed);
      expect(await c.cancelProject('30'), isFalse, reason: '已完成不能取消');

      final repo2 = FakeCocreationRepository();
      ownerProject(repo2);
      final c2 = CocreationController(accountId: '1', repository: repo2);
      await c2.loadProjects();
      expect(await c2.cancelProject('30'), isTrue);
      expect(c2.projects, isEmpty);

      final memberRepo = FakeCocreationRepository()
        ..projects = [
          projectDto(
            myStatus: ProjectMyStatus.active,
            members: const [
              ProjectMemberDto(
                user: AuthorDto(id: '1'),
                role: ProjectMemberRole.member,
              ),
            ],
          ),
        ];
      final member = CocreationController(
        accountId: '1',
        repository: memberRepo,
      );
      await member.loadProjects();
      expect(await member.leaveProject('30'), isTrue);
      expect(member.projectOf('30')!.myStatus, ProjectMyStatus.none);
      expect(member.projectOf('30')!.memberCount, 1);
    });
  });

  group('账号隔离', () {
    test('两账号实例社区/共创不串', () async {
      final repoA = FakeCommunityRepository()..mine = [communityDto(id: '10')];
      final repoB = FakeCommunityRepository()..mine = [communityDto(id: '11')];
      final a = CommunityController(accountId: '1', repository: repoA);
      final b = CommunityController(accountId: '2', repository: repoB);
      await a.loadCommunities();
      await b.loadCommunities();
      expect(a.communities.single.id, '10');
      expect(b.communities.single.id, '11');

      final coA = FakeCocreationRepository()
        ..exchange = [exchangeDto(id: '20')];
      final coB = FakeCocreationRepository()
        ..exchange = [exchangeDto(id: '21')];
      final ca = CocreationController(accountId: '1', repository: coA);
      final cb = CocreationController(accountId: '2', repository: coB);
      await ca.loadExchange();
      await cb.loadExchange();
      expect(ca.exchangePosts.single.id, '20');
      expect(cb.exchangePosts.single.id, '21');
    });

    test('provider 随账号切换重建，旧账号状态不带入', () async {
      final container = ProviderContainer(
        overrides: [
          sessionProvider.overrideWith(FakeSession.new),
          communityRepositoryProvider.overrideWithValue(
            FakeCommunityRepository()..mine = [communityDto()],
          ),
          cocreationRepositoryProvider.overrideWithValue(
            FakeCocreationRepository(),
          ),
        ],
      );
      addTearDown(container.dispose);
      final first = container.read(communityControllerProvider);
      await first.loadCommunities();
      expect(first.accountId, '1');
      expect(first.communities, hasLength(1));
      (container.read(sessionProvider.notifier) as FakeSession).setUser('2');
      final second = container.read(communityControllerProvider);
      expect(second.accountId, '2');
      expect(second.communities, isEmpty);
      final co = container.read(cocreationControllerProvider);
      expect(co.accountId, '2');
    });
  });
}

class FakeSession extends SessionController {
  @override
  SessionSnapshot build() =>
      const SessionSnapshot(SessionPhase.signedIn, user: {'id': 1});

  void setUser(String id) {
    state = SessionSnapshot(SessionPhase.signedIn, user: {'id': int.parse(id)});
  }
}
