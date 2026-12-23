import 'package:client/core/theme/vexo_theme.dart';
import 'package:client/features/auth/session.dart';
import 'package:client/features/cocreation/cocreation_page.dart';
import 'package:client/features/cocreation/data/cocreation_dto.dart';
import 'package:client/features/cocreation/data/cocreation_repository.dart';
import 'package:client/features/cocreation/exchange_detail_page.dart';
import 'package:client/features/cocreation/exchange_edit_page.dart';
import 'package:client/features/cocreation/project_detail_page.dart';
import 'package:client/features/cocreation/project_edit_page.dart';
import 'package:client/features/cocreation/state/cocreation_controller.dart';
import 'package:client/features/community/channel_page.dart';
import 'package:client/features/community/community_detail_page.dart';
import 'package:client/features/community/community_manage_page.dart';
import 'package:client/features/community/community_page.dart';
import 'package:client/features/community/data/community_dto.dart';
import 'package:client/features/community/data/community_repository.dart';
import 'package:client/features/community/state/community_controller.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

// 阶段4 页面层 widget 测试。数据全部由 fake repository 注入，
// 与生产预览模式严格分开（预览只显示「预览模式」，见末尾用例）。

class FakeSession extends SessionController {
  FakeSession(this.phase);
  final SessionPhase phase;

  @override
  SessionSnapshot build() => SessionSnapshot(
    phase,
    user: phase == SessionPhase.signedIn
        ? const {'id': 1, 'username': 'me_user'}
        : null,
  );
}

const meAuthor = AuthorDto(id: '1', displayName: '我自己', username: 'me_user');
const otherAuthor = AuthorDto(id: '2', displayName: '别人', username: 'other');
const thirdAuthor = AuthorDto(id: '3', displayName: '第三人', username: 'third');

CommunityDto sampleCommunity({
  CommunityRole myRole = CommunityRole.member,
  bool joined = true,
}) => CommunityDto(
  id: 'c1',
  name: '摄影小组',
  description: '聊摄影',
  memberCount: 3,
  joined: joined,
  myRole: joined ? myRole : CommunityRole.none,
  visibility: CommunityVisibility.public,
  joinStatus: joined ? CommunityJoinStatus.joined : CommunityJoinStatus.none,
  channels: const [
    ChannelDto(id: 'ch1', name: '闲聊', isDefault: true),
    ChannelDto(id: 'ch2', name: '公告', kind: ChannelKind.announce),
  ],
  members: [
    CommunityMemberDto(user: meAuthor, role: myRole),
    const CommunityMemberDto(user: otherAuthor, role: CommunityRole.admin),
    const CommunityMemberDto(user: thirdAuthor, role: CommunityRole.member),
  ],
);

class FakeCommunityRepository implements CommunityRepository {
  FakeCommunityRepository({this.community});

  CommunityDto? community;
  final List<String> calls = [];
  List<ChannelMessageDto> messages = const [
    ChannelMessageDto(id: 'm1', author: otherAuthor, text: '第一条频道消息'),
  ];

  CommunityDto get _c => community ?? sampleCommunity();

  @override
  Future<List<CommunityDto>> fetchCommunities({
    required bool mine,
    CancelToken? cancel,
  }) async {
    calls.add('fetchCommunities:$mine');
    if (mine) return _c.joined ? [_c] : const [];
    return [
      _c,
      const CommunityDto(
        id: 'c2',
        name: '公开小组',
        memberCount: 10,
        visibility: CommunityVisibility.public,
      ),
      const CommunityDto(
        id: 'c3',
        name: '私密小组',
        memberCount: 5,
        visibility: CommunityVisibility.private,
      ),
    ];
  }

  @override
  Future<CommunityDto> fetchCommunity(String id, {CancelToken? cancel}) async {
    calls.add('fetchCommunity:$id');
    return _c;
  }

  @override
  Future<CommunityDto> createCommunity(CreateCommunityInput input) async {
    calls.add('createCommunity:${input.name}');
    return CommunityDto(
      id: 'c9',
      name: input.name,
      joined: true,
      myRole: CommunityRole.owner,
      joinStatus: CommunityJoinStatus.joined,
    );
  }

  @override
  Future<CommunityDto?> editCommunity(
    String id,
    EditCommunityInput input,
  ) async {
    calls.add('editCommunity:$id');
    return null;
  }

  @override
  Future<bool> applyCommunity(String id) async {
    calls.add('apply:$id');
    return true;
  }

