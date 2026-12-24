import 'package:flutter/material.dart';
import '../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/cd/cd_binding.dart';
import '../features/auth/login_page.dart';
import '../features/composer/presentation/compose_page.dart';
import '../features/feed/presentation/post_detail_page.dart';
import '../features/feed/presentation/story_route_page.dart';
import '../features/games/games_page.dart';
import '../features/profile/about_page.dart';
import '../features/tldr/tldr_page.dart';
import '../features/weather/presentation/weather_page.dart';
import 'navigation.dart';
import '../features/auth/session.dart';
import '../features/feed/feed_page.dart';
import '../features/community/channel_page.dart';
import '../features/community/community_detail_page.dart';
import '../features/community/community_manage_page.dart';
import '../features/community/community_page.dart';
import '../features/cocreation/cocreation_page.dart';
import '../features/cocreation/exchange_detail_page.dart';
import '../features/cocreation/exchange_edit_page.dart';
import '../features/cocreation/project_detail_page.dart';
import '../features/cocreation/project_edit_page.dart';
import '../features/chat/chat_page.dart';
import '../features/activities/activities_page.dart';
import '../features/assistant/assistant_page.dart';
import '../features/boost/boost_page.dart';
import '../features/chat/chat_detail_page.dart';
import '../features/chat/chat_info_page.dart';
import '../features/chat/message_requests_page.dart';
import '../features/notifications/notifications_page.dart';
import '../features/vip/vip_page.dart';
import '../features/profile/edit_profile_page.dart';
import '../features/profile/profile_page.dart';
import '../features/profile/settings_page.dart';
import '../features/profile/user_page.dart';
import '../features/relations/data/relations_dto.dart';
import '../features/relations/follows_page.dart';
import '../features/relations/friends_page.dart';
import '../features/saved/saved_page.dart';
import '../features/search/search_page.dart';
import 'shell.dart';

class _RouterRefresh extends ChangeNotifier {
  void refresh() => notifyListeners();
}

