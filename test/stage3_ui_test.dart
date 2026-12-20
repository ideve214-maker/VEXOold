import 'package:client/core/theme/vexo_theme.dart';
import 'package:client/features/auth/session.dart';
import 'package:client/features/feed/data/feed_response.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/profile/data/profile_dto.dart';
import 'package:client/features/profile/data/profile_repository.dart';
import 'package:client/features/profile/profile_page.dart';
import 'package:client/features/profile/settings_page.dart';
import 'package:client/features/profile/state/profile_controller.dart';
import 'package:client/features/profile/user_page.dart';
import 'package:client/features/relations/data/relations_dto.dart';
import 'package:client/features/relations/data/relations_repository.dart';
import 'package:client/features/relations/friends_page.dart';
import 'package:client/features/relations/state/relations_controller.dart';
import 'package:client/features/safety/data/safety_dto.dart';
import 'package:client/features/safety/data/safety_repository.dart';
import 'package:client/features/safety/state/safety_controller.dart';
import 'package:client/features/saved/data/saved_dto.dart';
import 'package:client/features/saved/data/saved_repository.dart';
import 'package:client/features/saved/saved_page.dart';
import 'package:client/features/saved/state/saved_controller.dart';
import 'package:client/features/search/data/search_dto.dart';
import 'package:client/features/search/data/search_repository.dart';
import 'package:client/features/search/search_page.dart';
import 'package:client/features/search/state/search_controller.dart';
import 'package:client/features/settings/data/settings_repository.dart';
import 'package:client/features/settings/state/settings_controller.dart';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart' hide SearchController;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';

// 阶段3 页面层 widget 测试。数据全部由 fake repository 注入，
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

ProfileDto meProfile() => const ProfileDto(
  id: '1',
  username: 'me_user',
  displayName: '我自己',
  bio: '我的简介',
  avatarLetter: '我',
  avatarColor: '#2F6F5E',
  vip: true,
  badge: 'internal',
  counts: ProfileCounts(posts: 3, following: 5, followers: 9),
);

ProfileDto otherProfile({bool internal = false}) => ProfileDto(
  id: '2',
  username: 'other',
  displayName: '别人',
  bio: '对方简介',
  avatarLetter: '别',
  avatarColor: '#243044',
  ai: internal,
  badge: internal ? 'internal' : null,
  followedByMe: false,
  counts: const ProfileCounts(posts: 1, following: 2, followers: 10),
);

PostDto samplePost() => PostDto(
  id: 'p1',
  author: const AuthorDto(id: '1', displayName: '我自己', username: 'me_user'),
  text: '第一条帖子',
  commentCount: 2,
  bookmarkCount: 1,
  repostCount: 0,
  media: const [
    {'kind': 'image'},
  ],
);

class FakeProfileRepository implements ProfileRepository {
  FakeProfileRepository({this.other});
  final ProfileDto? other;
  int fetchMeCalls = 0;

  @override
  Future<ProfileDto> fetchMe({CancelToken? cancel}) async {
    fetchMeCalls++;
    return meProfile();
  }

  @override
  Future<ProfileDto> fetchUser(String userId, {CancelToken? cancel}) async =>
      other ?? otherProfile();

  @override
  Future<FeedResponse> fetchAuthorPosts(
    String authorId, {
    String? cursor,
    CancelToken? cancel,
  }) async => FeedResponse(posts: [samplePost()], total: 3);

  @override
  Future<VipStatusDto> fetchVipMe({CancelToken? cancel}) async =>
      const VipStatusDto(
        active: true,
        entitlements: {
          'vip_badge': {'enabled': true},
        },
      );

  @override
  Future<ProfileDto?> updateProfile(EditProfileInput input) async =>
      meProfile().copyWith(displayName: input.displayName, bio: input.bio);

  @override
  Future<ProfileDto?> updateLook(LookInput input) async => meProfile();
}

class FakeRelationsRepository implements RelationsRepository {
  List<FriendEntry> friends = const [];
  FriendRequestsResult requests = const FriendRequestsResult();
  final List<String> actions = [];

  @override
  Future<FollowListResult> fetchFollows(
    FollowKind kind, {
    String? userId,
    CancelToken? cancel,
  }) async => FollowListResult(
    followingCount: 5,
    followerCount: kind == FollowKind.followers ? 10 : null,
  );