  @override
  Future<void> joinCommunity(String id) async => calls.add('join:$id');

  @override
  Future<void> leaveCommunity(String id) async => calls.add('leave:$id');

  @override
  Future<void> dissolveCommunity(String id) async => calls.add('dissolve:$id');

  @override
  Future<List<CommunityInviteDto>> fetchInvites(String communityId) async =>
      const [CommunityInviteDto(id: 'i1', code: 'ABC123', uses: 1, maxUses: 5)];

  @override
  Future<CommunityInviteDto> createInvite(String communityId) async {
    calls.add('createInvite:$communityId');
    return const CommunityInviteDto(id: 'i2', code: 'XYZ789');
  }

  @override
  Future<void> revokeInvite(String communityId, String inviteId) async =>
      calls.add('revokeInvite:$inviteId');

  @override
  Future<JoinCodeResult> joinByCode(String code) async {
    calls.add('joinByCode:$code');
    return const JoinCodeResult();
  }

  @override
  Future<void> setMemberRole(
    String communityId,
    String userId,
    CommunityRole role,
  ) async => calls.add('setRole:$userId:${role.name}');

  @override
  Future<void> kickMember(String communityId, String userId) async =>
      calls.add('kick:$userId');

  @override
  Future<ChannelDto> createChannel(
    String communityId,
    CreateChannelInput input,
  ) async {
    calls.add('createChannel:${input.name}');
    return ChannelDto(id: 'ch9', name: input.name, kind: input.kind);
  }

  @override
  Future<void> renameChannel(String channelId, String name) async =>
      calls.add('renameChannel:$channelId:$name');

  @override
  Future<void> deleteChannel(String channelId) async =>
      calls.add('deleteChannel:$channelId');

  @override
  Future<ChannelMessagesResult> fetchChannelMessages(
    String channelId, {
    String? cursor,
    CancelToken? cancel,
  }) async {
    calls.add('fetchMessages:$channelId');
    return ChannelMessagesResult(messages: messages, pins: const ['m1']);
  }

  @override
  Future<ChannelMessageDto> sendChannelMessage(
    String channelId, {
    String? text,
    String? mediaId,
  }) async {
    calls.add('send:$channelId:$text');
    return ChannelMessageDto(id: 'm9', author: meAuthor, text: text ?? '');
  }

  @override
  Future<List<String>?> channelMessageAction(
    String action,
    String messageId,
  ) async {
    calls.add('msgAction:$action:$messageId');
    return null;
  }

  @override
  Future<void> appealCommunity(String communityId, String body) async =>
      calls.add('appeal:$communityId');
}

ExchangePostDto sampleExchange({bool mine = false}) => ExchangePostDto(
  id: 'x1',
  author: mine ? meAuthor : otherAuthor,
  category: ExchangeCategory.lang,
  offers: '英语口语',
  wants: '吉他入门',
  note: '周末有空',
  status: ExchangeStatus.open,
  mine: mine,
);

ProjectDto sampleProject({bool owner = true}) => ProjectDto(
  id: 'p1',
  title: '做个小工具',
  goal: '上线第一版',
  skills: const ['Flutter', '设计'],
  capacity: 5,
  description: '详细介绍',
  status: ProjectStatus.recruiting,
  memberCount: owner ? 1 : 2,
  myStatus: owner ? ProjectMyStatus.active : ProjectMyStatus.none,
  isOwner: owner,
  owner: owner ? meAuthor : otherAuthor,
  progress: const ProjectProgress(total: 2, done: 1, percent: 50),
  members: [
    ProjectMemberDto(
      user: owner ? meAuthor : otherAuthor,
      role: ProjectMemberRole.owner,
    ),
  ],
  requests: owner
      ? const [ProjectRequestDto(user: thirdAuthor, message: '我想加入')]
      : const [],
  tasks: const [
    ProjectTaskDto(id: 't1', title: '写首页', status: ProjectTaskStatus.done),
    ProjectTaskDto(id: 't2', title: '写详情'),
  ],
  notices: const [ProjectNoticeDto(id: 'n1', author: meAuthor, body: '周五开会')],
  links: const [
    ProjectLinkDto(id: 'l1', url: 'https://example.com', title: '需求文档'),
  ],
  files: const [ProjectFileDto(id: 'f1', mediaName: '原型图.png')],
);

class FakeCocreationRepository implements CocreationRepository {
  FakeCocreationRepository({this.project, this.exchange});

  ProjectDto? project;
  ExchangePostDto? exchange;
  final List<String> calls = [];

