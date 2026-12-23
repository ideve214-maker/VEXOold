// 第九批接线导航测试：真实 routerProvider + fake controller 注入，
// 覆盖主要跳转链。数据全部 fake，不访问生产服务器。
import 'package:client/app/app.dart';
import 'package:client/app/navigation.dart';
import 'package:client/core/cd/cd_api.dart';
import 'package:client/core/cd/cd_binding.dart';
import 'package:client/features/announcements/data/announcement_repository.dart';
import 'package:client/features/announcements/state/announcement_controller.dart';
import 'package:client/features/assistant/data/assistant_dto.dart';
import 'package:client/features/assistant/data/assistant_repository.dart';
import 'package:client/features/assistant/state/assistant_controller.dart';
import 'package:client/features/auth/session.dart';
import 'package:client/features/boost/data/boost_dto.dart';
import 'package:client/features/boost/data/boost_repository.dart';
import 'package:client/features/boost/state/boost_controller.dart';
import 'package:client/features/chat/data/chat_dto.dart';
import 'package:client/features/chat/data/chat_repository.dart';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/state/chat_controller.dart';
import 'package:client/features/cocreation/data/cocreation_dto.dart';
import 'package:client/features/cocreation/data/cocreation_repository.dart';
import 'package:client/features/cocreation/state/cocreation_controller.dart';
import 'package:client/features/community/data/community_dto.dart';
import 'package:client/features/community/data/community_repository.dart';
import 'package:client/features/community/state/community_controller.dart';
import 'package:client/features/feed/data/feed_response.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/notifications/data/notification_dto.dart';
import 'package:client/features/notifications/data/notification_repository.dart';
import 'package:client/features/notifications/state/notification_controller.dart';
import 'package:client/features/profile/data/profile_dto.dart';
import 'package:client/features/profile/data/profile_repository.dart';
import 'package:client/features/profile/state/profile_controller.dart';
import 'package:client/features/relations/data/relations_dto.dart';
import 'package:client/features/relations/data/relations_repository.dart';
import 'package:client/features/relations/state/relations_controller.dart';
import 'package:client/features/safety/data/safety_dto.dart';
import 'package:client/features/safety/data/safety_repository.dart';
import 'package:client/features/safety/state/safety_controller.dart';
import 'package:client/features/settings/data/settings_repository.dart';
import 'package:client/features/settings/state/settings_controller.dart';
import 'package:client/features/vip/data/vip_dto.dart';
import 'package:client/features/vip/data/vip_repository.dart';
import 'package:client/features/vip/state/vip_controller.dart';
import 'package:dio/dio.dart' show CancelToken;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

import 'support/cd_fixture.dart';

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

  @override
  Future<void> restore() async {}

  void signIn() {
    state = const SessionSnapshot(
      SessionPhase.signedIn,
      user: {'id': 1, 'username': 'me_user'},
    );
  }
}

const meAuthor = AuthorDto(id: '1', displayName: '我自己', username: 'me_user');
const otherAuthor = AuthorDto(id: '9', displayName: '作者甲', username: 'jia');

class FakeProfileRepository implements ProfileRepository {
  @override
  Future<ProfileDto> fetchMe({CancelToken? cancel}) async => const ProfileDto(
    id: '1',
    username: 'me_user',
    displayName: '我自己',
    counts: ProfileCounts(posts: 1, following: 2, followers: 3),
  );

  @override
  Future<ProfileDto> fetchUser(String userId, {CancelToken? cancel}) async =>
      ProfileDto(
        id: userId,
        username: 'jia',
        displayName: '作者甲',
        counts: const ProfileCounts(posts: 1, following: 2, followers: 3),
      );

  @override
  Future<FeedResponse> fetchAuthorPosts(
    String userId, {
    String? cursor,
    CancelToken? cancel,
  }) async => const FeedResponse(posts: []);