  @override
  Future<bool?> setFollowing(String userId, bool on) async => on;

  @override
  Future<List<FriendEntry>> fetchFriends({CancelToken? cancel}) async =>
      friends;

  @override
  Future<FriendRequestsResult> fetchFriendRequests({
    CancelToken? cancel,
  }) async => requests;

  @override
  Future<void> friendAction(FriendAction action, String userId) async {
    actions.add('${action.name}:$userId');
  }

  @override
  Future<List<BlockEntry>> fetchBlocks({CancelToken? cancel}) async => const [];

  @override
  Future<void> block(String userId) async {}

  @override
  Future<void> unblock(String userId) async {}
}

class FakeSafetyRepository implements SafetyRepository {
  @override
  Future<void> submitReport(ReportInput input) async {}
  @override
  Future<void> submitAppeal(AppealInput input) async {}
  @override
  Future<PrivacySettings> fetchPrivacy({CancelToken? cancel}) async =>
      const PrivacySettings();
  @override
  Future<PrivacySettings> updatePrivacy(PrivacySettings settings) async =>
      settings;
  @override
  Future<List<SessionDto>> fetchSessions({CancelToken? cancel}) async =>
      const [];
  @override
  Future<void> revokeSession(String sessionId) async {}
  @override
  Future<int?> revokeOtherSessions() async => 0;
  @override
  Future<void> changePassword(String oldPassword, String newPassword) async {}
  @override
  Future<void> deleteAccount(String password) async {}
  @override
  Future<Map<String, dynamic>> exportData() async => const {};
  @override
  Future<Map<String, dynamic>> fetchLegal(String kind) async => const {};
}

class FakeSavedRepository implements SavedRepository {
  FakeSavedRepository({this.failUnsave = false});
  final bool failUnsave;

  @override
  Future<SavedListResult> fetchSaved({
    String? cursor,
    CancelToken? cancel,
  }) async => const SavedListResult(
    items: [
      SavedItem(
        id: 's1',
        kind: 'post',
        target: 'p1',
        title: '收藏的帖子',
        excerpt: '摘要',
      ),
    ],
    count: 1,
    limit: 20,
  );

  @override
  Future<SaveResult> save({
    required String kind,
    required String target,
    String title = '',
    String excerpt = '',
  }) async => const SaveResult();

  @override
  Future<UnsaveResult> unsave({
    String? id,
    String? kind,
    String? target,
  }) async {
    if (failUnsave) throw StateError('boom');
    return const UnsaveResult(count: 0);
  }
}

class FakeSearchRepository implements SearchRepository {
  @override
  Future<SearchResults> search(String query, {CancelToken? cancel}) async =>
      SearchResults(
        users: const [AuthorDto(id: '2', displayName: '别人', username: 'other')],
        posts: [samplePost()],
        communities: const [
          CommunitySummary(id: 'c1', name: '摄影社区', description: '拍照片'),
        ],
      );
}

class FakeSettingsRepository implements SettingsRepository {
  final List<String> syncedSkins = [];
  @override
  Future<void> syncSkin(String skin) async => syncedSkins.add(skin);
}

class Harness {
  Harness({ProfileDto? other, bool failUnsave = false})
    : profileRepo = FakeProfileRepository(other: other),
      relationsRepo = FakeRelationsRepository(),
      savedRepo = FakeSavedRepository(failUnsave: failUnsave) {
    profile = ProfileController(
      accountId: '1',
      repository: profileRepo,
      followGateway: relationsRepo,
      fetchFollows: (kind, {userId}) =>
          relationsRepo.fetchFollows(kind, userId: userId),
    );
    relations = RelationsController(
      accountId: '1',
      repository: relationsRepo,
      profileController: profile,
    );
    safety = SafetyController(
      accountId: '1',
      repository: FakeSafetyRepository(),
    );
    saved = SavedController(accountId: '1', repository: savedRepo);
    search = SearchController(
      accountId: '1',
      repository: FakeSearchRepository(),
      debounce: Duration.zero,
    );
    settingsStore = InMemorySettingsLocalStore();
    settings = SettingsController(
      accountId: '1',
      repository: FakeSettingsRepository(),
      localStore: settingsStore,
    );
  }