  @override
  Future<List<ExchangePostDto>> fetchExchange({
    ExchangeCategory? category,
    String? query,
    bool mine = false,
    CancelToken? cancel,
  }) async {
    calls.add('fetchExchange:${category?.queryValue}');
    final all = [exchange ?? sampleExchange()];
    if (category == null) return all;
    return all.where((x) => x.category == category).toList();
  }

  @override
  Future<ExchangePostDto?> createExchange(ExchangeInput input) async {
    calls.add('createExchange:${input.offers}');
    return sampleExchange(mine: true);
  }

  @override
  Future<ExchangePostDto?> editExchange(String id, ExchangeInput input) async {
    calls.add('editExchange:$id');
    return null;
  }

  @override
  Future<void> closeExchange(String id) async => calls.add('close:$id');

  @override
  Future<void> reopenExchange(String id) async => calls.add('reopen:$id');

  @override
  Future<ConsultResult> consultExchange(String id) async {
    calls.add('consult:$id');
    return const ConsultResult(conversationId: 'conv1');
  }

  @override
  Future<ExchangeMatchResult> fetchExchangeMatch({CancelToken? cancel}) async =>
      const ExchangeMatchResult();

  @override
  Future<List<ProjectDto>> fetchProjects({
    bool mine = false,
    ProjectStatus? status,
    String? query,
    CancelToken? cancel,
  }) async {
    calls.add('fetchProjects:${status?.queryValue}');
    return [project ?? sampleProject()];
  }

  @override
  Future<ProjectDto> fetchProject(String id, {CancelToken? cancel}) async {
    calls.add('fetchProject:$id');
    return project ?? sampleProject();
  }

  @override
  Future<ProjectDto> createProject(ProjectInput input) async {
    calls.add('createProject:${input.title}');
    return sampleProject();
  }

  @override
  Future<void> editProject(String id, ProjectInput input) async =>
      calls.add('editProject:$id');

  @override
  Future<void> applyProject(String id, String message) async =>
      calls.add('applyProject:$id:$message');

  @override
  Future<void> approveProjectRequest(String id, String userId) async {
    calls.add('approve:$userId');
    final p = project ?? sampleProject();
    project = p.copyWith(
      memberCount: p.memberCount + 1,
      requests: p.requests.where((r) => r.userId != userId).toList(),
    );
  }

  @override
  Future<void> rejectProjectRequest(String id, String userId) async {
    calls.add('reject:$userId');
    final p = project ?? sampleProject();
    project = p.copyWith(
      requests: p.requests.where((r) => r.userId != userId).toList(),
    );
  }

  @override
  Future<void> leaveProject(String id) async => calls.add('leaveProject:$id');

  @override
  Future<void> cancelProject(String id) async => calls.add('cancel:$id');

  @override
  Future<void> completeProject(String id, CompleteProjectInput input) async =>
      calls.add('complete:$id');

  @override
  Future<void> setProjectLead(String id, String userId, bool on) async =>
      calls.add('lead:$userId:$on');

  @override
  Future<void> addProjectTask(
    String id,
    String title, {
    String? assigneeId,
  }) async => calls.add('addTask:$title');

  @override
  Future<void> setProjectTaskStatus(
    String id,
    String taskId,
    ProjectTaskStatus status,
  ) async => calls.add('taskStatus:$taskId:${status.queryValue}');

  @override
  Future<void> deleteProjectTask(String id, String taskId) async =>
      calls.add('deleteTask:$taskId');

  @override
  Future<void> addProjectPost(String id, ProjectPostInput input) async =>
      calls.add('addPost:${input.kind.queryValue}');

  @override
  Future<void> deleteProjectPost(String id, String postId) async =>
      calls.add('deletePost:$postId');
}

class Harness {
  Harness({FakeCommunityRepository? community, FakeCocreationRepository? co})
    : communityRepo = community ?? FakeCommunityRepository(),
      coRepo = co ?? FakeCocreationRepository() {
    communityController = CommunityController(
      accountId: '1',
      repository: communityRepo,
    );
    coController = CocreationController(accountId: '1', repository: coRepo);
  }

  final FakeCommunityRepository communityRepo;
  final FakeCocreationRepository coRepo;
  late final CommunityController communityController;
  late final CocreationController coController;

  List<Override> overrides({SessionPhase phase = SessionPhase.signedIn}) => [
    sessionProvider.overrideWith(() => FakeSession(phase)),
    communityControllerProvider.overrideWith((ref) => communityController),
    cocreationControllerProvider.overrideWith((ref) => coController),
  ];
}