  @override
  Future<VipStatusDto> fetchVipMe({CancelToken? cancel}) async =>
      const VipStatusDto();

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeRelationsRepository implements RelationsRepository {
  @override
  Future<List<FriendEntry>> fetchFriends({CancelToken? cancel}) async => const [
    FriendEntry(userId: '9', user: otherAuthor),
  ];

  @override
  Future<FriendRequestsResult> fetchFriendRequests({
    CancelToken? cancel,
  }) async => const FriendRequestsResult();

  @override
  Future<FollowListResult> fetchFollows(
    FollowKind kind, {
    String? userId,
    CancelToken? cancel,
  }) async =>
      const FollowListResult(entries: [], followingCount: 2, followerCount: 3);

  @override
  Future<bool?> setFollowing(String userId, bool on) async => on;

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeSafetyRepository implements SafetyRepository {
  final List<ReportInput> reports = [];

  @override
  Future<void> submitReport(ReportInput input) async => reports.add(input);

  @override
  Future<PrivacySettings> fetchPrivacy({CancelToken? cancel}) async =>
      const PrivacySettings();

  @override
  Future<List<SessionDto>> fetchSessions({CancelToken? cancel}) async =>
      const [];

  @override
  Future<Map<String, dynamic>> fetchLegal(String kind) async => {
    'title': kind == 'terms' ? '用户协议' : '隐私政策',
    'body': '条款正文',
    'version': '1',
  };

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeSettingsRepository implements SettingsRepository {
  @override
  Future<void> syncSkin(String skin) async {}
}

class FakeAssistantRepository implements AssistantRepository {
  @override
  Future<TranslateResult> translate(
    String text, {
    required TranslateScene scene,
    String? to,
  }) async => const TranslateResult(text: 'Translated text');

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

CommunityDto sampleCommunity({bool joined = true}) => CommunityDto(
  id: 'c1',
  name: '摄影小组',
  description: '聊摄影',
  memberCount: 3,
  joined: joined,
  myRole: joined ? CommunityRole.member : CommunityRole.none,
  visibility: CommunityVisibility.public,
  joinStatus: joined ? CommunityJoinStatus.joined : CommunityJoinStatus.none,
  channels: const [ChannelDto(id: 'ch1', name: '闲聊', isDefault: true)],
  members: const [
    CommunityMemberDto(user: meAuthor, role: CommunityRole.member),
  ],
);

class FakeCommunityRepository implements CommunityRepository {
  @override
  Future<List<CommunityDto>> fetchCommunities({
    required bool mine,
    CancelToken? cancel,
  }) async => mine ? const [] : [sampleCommunity(joined: false)];

  @override
  Future<CommunityDto> fetchCommunity(String id, {CancelToken? cancel}) async =>
      sampleCommunity();

  @override
  Future<ChannelMessagesResult> fetchChannelMessages(
    String channelId, {
    String? cursor,
    CancelToken? cancel,
  }) async => const ChannelMessagesResult(
    messages: [
      ChannelMessageDto(id: 'm1', author: otherAuthor, text: '第一条频道消息'),
    ],
  );

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeCocreationRepository implements CocreationRepository {
  @override
  Future<List<ExchangePostDto>> fetchExchange({
    ExchangeCategory? category,
    String? query,
    bool mine = false,
    CancelToken? cancel,
  }) async => const [
    ExchangePostDto(
      id: 'x1',
      author: otherAuthor,
      category: ExchangeCategory.lang,
      offers: '英语口语',
      wants: '吉他入门',
      status: ExchangeStatus.open,
    ),
  ];

  @override
  Future<List<ProjectDto>> fetchProjects({
    bool mine = false,
    ProjectStatus? status,
    String? query,
    CancelToken? cancel,
  }) async => const [
    ProjectDto(
      id: 'p1',
      title: '做个小工具',
      goal: '上线第一版',
      status: ProjectStatus.recruiting,
      owner: otherAuthor,
    ),
  ];

  @override
  Future<ProjectDto> fetchProject(String id, {CancelToken? cancel}) async =>
      (await fetchProjects()).first;

  @override
  Future<ConsultResult> consultExchange(String id) async =>
      const ConsultResult(conversationId: 'g1');

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeChatRepository implements ChatRepository {
  final conversations = const [
    Conversation(
      id: 'g1',
      kind: ConversationKind.group,
      name: '测试群',
      members: [
        ConversationMember(id: '1', displayName: '我自己', role: MemberRole.owner),
        ConversationMember(
          id: '9',
          displayName: '作者甲',
          role: MemberRole.member,
        ),
      ],
      memberCount: 2,
      lastMessage: ChatMessage(
        id: 'm1',
        authorId: '9',
        authorName: '作者甲',
        plainText: '群里好',
        createdAt: 1700000000000,
      ),
    ),
  ];

  @override
  Future<List<Conversation>> fetchConversations({CancelToken? cancel}) async =>
      conversations;

  @override
  Future<Conversation?> fetchConversation(
    String id, {
    CancelToken? cancel,
  }) async => conversations.where((c) => c.id == id).firstOrNull;

  @override
  Future<(int, String?)> markRead(String conversationId) async => (0, null);

  @override
  Future<MessagePage> fetchMessages(
    String conversationId, {
    String? cursor,
    int limit = 50,
    CancelToken? cancel,
  }) async => const MessagePage(
    messages: [
      ChatMessage(id: 'm1', authorId: '9', authorName: '作者甲', plainText: '群里好'),
    ],
  );

  @override
  Future<({List<MessageRequest> requests, int pendingCount})>
  fetchMessageRequests({CancelToken? cancel}) async =>
      (requests: const <MessageRequest>[], pendingCount: 0);

  @override
  Future<void> sendTyping(String conversationId) async {}

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeKeysRepository implements E2eeKeysRepository {
  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeNotificationRepository implements NotificationRepository {
  final readIds = <String>[];

  @override
  Future<({List<AppNotification> notifications, int unread})> fetch({
    CancelToken? cancel,
    int limit = 100,
  }) async => (
    notifications: const [
      AppNotification(
        id: 'n1',
        title: '新评论',
        body: '有人评论了你',
        refType: 'post',
        refId: 'p1',
        createdAt: 1700000000000,
      ),
    ],
    unread: 1,
  );

  @override
  Future<void> markRead(String id) async => readIds.add(id);

  @override
  Future<void> markAllRead() async {}
}

class FakeAnnouncementRepository implements AnnouncementRepository {
  @override
  Future<Announcement?> fetchCurrent() async => null;
}

class FakeVipRepository implements VipRepository {
  @override
  Future<VipCatalog> fetchCatalog({CancelToken? cancel}) async =>
      const VipCatalog(
        prices: [VipPrice(period: 'month', label: '月卡 30 元')],
        purchaseEnabled: true,
        methods: [PayMethod(id: 'manual_qr', name: '扫码付款')],
      );

  @override
  Future<VipMe> fetchMe({CancelToken? cancel}) async =>
      const VipMe(state: 'none', active: false);

  @override
  Future<List<PayOrder>> fetchOrders({CancelToken? cancel}) async => const [];

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeBoostRepository implements BoostRepository {
  String? loadedPostId;

  @override
  Future<BoostCatalog> fetchCatalog({CancelToken? cancel}) async =>
      const BoostCatalog(enabled: true);

  @override
  Future<List<BoostOrder>> fetchOrders(
    String postId, {
    CancelToken? cancel,
  }) async {
    loadedPostId = postId;
    return const [];
  }

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class Harness {
  Harness() {
    final api = MockCdApi((method, path, query, body) {
      if (path == '/api/weather' || path == '/api/me/interests') {
        return const CdReply(404, {});
      }
      if (path == '/api/posts/p1') {
        return CdReply(200, {
          'post': mockPost('p1', text: '第一条帖子', author: '9'),
        });
      }
      if (path == '/api/posts/p1/comments') {
        return const CdReply(200, {'comments': [], 'commentCount': 0});
      }
      throw StateError('unexpected request $method $path');
    });
    fixture = CdTestBinding(
      api,
      onUser: (id) => pushAppRoute('/user/$id'),
      onSearch: () => pushAppRoute('/search'),
      onNotifications: () => pushAppRoute('/notifications'),
      onReport: showReportSheet,
      onBoost: (id) => pushAppRoute('/boost?postId=$id'),
      onTranslate: showTranslateSheet,
      tagPeople: () async => [
        {'id': '9', 'displayName': '作者甲', 'username': 'jia'},
      ],
    );
    fixture.repository.feedPosts = [
      PostDto.fromJson(mockPost('p1', text: '第一条帖子', author: '9')),
      PostDto.fromJson(mockPost('p2', text: '我的帖子', author: '7')),
    ];
    for (final post in fixture.repository.feedPosts) {
      fixture.entities.upsert(post);
    }
  }

  late final CdTestBinding fixture;
  late FakeSession session;
  final safetyRepo = FakeSafetyRepository();
  final boostRepo = FakeBoostRepository();
  final notificationRepo = FakeNotificationRepository();

  List<Override> overrides({SessionPhase phase = SessionPhase.signedIn}) {
    final relations = RelationsController(
      accountId: '1',
      repository: FakeRelationsRepository(),
    );
    return [
      sessionProvider.overrideWith(() => session = FakeSession(phase)),
      cdBindingProvider.overrideWithValue(fixture.binding),
      profileControllerProvider.overrideWith(
        (ref) => ProfileController(
          accountId: '1',
          repository: FakeProfileRepository(),
          followGateway: FakeRelationsRepository(),
        ),
      ),
      relationsControllerProvider.overrideWith((ref) => relations),
      safetyControllerProvider.overrideWith(
        (ref) => SafetyController(accountId: '1', repository: safetyRepo),
      ),
      safetyRepositoryProvider.overrideWithValue(safetyRepo),
      settingsControllerProvider.overrideWith(
        (ref) => SettingsController(
          accountId: '1',
          repository: FakeSettingsRepository(),
          localStore: InMemorySettingsLocalStore(),
        ),
      ),
      assistantControllerProvider.overrideWith(
        (ref) => AssistantController(
          accountId: '1',
          repository: FakeAssistantRepository(),
        ),
      ),
      communityControllerProvider.overrideWith(
        (ref) => CommunityController(
          accountId: '1',
          repository: FakeCommunityRepository(),
        ),
      ),
      cocreationControllerProvider.overrideWith(
        (ref) => CocreationController(
          accountId: '1',
          repository: FakeCocreationRepository(),
        ),
      ),
      chatControllerProvider.overrideWith(
        (ref) => ChatController(
          accountId: '1',
          repository: FakeChatRepository(),
          e2ee: UnavailableE2eeEngine(),
          keysRepository: FakeKeysRepository(),
          historyStore: InMemoryEncryptedHistoryStore(),
        ),
      ),
      notificationControllerProvider.overrideWith(
        (ref) => NotificationController(
          accountId: '1',
          repository: notificationRepo,
        ),
      ),
      announcementControllerProvider.overrideWith(
        (ref) => AnnouncementController(
          repository: FakeAnnouncementRepository(),
          seenStore: InMemoryAnnouncementSeenStore(),
        ),
      ),
      vipControllerProvider.overrideWith(
        (ref) => VipController(accountId: '1', repository: FakeVipRepository()),
      ),
      boostControllerProvider.overrideWith(
        (ref) => BoostController(accountId: '1', repository: boostRepo),
      ),
    ];
  }
}

Future<void> pumpApp(
  WidgetTester tester,
  Harness harness, {
  SessionPhase phase = SessionPhase.signedIn,
}) async {
  tester.view.physicalSize = const Size(800, 1600);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await harness.fixture.feed.loadInitial(FeedSegment.recommend);
  await tester.pumpWidget(const SizedBox.shrink());
  await tester.pumpWidget(
    ProviderScope(
      overrides: harness.overrides(phase: phase),
      child: const VexoApp(),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  setUp(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(
          const MethodChannel('plugins.flutter.io/path_provider'),
          (call) async => '/tmp',
        );
  });

  testWidgets('首页→帖子详情→作者主页，返回保持', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);
    expect(find.text('第一条帖子'), findsOneWidget);

    await tester.tap(find.text('第一条帖子'));
    await tester.pumpAndSettle();
    expect(find.text('帖子'), findsOneWidget);

    await tester.tap(find.text('测试用户').first);
    await tester.pumpAndSettle();
    expect(find.text('作者甲'), findsWidgets);
    expect(find.text('@jia'), findsWidgets);
  });

  testWidgets('首页搜索/通知入口接通，通知→帖子', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);

    await tester.tap(find.byTooltip('搜索'));
    await tester.pumpAndSettle();
    expect(find.text('搜索用户、帖子、社区'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.arrow_back).first);
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('通知'));
    await tester.pumpAndSettle();
    expect(find.text('新评论'), findsOneWidget);
    await tester.tap(find.text('新评论'));
    await tester.pumpAndSettle();
    expect(harness.notificationRepo.readIds, ['n1']);
    expect(find.text('第一条帖子'), findsWidgets);
  });

  testWidgets('帖子菜单：举报提交、翻译、自己的帖子推流', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);

    // 他人帖子举报。
    await tester.tap(find.byTooltip('更多').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('举报'));
    await tester.pumpAndSettle();
    expect(find.text('举报帖子'), findsOneWidget);
    await tester.tap(find.text('提交举报'));
    await tester.pumpAndSettle();
    expect(harness.safetyRepo.reports.length, 1);
    expect(harness.safetyRepo.reports.single.targetId, 'p1');
    expect(find.text('举报已提交'), findsOneWidget);

    // 翻译。
    await tester.tap(find.byTooltip('更多').first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('翻译'));
    await tester.pumpAndSettle();
    expect(find.text('Translated text'), findsOneWidget);
    await tester.tap(find.text('关闭'));
    await tester.pumpAndSettle();

    // 自己的帖子推流加热 → /boost?postId=p2。
    await tester.tap(find.byTooltip('更多').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('推流加热'));
    await tester.pumpAndSettle();
    expect(find.text('帖子推广'), findsOneWidget);
    expect(harness.boostRepo.loadedPostId, 'p2');
  });

  testWidgets('我的→VIP/设置→关于→隐私政策', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);

    await tester.tap(find.text('我的').last);
    await tester.pumpAndSettle();
    expect(find.text('VIP会员'), findsOneWidget);
    await tester.tap(find.text('VIP会员'));
    await tester.pumpAndSettle();
    expect(find.text('月卡 30 元'), findsWidgets);
    await tester.tap(find.byIcon(Icons.arrow_back).first);
    await tester.pumpAndSettle();

    await tester.tap(find.text('设置').last);
    await tester.pumpAndSettle();
    expect(find.text('外观'), findsOneWidget);
    await tester.scrollUntilVisible(find.text('关于'), 200);
    await tester.tap(find.text('关于'));
    await tester.pumpAndSettle();
    expect(find.text('隐私政策'), findsOneWidget);
    await tester.ensureVisible(find.text('隐私政策'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('隐私政策'));
    await tester.pumpAndSettle();
    expect(find.text('条款正文'), findsOneWidget);
  });

  testWidgets('社区→详情→频道；社区小游戏入口', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);

    await tester.tap(find.text('社区').last);
    await tester.pumpAndSettle();
    expect(find.text('摄影小组'), findsOneWidget);
    await tester.tap(find.text('小游戏'));
    await tester.pumpAndSettle();
    expect(find.text('时尚都市'), findsOneWidget);
    await tester.tap(find.text('时尚都市'));
    await tester.pumpAndSettle();
    expect(find.text('时尚都市'), findsWidgets);
    await tester.tap(find.byIcon(Icons.arrow_back).first);
    await tester.pumpAndSettle();
    await tester.tap(find.byIcon(Icons.arrow_back).first);
    await tester.pumpAndSettle();

    await tester.tap(find.text('摄影小组'));
    await tester.pumpAndSettle();
    expect(find.text('闲聊'), findsOneWidget);
    await tester.tap(find.text('闲聊'));
    await tester.pumpAndSettle();
    expect(find.text('第一条频道消息'), findsOneWidget);
  });

  testWidgets('共创→项目详情；技能交换咨询直达会话带草稿', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);

    await tester.tap(find.text('共创').last);
    await tester.pumpAndSettle();
    expect(find.text('英语口语'), findsWidgets);

    await tester.tap(find.text('英语口语').first);
    await tester.pumpAndSettle();
    expect(find.text('咨询'), findsOneWidget);
    await tester.tap(find.text('咨询'));
    await tester.pumpAndSettle();
    // 直达会话页（群名标题 + 群消息），草稿预填进输入框。
    expect(find.text('测试群'), findsWidgets);
    expect(find.text('群里好'), findsWidgets);
    final input = tester.widget<TextField>(find.byType(TextField).last);
    expect(input.controller?.text, isNotEmpty);
  });

  testWidgets('聊天列表→对话', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);

    await tester.tap(find.text('聊天').last);
    await tester.pumpAndSettle();
    expect(find.text('测试群'), findsWidgets);
    await tester.tap(find.text('测试群').first);
    await tester.pumpAndSettle();
    expect(find.text('群里好'), findsWidgets);
  });

  testWidgets('未登录深链跳登录，登录后回跳', (tester) async {
    final harness = Harness();
    // 深链 /post/p1 进入，未登录被守卫带回登录并记 from。
    tester.binding.platformDispatcher.defaultRouteNameTestValue = '/post/p1';
    addTearDown(
      () => tester.binding.platformDispatcher.clearDefaultRouteNameTestValue(),
    );
    await pumpApp(tester, harness, phase: SessionPhase.signedOut);
    expect(find.text('登录'), findsWidgets);
    expect(find.text('第一条帖子'), findsNothing);

    // 登录后回跳深链目标（帖子详情真实页）。
    harness.session.signIn();
    await tester.pumpAndSettle();
    expect(find.text('帖子'), findsOneWidget);
    expect(find.text('第一条帖子'), findsWidgets);
  });

  testWidgets('共创→项目详情', (tester) async {
    final harness = Harness();
    await pumpApp(tester, harness);

    await tester.tap(find.text('共创').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('共创项目 1'));
    await tester.pumpAndSettle();
    expect(find.text('做个小工具'), findsWidgets);
    await tester.tap(find.text('做个小工具').first);
    await tester.pumpAndSettle();
    expect(find.text('上线第一版'), findsWidgets);
  });
}