  final FakeProfileRepository profileRepo;
  final FakeRelationsRepository relationsRepo;
  final FakeSavedRepository savedRepo;
  late final ProfileController profile;
  late final RelationsController relations;
  late final SafetyController safety;
  late final SavedController saved;
  late final SearchController search;
  late final InMemorySettingsLocalStore settingsStore;
  late final SettingsController settings;

  List<Override> overrides({SessionPhase phase = SessionPhase.signedIn}) => [
    sessionProvider.overrideWith(() => FakeSession(phase)),
    profileControllerProvider.overrideWith((ref) => profile),
    relationsControllerProvider.overrideWith((ref) => relations),
    safetyControllerProvider.overrideWith((ref) => safety),
    savedControllerProvider.overrideWith((ref) => saved),
    searchControllerProvider.overrideWith((ref) => search),
    settingsControllerProvider.overrideWith((ref) => settings),
  ];
}

Future<void> pumpPage(
  WidgetTester tester,
  Harness harness,
  Widget page, {
  SessionPhase phase = SessionPhase.signedIn,
}) async {
  tester.view.physicalSize = const Size(1200, 2400);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final router = GoRouter(
    initialLocation: '/',
    routes: [
      GoRoute(path: '/', builder: (_, __) => page),
      GoRoute(
        path: '/post/:id',
        builder: (_, s) => Scaffold(body: Text('帖子 ${s.pathParameters['id']}')),
      ),
      GoRoute(
        path: '/user/:id',
        builder: (_, s) => UserPage(userId: s.pathParameters['id'] ?? ''),
      ),
      GoRoute(path: '/me/edit', builder: (_, __) => const Scaffold()),
      GoRoute(path: '/me/friends', builder: (_, __) => const Scaffold()),
      GoRoute(path: '/me/follows', builder: (_, __) => const Scaffold()),
      GoRoute(path: '/me/saved', builder: (_, __) => const Scaffold()),
      GoRoute(path: '/search', builder: (_, __) => const Scaffold()),
      GoRoute(path: '/settings', builder: (_, __) => const Scaffold()),
      GoRoute(path: '/community', builder: (_, __) => const Scaffold()),
    ],
  );
  await tester.pumpWidget(
    ProviderScope(
      overrides: harness.overrides(phase: phase),
      child: MaterialApp.router(theme: VexoTheme.dark(), routerConfig: router),
    ),
  );
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('我的主页：资料/计数/入口/帖子两档，自己不显示官方标签', (tester) async {
    final harness = Harness();
    harness.profile.upsert(meProfile());
    await pumpPage(tester, harness, const ProfilePage());

    expect(find.text('我自己'), findsWidgets);
    expect(find.text('@me_user'), findsWidgets);
    expect(find.text('我的简介'), findsOneWidget);
    expect(find.text('VIP'), findsOneWidget);
    // 自己主页不显示「官方内部账号」（badge=internal 也不显示）。
    expect(find.text('官方内部账号'), findsNothing);
    expect(find.text('帖子'), findsWidgets);
    expect(find.text('粉丝'), findsOneWidget);
    expect(find.text('关注'), findsOneWidget);
    expect(find.text('编辑资料'), findsOneWidget);
    expect(find.text('好友'), findsOneWidget);
    expect(find.text('收藏'), findsOneWidget);
    expect(find.text('第一条帖子'), findsOneWidget);

    await tester.tap(find.text('照片'));
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.image_outlined), findsOneWidget);
  });

  testWidgets('他人主页：关注按钮状态与计数同步，好友申请', (tester) async {
    final harness = Harness();
    harness.profile.upsert(otherProfile());
    await pumpPage(tester, harness, const UserPage(userId: '2'));

    expect(find.text('别人'), findsWidgets);
    expect(find.text('10'), findsOneWidget); // 粉丝数
    await tester.tap(
      find.descendant(
        of: find.byType(FilledButton),
        matching: find.text('关注'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('已关注'), findsOneWidget);
    expect(harness.profile.profileOf('2')!.followedByMe, isTrue);

    await tester.tap(find.text('加好友'));
    await tester.pumpAndSettle();
    expect(find.text('已申请 · 撤销'), findsOneWidget);
    expect(harness.relationsRepo.actions, contains('request:2'));
  });

  testWidgets('他人主页：AI 内部账号显示官方标签、无 AI 角标、不能加好友', (tester) async {
    final harness = Harness(other: otherProfile(internal: true));
    harness.profile.upsert(otherProfile(internal: true));
    await pumpPage(tester, harness, const UserPage(userId: '2'));

    expect(find.text('官方内部账号'), findsWidgets);
    expect(find.text('AI'), findsNothing);
    final button = tester.widget<OutlinedButton>(
      find.ancestor(
        of: find.text('官方内部账号').last,
        matching: find.byType(OutlinedButton),
      ),
    );
    expect(button.onPressed, isNull);
  });

  testWidgets('好友申请处理：接受后迁移到好友列表', (tester) async {
    final harness = Harness();
    harness.relationsRepo.requests = const FriendRequestsResult(
      incoming: [
        FriendEntry(
          userId: '2',
          user: AuthorDto(id: '2', displayName: '别人', username: 'other'),
        ),
      ],
    );
    await pumpPage(tester, harness, const FriendsPage());

    await tester.tap(find.text('申请 1'));
    await tester.pumpAndSettle();
    expect(find.text('收到的申请'), findsOneWidget);
    await tester.tap(find.text('接受'));
    await tester.pumpAndSettle();
    expect(harness.relations.friends.map((f) => f.userId), ['2']);
    expect(harness.relations.incoming, isEmpty);
    expect(find.text('好友 1'), findsOneWidget);
  });

  testWidgets('搜索：三类结果与分类切换', (tester) async {
    final harness = Harness();
    await pumpPage(tester, harness, const SearchPage());

    await tester.enterText(find.byType(TextField), '别');
    await tester.pumpAndSettle();
    expect(find.text('全部 3'), findsOneWidget);
    expect(find.text('别人'), findsOneWidget);
    expect(find.text('第一条帖子'), findsOneWidget);
    expect(find.text('摄影社区'), findsOneWidget);

    await tester.tap(find.text('用户 1'));
    await tester.pumpAndSettle();
    expect(find.text('别人'), findsOneWidget);
    expect(find.text('第一条帖子'), findsNothing);

    await tester.tap(find.text('帖子 1'));
    await tester.pumpAndSettle();
    expect(find.text('第一条帖子'), findsOneWidget);
    expect(find.text('摄影社区'), findsNothing);
  });

  testWidgets('设置：开关单条更新并落本地存储', (tester) async {
    final harness = Harness();
    await harness.settingsStore.write('1', {'sound': 1, 'haptic': 1});
    await pumpPage(tester, harness, const SettingsPage());

    expect(find.text('皮肤'), findsOneWidget);
    expect(find.text('语言'), findsOneWidget);
    expect(find.text('隐私'), findsOneWidget);
    expect(find.text('安全'), findsOneWidget);
    expect(harness.settings.prefs.sound, isTrue);

    await tester.tap(
      find.descendant(
        of: find.widgetWithText(SwitchListTile, '音效'),
        matching: find.byType(Switch),
      ),
    );
    await tester.pumpAndSettle();
    expect(harness.settings.prefs.sound, isFalse);
    final stored = await harness.settingsStore.read('1');
    expect(stored?['sound'], 0);
  });

  testWidgets('收藏：取消失败回滚原位并报错', (tester) async {
    final harness = Harness(failUnsave: true);
    await pumpPage(tester, harness, const SavedPage());

    expect(find.text('收藏的帖子'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.bookmark));
    await tester.pumpAndSettle();
    expect(find.text('收藏的帖子'), findsOneWidget);
    expect(find.text('取消收藏失败'), findsOneWidget);
    expect(harness.saved.items.length, 1);
  });

  testWidgets('预览模式：不显示假数据、不发请求', (tester) async {
    final harness = Harness();
    await pumpPage(
      tester,
      harness,
      const ProfilePage(),
      phase: SessionPhase.preview,
    );
    expect(find.text('预览模式'), findsOneWidget);
    expect(find.text('我自己'), findsNothing);
    expect(harness.profileRepo.fetchMeCalls, 0);
  });
}