final routerProvider = Provider<GoRouter>((ref) {
  final refresh = _RouterRefresh();
  ref.listen(sessionProvider, (_, __) => refresh.refresh());
  // 深链（/post/:id 等）经 defaultRouteName 进入，未登录由 redirect
  // 带 from 跳登录、登录后回跳。
  final deepLink = WidgetsBinding.instance.platformDispatcher.defaultRouteName;
  final router = GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: deepLink.startsWith('/') && deepLink != '/'
        ? deepLink
        : '/home',
    refreshListenable: refresh,
    redirect: (context, state) {
      final phase = ref.read(sessionProvider).phase;
      final ready =
          phase == SessionPhase.signedIn || phase == SessionPhase.preview;
      final login = state.matchedLocation == '/login';
      if (!ready && !login) {
        // 深链未登录先跳登录，登录后按 from 回跳原目标。
        final from = Uri.encodeComponent(state.uri.toString());
        return '/login?from=$from';
      }
      if (ready && login) {
        final from = state.uri.queryParameters['from'];
        if (from != null &&
            from.startsWith('/') &&
            !from.startsWith('//') &&
            !from.startsWith('/login')) {
          return from;
        }
        return '/home';
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (_, __) => const LoginPage()),
      GoRoute(path: '/settings', builder: (_, __) => const SettingsPage()),
      // 阶段3 页面层路由（挂根导航，返回时五入口栈与滚动保持）。
      GoRoute(
        path: '/settings/privacy',
        builder: (_, __) => const PrivacySettingsPage(),
      ),
      GoRoute(
        path: '/settings/safety',
        builder: (_, __) => const SafetySettingsPage(),
      ),
      GoRoute(
        path: '/user/:id',
        builder: (_, state) =>
            UserPage(userId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(path: '/me/edit', builder: (_, __) => const EditProfilePage()),
      GoRoute(path: '/me/friends', builder: (_, __) => const FriendsPage()),
      GoRoute(
        path: '/me/follows',
        builder: (_, state) => FollowsPage(
          initialKind: state.uri.queryParameters['kind'] == 'followers'
              ? FollowKind.followers
              : FollowKind.following,
        ),
      ),
      GoRoute(path: '/me/saved', builder: (_, __) => const SavedPage()),
      GoRoute(path: '/search', builder: (_, __) => const SearchPage()),
      GoRoute(path: '/weather', builder: (_, __) => const WeatherPage()),
      // 阶段4 页面层路由（挂根导航，返回时五入口栈与滚动保持）。
      GoRoute(
        path: '/community/:id',
        builder: (_, state) =>
            CommunityDetailPage(communityId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/community/:id/channel/:cid',
        builder: (_, state) => ChannelPage(
          communityId: state.pathParameters['id'] ?? '',
          channelId: state.pathParameters['cid'] ?? '',
        ),
      ),
      GoRoute(
        path: '/community/:id/manage',
        builder: (_, state) =>
            CommunityManagePage(communityId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/co/exchange/edit',
        builder: (_, state) =>
            ExchangeEditPage(exchangeId: state.uri.queryParameters['id']),
      ),
      GoRoute(
        path: '/co/exchange/:id',
        builder: (_, state) =>
            ExchangeDetailPage(exchangeId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/co/project/edit',
        builder: (_, state) =>
            ProjectEditPage(projectId: state.uri.queryParameters['id']),
      ),
      GoRoute(
        path: '/co/project/:id',
        builder: (_, state) =>
            ProjectDetailPage(projectId: state.pathParameters['id'] ?? ''),
      ),
      // 发帖/帖子详情/日常路由与信息流内 root Navigator push 渲染同一
      // 页面（深链与应用内打开一致）；binding 为空（预览）只显示事实。
      GoRoute(
        path: '/compose',
        builder: (_, state) => Consumer(
          builder: (_, ref, __) {
            final binding = ref.watch(cdBindingProvider);
            if (binding == null) {
              return Scaffold(body: Center(child: Text(tr('预览模式'))));
            }
            return ComposePage(
              binding: binding,
              quoteOf: state.uri.queryParameters['quote'],
              story: state.uri.queryParameters['story'] == '1',
            );
          },
        ),
      ),
      GoRoute(
        path: '/post/:id',
        builder: (_, state) => Consumer(
          builder: (_, ref, __) {
            final binding = ref.watch(cdBindingProvider);
            if (binding == null) {
              return Scaffold(body: Center(child: Text(tr('预览模式'))));
            }
            return PostDetailPage(
              binding: binding,
              postId: state.pathParameters['id'] ?? '',
            );
          },
        ),
      ),
      GoRoute(
        path: '/story/:id',
        builder: (_, state) => Consumer(
          builder: (_, ref, __) {
            final binding = ref.watch(cdBindingProvider);
            if (binding == null) {
              return Scaffold(body: Center(child: Text(tr('预览模式'))));
            }
            return StoryRoutePage(
              binding: binding,
              postId: state.pathParameters['id'] ?? '',
            );
          },
        ),
      ),
      GoRoute(path: '/games', builder: (_, __) => const GamesPage()),
      GoRoute(path: '/tldr', builder: (_, __) => const TldrPage()),
      GoRoute(
        path: '/tldr/:cmd',
        builder: (_, state) =>
            TldrDetailPage(command: state.pathParameters['cmd'] ?? ''),
      ),
      GoRoute(path: '/settings/about', builder: (_, __) => const AboutPage()),
      GoRoute(
        path: '/settings/legal/:kind',
        builder: (_, state) =>
            LegalPage(kind: state.pathParameters['kind'] ?? 'privacy'),
      ),
      // 第八批页面层路由（聊天/通知/VIP/推广/活动/助手，挂根导航）。
      GoRoute(
        path: '/chat/requests',
        builder: (_, __) => const MessageRequestsPage(),
      ),
      GoRoute(
        path: '/chat/:id/info',
        builder: (_, state) =>
            ChatInfoPage(conversationId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/chat/:id',
        // extra 为咨询预填草稿（本地传递，不进 URL）。
        builder: (_, state) => ChatDetailPage(
          conversationId: state.pathParameters['id'] ?? '',
          initialDraft: state.extra is String ? state.extra as String : null,
        ),
      ),
      GoRoute(
        path: '/notifications',
        builder: (_, __) => const NotificationsPage(),
      ),
      GoRoute(path: '/me/vip', builder: (_, __) => const VipPage()),
      GoRoute(
        path: '/boost',
        builder: (_, state) =>
            BoostPage(postId: state.uri.queryParameters['postId']),
      ),
      GoRoute(path: '/activities', builder: (_, __) => const ActivitiesPage()),
      GoRoute(
        path: '/activity/:id',
        builder: (_, state) =>
            ActivityDetailPage(activityId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(
        path: '/poll/:id',
        builder: (_, state) =>
            PollPage(pollId: state.pathParameters['id'] ?? ''),
      ),
      GoRoute(path: '/assistant', builder: (_, __) => const AssistantPage()),
      StatefulShellRoute.indexedStack(
        builder: (_, __, shell) => VexoShell(shell: shell),
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(path: '/home', builder: (_, __) => const FeedPage()),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/community',
                builder: (_, __) => const CommunityPage(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(path: '/co', builder: (_, __) => const CocreationPage()),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(path: '/chat', builder: (_, __) => const ChatPage()),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(path: '/me', builder: (_, __) => const ProfilePage()),
            ],
          ),
        ],
      ),
    ],
    errorBuilder: (_, __) => Scaffold(body: Center(child: Text(tr('页面不存在')))),
  );
  ref.onDispose(() {
    router.dispose();
    refresh.dispose();
  });
  return router;
});