Future<void> pumpPage(
  WidgetTester tester,
  Harness harness,
  Widget page, {
  SessionPhase phase = SessionPhase.signedIn,
  Size size = const Size(1200, 2400),
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(
        path: '/',
        builder: (_, __) => KeyedSubtree(key: UniqueKey(), child: page),
      ),
      GoRoute(path: '/search', builder: (_, __) => const Scaffold()),
      GoRoute(path: '/chat', builder: (_, __) => const Scaffold()),
      GoRoute(
        path: '/user/:id',
        builder: (_, s) => Scaffold(body: Text('用户 ${s.pathParameters['id']}')),
      ),
      GoRoute(
        path: '/community/:id',
        builder: (_, s) =>
            CommunityDetailPage(communityId: s.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/community/:id/channel/:cid',
        builder: (_, s) => ChannelPage(
          communityId: s.pathParameters['id'] ?? '',
          channelId: s.pathParameters['cid'] ?? '',
        ),
      ),
      GoRoute(
        path: '/community/:id/manage',
        builder: (_, s) =>
            CommunityManagePage(communityId: s.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/co/exchange/edit',
        builder: (_, s) =>
            ExchangeEditPage(exchangeId: s.uri.queryParameters['id']),
      ),
      GoRoute(
        path: '/co/exchange/:id',
        builder: (_, s) =>
            ExchangeDetailPage(exchangeId: s.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/co/project/edit',
        builder: (_, s) =>
            ProjectEditPage(projectId: s.uri.queryParameters['id']),
      ),
      GoRoute(
        path: '/co/project/:id',
        builder: (_, s) =>
            ProjectDetailPage(projectId: s.pathParameters['id'] ?? ''),
      ),
    ],
  );
  // 先卸载旧树，确保新 harness 的 controller override 真正生效。
  await tester.pumpWidget(const SizedBox.shrink());
  await tester.pumpWidget(
    ProviderScope(
      overrides: harness.overrides(phase: phase),
      child: MaterialApp.router(theme: VexoTheme.dark(), routerConfig: router),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  for (final (page, mainKey, sideKey) in [
    (
      const CommunityDetailPage(communityId: 'c1'),
      'community-detail',
      'community-members-c1',
    ),
    (
      const ProjectDetailPage(projectId: 'p1'),
      'project-detail',
      'project-side-p1',
    ),
  ]) {
    testWidgets('$mainKey 在 960dp 切换双栏，缩窄还原', (tester) async {
      addTearDown(() => tester.binding.setSurfaceSize(null));
      await pumpPage(tester, Harness(), page);
      for (final width in [959.0, 960.0, 959.0]) {
        await tester.binding.setSurfaceSize(Size(width, 800));
        await tester.pumpAndSettle();
        final expected = width >= 960 ? findsOneWidget : findsNothing;
        expect(find.byKey(PageStorageKey(sideKey)), expected);
        expect(find.byType(VerticalDivider), expected);
      }
    });
  }

  testWidgets('社区列表：发现/已加入两档，公开加入、私密申请', (tester) async {
    final harness = Harness(
      community: FakeCommunityRepository(
        community: sampleCommunity(joined: false),
      ),
    );
    await pumpPage(tester, harness, const CommunityPage());

    expect(find.text('发现 3'), findsOneWidget);
    expect(find.text('摄影小组'), findsOneWidget);
    expect(find.text('公开小组'), findsOneWidget);
    expect(find.text('私密小组'), findsOneWidget);
    expect(find.text('私密'), findsOneWidget);

    await tester.tap(find.widgetWithText(FilledButton, '加入').first);
    await tester.pumpAndSettle();
    expect(harness.communityRepo.calls, contains('join:c1'));

    await tester.tap(find.text('申请加入'));
    await tester.pumpAndSettle();
    expect(harness.communityRepo.calls, contains('apply:c3'));

    await tester.tap(find.text('已加入 0'));
    await tester.pumpAndSettle();
    expect(find.text('尚未加入社区'), findsOneWidget);
  });

  testWidgets('社区详情权限：成员无管理/解散，有退出；所有者有管理/解散无退出', (tester) async {
    final member = Harness();
    await pumpPage(
      tester,
      member,
      const CommunityDetailPage(communityId: 'c1'),
    );
    expect(find.text('摄影小组'), findsWidgets);
    expect(find.text('闲聊'), findsOneWidget);
    expect(find.text('公告频道'), findsOneWidget);
    expect(find.text('退出社区'), findsOneWidget);
    expect(find.text('管理'), findsNothing);
    expect(find.text('解散社区'), findsNothing);

    final owner = Harness(
      community: FakeCommunityRepository(
        community: sampleCommunity(myRole: CommunityRole.owner),
      ),
    );
    await pumpPage(tester, owner, const CommunityDetailPage(communityId: 'c1'));
    expect(find.text('管理'), findsOneWidget);
    expect(find.text('解散社区'), findsOneWidget);
    expect(find.text('退出社区'), findsNothing);
  });

  testWidgets('社区详情权限：版主有管理入口（邀请），管理员有管理入口', (tester) async {
    for (final role in [CommunityRole.moderator, CommunityRole.admin]) {
      final harness = Harness(
        community: FakeCommunityRepository(
          community: sampleCommunity(myRole: role),
        ),
      );
      await pumpPage(
        tester,
        harness,
        const CommunityDetailPage(communityId: 'c1'),
      );
      expect(find.text('管理'), findsOneWidget, reason: '$role 应有管理入口');
      expect(find.text('解散社区'), findsNothing, reason: '$role 不能解散');
      expect(find.text('退出社区'), findsOneWidget);
    }
  });

  testWidgets('管理页权限：成员无管理权限；管理员可邀请/建频道/调版主不可调管理员', (tester) async {
    final member = Harness();
    await pumpPage(
      tester,
      member,
      const CommunityManagePage(communityId: 'c1'),
    );
    expect(find.text('当前角色没有管理权限'), findsOneWidget);

    final admin = Harness(
      community: FakeCommunityRepository(
        community: sampleCommunity(myRole: CommunityRole.admin),
      ),
    );
    await pumpPage(tester, admin, const CommunityManagePage(communityId: 'c1'));
    expect(find.text('社区资料'), findsOneWidget);
    expect(find.text('生成邀请码'), findsOneWidget);
    expect(find.text('ABC123'), findsOneWidget);
    expect(find.text('创建频道'), findsOneWidget);

    // 管理员对普通成员可设版主；对管理员（同级）无操作菜单。
    final memberMenus = find.byTooltip('成员操作');
    expect(memberMenus, findsOneWidget);
    await tester.tap(memberMenus);
    await tester.pumpAndSettle();
    expect(find.text('设为版主'), findsOneWidget);
    expect(find.text('设为管理员'), findsNothing);
    expect(find.text('移出社区'), findsOneWidget);
    await tester.tap(find.text('设为版主'));
    await tester.pumpAndSettle();
    expect(admin.communityRepo.calls, contains('setRole:3:moderator'));
  });

  testWidgets('频道：成员可发送，置顶标记呈现；公告频道成员不可发言', (tester) async {
    final harness = Harness();
    await pumpPage(
      tester,
      harness,
      const ChannelPage(communityId: 'c1', channelId: 'ch1'),
    );
    expect(find.text('第一条频道消息'), findsOneWidget);
    expect(find.text('置顶'), findsOneWidget);

    await tester.enterText(find.byType(TextField), '你好频道');
    await tester.tap(find.widgetWithText(FilledButton, '发送'));
    await tester.pumpAndSettle();
    expect(harness.communityRepo.calls, contains('send:ch1:你好频道'));
    expect(find.text('你好频道'), findsOneWidget);

    final announce = Harness();
    await pumpPage(
      tester,
      announce,
      const ChannelPage(communityId: 'c1', channelId: 'ch2'),
    );
    expect(find.text('公告频道，版主以上可发言'), findsOneWidget);
    expect(find.byType(TextField), findsNothing);
  });

  testWidgets('共创列表：两档与分类筛选', (tester) async {
    final harness = Harness();
    await pumpPage(tester, harness, const CocreationPage());
    expect(find.text('英语口语'), findsOneWidget);
    expect(find.text('吉他入门'), findsOneWidget);

    await tester.tap(find.widgetWithText(ChoiceChip, '设计'));
    await tester.pumpAndSettle();
    expect(harness.coRepo.calls, contains('fetchExchange:design'));
    expect(find.text('还没有人发布，来做第一个吧'), findsOneWidget);

    await tester.tap(find.text('共创项目 1'));
    await tester.pumpAndSettle();
    expect(find.text('做个小工具'), findsOneWidget);
    expect(find.text('招募中'), findsWidgets);
  });

  testWidgets('技能交换发布校验：空表单不发请求，填齐发布', (tester) async {
    final harness = Harness();
    await pumpPage(tester, harness, const ExchangeEditPage());

    await tester.tap(find.widgetWithText(FilledButton, '发布'));
    await tester.pumpAndSettle();
    expect(find.text('请选择分类'), findsOneWidget);
    expect(
      harness.coRepo.calls.where((c) => c.startsWith('createExchange')),
      isEmpty,
    );

    await tester.tap(find.widgetWithText(ChoiceChip, '语言'));
    await tester.enterText(find.byType(TextField).at(0), '英语口语');
    await tester.enterText(find.byType(TextField).at(1), '吉他入门');
    await tester.tap(find.widgetWithText(FilledButton, '发布'));
    await tester.pumpAndSettle();
    expect(harness.coRepo.calls, contains('createExchange:英语口语'));
  });

  testWidgets('技能交换详情：他人可咨询只建会话；自己的可编辑关闭', (tester) async {
    final other = Harness();
    await other.coController.loadExchange();
    await pumpPage(tester, other, const ExchangeDetailPage(exchangeId: 'x1'));
    expect(find.text('咨询'), findsOneWidget);
    await tester.tap(find.widgetWithText(FilledButton, '咨询'));
    await tester.pumpAndSettle();
    expect(other.coRepo.calls, contains('consult:x1'));

    final mine = Harness(
      co: FakeCocreationRepository(exchange: sampleExchange(mine: true)),
    );
    await mine.coController.loadExchange();
    await pumpPage(tester, mine, const ExchangeDetailPage(exchangeId: 'x1'));
    expect(find.text('编辑'), findsOneWidget);
    expect(find.text('关闭交换'), findsOneWidget);
    expect(find.text('咨询'), findsNothing);
  });

  testWidgets('项目详情：发起人审核申请迁移、任务/公告/链接/文件呈现', (tester) async {
    final harness = Harness();
    await pumpPage(tester, harness, const ProjectDetailPage(projectId: 'p1'));

    expect(find.text('做个小工具'), findsWidgets);
    expect(find.text('待审核申请 1'), findsOneWidget);
    expect(find.text('我想加入'), findsOneWidget);
    expect(find.text('写首页'), findsOneWidget);
    expect(find.text('周五开会'), findsOneWidget);
    expect(find.text('需求文档'), findsOneWidget);
    expect(find.text('原型图.png'), findsOneWidget);

    await tester.tap(find.widgetWithText(FilledButton, '通过'));
    await tester.pumpAndSettle();
    expect(harness.coRepo.calls, contains('approve:3'));
    expect(find.text('待审核申请 1'), findsNothing);
    expect(find.text('成员 2/5'), findsWidgets);
  });

  testWidgets('项目详情：非成员可申请，提交说明', (tester) async {
    final harness = Harness(
      co: FakeCocreationRepository(project: sampleProject(owner: false)),
    );
    await pumpPage(tester, harness, const ProjectDetailPage(projectId: 'p1'));
    expect(find.text('申请加入'), findsOneWidget);
    expect(find.text('编辑项目'), findsNothing);

    await tester.tap(find.widgetWithText(FilledButton, '申请加入'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '我会 Flutter');
    await tester.tap(find.widgetWithText(FilledButton, '提交申请'));
    await tester.pumpAndSettle();
    expect(harness.coRepo.calls, contains('applyProject:p1:我会 Flutter'));
  });

  testWidgets('项目发起校验：空标题目标不发请求', (tester) async {
    final harness = Harness();
    await pumpPage(tester, harness, const ProjectEditPage());
    await tester.tap(find.widgetWithText(FilledButton, '发起项目'));
    await tester.pumpAndSettle();
    expect(find.text('请填写项目名称和目标'), findsOneWidget);
    expect(
      harness.coRepo.calls.where((c) => c.startsWith('createProject')),
      isEmpty,
    );
  });

  testWidgets('预览模式：零假数据零请求', (tester) async {
    final harness = Harness();
    await pumpPage(
      tester,
      harness,
      const CommunityPage(),
      phase: SessionPhase.preview,
    );
    expect(find.text('预览模式'), findsOneWidget);
    expect(harness.communityRepo.calls, isEmpty);

    await pumpPage(
      tester,
      harness,
      const CocreationPage(),
      phase: SessionPhase.preview,
    );
    expect(find.text('预览模式'), findsOneWidget);
    expect(harness.coRepo.calls, isEmpty);
  });
}
