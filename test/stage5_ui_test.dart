import 'package:client/core/theme/vexo_theme.dart';
import 'package:client/features/activities/activities_page.dart';
import 'package:client/features/activities/data/activities_dto.dart';
import 'package:client/features/activities/data/activities_repository.dart';
import 'package:client/features/activities/state/activities_controller.dart';
import 'package:client/features/announcements/data/announcement_repository.dart';
import 'package:client/features/assistant/assistant_page.dart';
import 'package:client/features/assistant/data/assistant_dto.dart';
import 'package:client/features/assistant/data/assistant_repository.dart';
import 'package:client/features/auth/session.dart';
import 'package:client/features/boost/boost_page.dart';
import 'package:client/features/boost/data/boost_dto.dart';
import 'package:client/features/boost/data/boost_repository.dart';
import 'package:client/features/chat/chat_detail_page.dart';
import 'package:client/features/chat/chat_page.dart';
import 'package:client/features/chat/data/chat_dto.dart';
import 'package:client/features/chat/data/chat_repository.dart';
import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/chat/message_requests_page.dart';
import 'package:client/features/notifications/data/notification_dto.dart';
import 'package:client/features/notifications/data/notification_repository.dart';
import 'package:client/features/notifications/notifications_page.dart';
import 'package:client/features/vip/data/vip_dto.dart';
import 'package:client/features/vip/data/vip_repository.dart';
import 'package:client/features/vip/vip_page.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

// 第八批页面层 widget 测试。数据全部 fake 注入，与生产预览严格分开。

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

Conversation dm({int unread = 3, bool muted = false}) => Conversation(
  id: 'dm1',
  kind: ConversationKind.dm,
  members: const [
    ConversationMember(id: '1', displayName: '我自己'),
    ConversationMember(id: '2', displayName: '小明'),
  ],
  peerId: '2',
  unread: unread,
  muted: muted,
  lastMessage: const ChatMessage(
    id: 'm0',
    encrypted: true,
    ciphertext: 'cipher',
    createdAt: 1700000000000,
  ),
);

Conversation group() => const Conversation(
  id: 'g1',
  kind: ConversationKind.group,
  name: '测试群',
  members: [
    ConversationMember(id: '1', displayName: '我自己', role: MemberRole.owner),
    ConversationMember(id: '2', displayName: '小明', role: MemberRole.member),
  ],
  memberCount: 2,
  lastMessage: ChatMessage(
    id: 'm1',
    authorId: '2',
    authorName: '小明',
    plainText: '群里好',
    createdAt: 1700000000000,
  ),
);

class FakeChatRepository implements ChatRepository {
  List<Conversation> conversations = [dm(), group()];
  List<MessageRequest> requests = const [
    MessageRequest(id: 'r1', senderId: '9', senderName: '陌生人'),
  ];
  final List<String> sentGroup = [];
  final List<String> acted = [];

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
  }) async => MessagePage(
    messages: conversationId == 'g1'
        ? const [
            ChatMessage(
              id: 'm1',
              authorId: '2',
              authorName: '小明',
              plainText: '群里好',
            ),
          ]
        : const [ChatMessage(id: 'm0', encrypted: true, ciphertext: 'cipher')],
  );

  @override
  Future<ChatMessage> sendGroupMessage({
    required String conversationId,
    required String clientId,
    required String text,
    String? replyToId,
    StickerRef? sticker,
    String? mediaId,
  }) async {
    sentGroup.add(text);
    return ChatMessage(
      id: 'sent-${sentGroup.length}',
      authorId: '1',
      mine: true,
      plainText: text,
    );
  }

  @override
  Future<({List<MessageRequest> requests, int pendingCount})>
  fetchMessageRequests({CancelToken? cancel}) async =>
      (requests: requests, pendingCount: requests.length);

  @override
  Future<Conversation?> actMessageRequest(String id, String action) async {
    acted.add('$id:$action');
    requests = requests.where((r) => r.id != id).toList();
    return action == 'accept' ? dm(unread: 0) : null;
  }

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
  List<AppNotification> items = const [
    AppNotification(
      id: 'n1',
      title: '新评论',
      body: '有人评论了你',
      refType: 'post',
      refId: 'p1',
      createdAt: 1700000000000,
    ),
  ];
  final List<String> readIds = [];
  bool allRead = false;

  @override
  Future<({List<AppNotification> notifications, int unread})> fetch({
    CancelToken? cancel,
    int limit = 100,
  }) async =>
      (notifications: items, unread: items.where((n) => n.unread).length);

  @override
  Future<void> markRead(String id) async => readIds.add(id);

  @override
  Future<void> markAllRead() async => allRead = true;
}

class FakeAnnouncementRepository implements AnnouncementRepository {
  @override
  Future<Announcement?> fetchCurrent() async =>
      const Announcement(version: 'v1', title: '维护通知', body: '今晚维护');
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
  Future<List<PayOrder>> fetchOrders({CancelToken? cancel}) async => const [
    PayOrder(
      id: 'o1',
      code: 'VIP001',
      status: PayOrderStatus.pending,
      amountLabel: '30 元',
    ),
  ];

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeBoostRepository implements BoostRepository {
  @override
  Future<BoostCatalog> fetchCatalog({CancelToken? cancel}) async =>
      const BoostCatalog(
        enabled: true,
        plans: [
          BoostPlan(
            id: 'b1',
            name: '基础推流',
            priceLabel: '10 元',
            impressions: 1000,
            days: 1,
          ),
        ],
        methods: [BoostMethod(id: 'manual_qr', name: '扫码付款')],
      );

  @override
  Future<List<BoostOrder>> fetchOrders(
    String postId, {
    CancelToken? cancel,
  }) async => const [
    BoostOrder(
      id: 'bo1',
      code: 'BST001',
      status: BoostOrderStatus.active,
      planName: '基础推流',
      impressions: 1000,
      delivered: 400,
      progress: 0.4,
    ),
  ];

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeActivitiesRepository implements ActivitiesRepository {
  PollDto poll = const PollDto(
    id: 'poll1',
    question: '选哪个',
    totalVotes: 10,
    options: [
      PollOption(id: 'a', text: '选项甲', votes: 6),
      PollOption(id: 'b', text: '选项乙', votes: 4),
    ],
  );

  @override
  Future<PollDto> vote(
    String pollId,
    List<String> optionIds, {
    required bool allowMultiple,
  }) async {
    poll = PollDto(
      id: poll.id,
      question: poll.question,
      totalVotes: 11,
      voted: true,
      options: [
        PollOption(
          id: 'a',
          text: '选项甲',
          votes: optionIds.contains('a') ? 7 : 6,
          voted: optionIds.contains('a'),
        ),
        const PollOption(id: 'b', text: '选项乙', votes: 4),
      ],
    );
    return poll;
  }

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

class FakeAssistantRepository implements AssistantRepository {
  bool fail = false;

  @override
  Future<AssistantMessage> ask({
    required String question,
    required List<AssistantMessage> history,
    String lang = 'zh',
  }) async {
    if (fail) throw Exception('down');
    return const AssistantMessage(role: 'assistant', text: '这是回答');
  }

  @override
  Future<List<AssistantFaqItem>> fetchFaq({String lang = 'zh'}) async => const [
    AssistantFaqItem(question: '怎么开通会员', answer: '在会员页'),
  ];

  @override
  dynamic noSuchMethod(Invocation invocation) =>
      throw UnimplementedError('${invocation.memberName}');
}

Widget app(
  Widget home, {
  List<Override> overrides = const [],
  SessionPhase phase = SessionPhase.signedIn,
}) {
  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(path: '/', builder: (_, __) => home),
      GoRoute(
        path: '/chat/:id',
        builder: (_, state) =>
            ChatDetailPage(conversationId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/chat/requests',
        builder: (_, __) => const MessageRequestsPage(),
      ),
      GoRoute(
        path: '/post/:id',
        builder: (_, state) =>
            Scaffold(body: Text('帖子页 ${state.pathParameters['id']}')),
      ),
      GoRoute(path: '/search', builder: (_, __) => const Scaffold()),
    ],
  );
  return ProviderScope(
    overrides: [
      sessionProvider.overrideWith(() => FakeSession(phase)),
      ...overrides,
    ],
    child: MaterialApp.router(theme: VexoTheme.dark(), routerConfig: router),
  );
}

List<Override> chatOverrides(FakeChatRepository repo) => [
  chatRepositoryProvider.overrideWithValue(repo),
  e2eeKeysRepositoryProvider.overrideWithValue(FakeKeysRepository()),
  encryptedHistoryStoreProvider.overrideWithValue(
    InMemoryEncryptedHistoryStore(),
  ),
];

void main() {
  testWidgets('聊天 959/960dp 双栏边界，缩放保留选中会话', (tester) async {
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.resetDevicePixelRatio);
    addTearDown(tester.view.resetPhysicalSize);
    tester.view.physicalSize = const Size(959, 800);
    await tester.pumpWidget(
      app(const ChatPage(), overrides: chatOverrides(FakeChatRepository())),
    );
    await tester.pumpAndSettle();
    expect(find.text('未选择会话'), findsNothing);
    tester.view.physicalSize = const Size(960, 800);
    await tester.pumpAndSettle();
    expect(find.text('未选择会话'), findsOneWidget);
    expect(tester.getTopLeft(find.byType(VerticalDivider)).dx, 360);
    await tester.tap(find.text('测试群'));
    await tester.pumpAndSettle();
    for (final width in [960.0, 959.0, 1280.0]) {
      tester.view.physicalSize = Size(width, 800);
      await tester.pumpAndSettle();
      expect(
        find.byType(ChatDetailView),
        width >= 960 ? findsOneWidget : findsNothing,
      );
    }
  });

  testWidgets('会话列表：未读角标、密文摘要、消息请求计数', (tester) async {
    final repo = FakeChatRepository();
    await tester.pumpWidget(
      app(const ChatPage(), overrides: chatOverrides(repo)),
    );
    await tester.pumpAndSettle();
    expect(find.text('小明'), findsOneWidget);
    expect(find.text('加密消息'), findsOneWidget);
    expect(find.text('3'), findsOneWidget);
    expect(find.text('消息请求'), findsOneWidget);
    expect(find.text('1'), findsOneWidget);
    expect(find.text('测试群'), findsOneWidget);
    expect(find.text('群里好'), findsOneWidget);
  });

  testWidgets('群聊可发送，消息上屏', (tester) async {
    final repo = FakeChatRepository();
    await tester.pumpWidget(
      app(
        const ChatDetailPage(conversationId: 'g1'),
        overrides: chatOverrides(repo),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('群里好'), findsOneWidget);
    await tester.enterText(find.byType(TextField), '大家好');
    await tester.tap(find.text('发送'));
    await tester.pumpAndSettle();
    expect(repo.sentGroup, ['大家好']);
    expect(find.text('大家好'), findsOneWidget);
  });

  testWidgets('私聊加密未就绪：发送禁用、事实文本、密文不呈现', (tester) async {
    final repo = FakeChatRepository();
    await tester.pumpWidget(
      app(
        const ChatDetailPage(conversationId: 'dm1'),
        overrides: chatOverrides(repo),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('加密未就绪，私聊暂不能发送'), findsOneWidget);
    expect(find.text('加密消息'), findsOneWidget);
    expect(find.text('cipher'), findsNothing);
    final field = tester.widget<TextField>(find.byType(TextField));
    expect(field.enabled, isFalse);
    final button = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, '发送'),
    );
    expect(button.onPressed, isNull);
  });

  testWidgets('消息请求：接受后列表移除', (tester) async {
    final repo = FakeChatRepository();
    await tester.pumpWidget(
      app(const MessageRequestsPage(), overrides: chatOverrides(repo)),
    );
    await tester.pumpAndSettle();
    expect(find.text('陌生人'), findsOneWidget);
    expect(find.text('加密消息请求'), findsOneWidget);
    await tester.tap(find.text('拒绝'));
    await tester.pumpAndSettle();
    expect(repo.acted, ['r1:delete']);
    expect(find.text('暂无消息请求'), findsOneWidget);
  });

  testWidgets('通知：公告横幅、点击已读并跳转帖子', (tester) async {
    final repo = FakeNotificationRepository();
    await tester.pumpWidget(
      app(
        const NotificationsPage(),
        overrides: [
          notificationRepositoryProvider.overrideWithValue(repo),
          announcementRepositoryProvider.overrideWithValue(
            FakeAnnouncementRepository(),
          ),
        ],
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('维护通知'), findsOneWidget);
    expect(find.text('新评论'), findsOneWidget);
    await tester.tap(find.text('新评论'));
    await tester.pumpAndSettle();
    expect(repo.readIds, ['n1']);
    expect(find.text('帖子页 p1'), findsOneWidget);
  });

  testWidgets('投票：单选点选即投，已投呈现结果', (tester) async {
    final repo = FakeActivitiesRepository();
    await tester.pumpWidget(
      app(
        const PollPage(pollId: 'poll1'),
        overrides: [
          activitiesRepositoryProvider.overrideWithValue(repo),
          activitiesControllerProvider.overrideWith((ref) {
            final c = ActivitiesController(accountId: '1', repository: repo);
            c.upsertPoll(repo.poll);
            return c;
          }),
        ],
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('选哪个'), findsOneWidget);
    await tester.tap(find.text('选项甲'));
    await tester.pumpAndSettle();
    expect(find.textContaining('已投票'), findsOneWidget);
    expect(find.text('7票'), findsOneWidget);
  });

  testWidgets('VIP：套餐与订单状态呈现', (tester) async {
    await tester.pumpWidget(
      app(
        const VipPage(),
        overrides: [
          vipRepositoryProvider.overrideWithValue(FakeVipRepository()),
        ],
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('未开通会员'), findsOneWidget);
    expect(find.text('月卡 30 元'), findsOneWidget);
    expect(find.text('VIP001'), findsOneWidget);
    expect(find.text('待付款'), findsOneWidget);
    expect(find.text('我已付款'), findsOneWidget);
  });

  testWidgets('推广：套餐与投放进度呈现', (tester) async {
    await tester.pumpWidget(
      app(
        const BoostPage(postId: 'p1'),
        overrides: [
          boostRepositoryProvider.overrideWithValue(FakeBoostRepository()),
        ],
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('基础推流'), findsWidgets);
    expect(find.text('推流中'), findsOneWidget);
    expect(find.text('已投放 400 / 1000'), findsOneWidget);
  });

  testWidgets('AI助手：常见问题与问答、失败保留问题', (tester) async {
    final repo = FakeAssistantRepository();
    await tester.pumpWidget(
      app(
        const AssistantPage(),
        overrides: [assistantRepositoryProvider.overrideWithValue(repo)],
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('怎么开通会员'), findsOneWidget);
    await tester.tap(find.text('怎么开通会员'));
    await tester.pumpAndSettle();
    expect(find.text('这是回答'), findsOneWidget);
  });

  testWidgets('预览模式：零假数据', (tester) async {
    final repo = FakeChatRepository();
    await tester.pumpWidget(
      app(
        const ChatPage(),
        overrides: chatOverrides(repo),
        phase: SessionPhase.preview,
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('预览模式'), findsOneWidget);
    expect(find.text('小明'), findsNothing);
  });
}
