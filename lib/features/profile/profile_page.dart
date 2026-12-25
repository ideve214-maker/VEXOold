import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../relations/state/relations_controller.dart';
import 'author_posts.dart';
import 'profile_widgets.dart';
import 'state/profile_controller.dart';

/// 我的（五入口之一）。封面/头像/昵称/@handle/简介/计数/全部·照片，
/// 编辑、好友、收藏、搜索、设置入口。预览模式不显示假数据、不发请求。
class ProfilePage extends ConsumerStatefulWidget {
  const ProfilePage({super.key});

  @override
  ConsumerState<ProfilePage> createState() => _ProfilePageState();
}

class _ProfilePageState extends ConsumerState<ProfilePage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    final profile = ref.read(profileControllerProvider);
    await profile.loadMe();
    if (!mounted) return;
    await Future.wait([
      profile.loadCounts(profile.accountId),
      profile.loadVip(),
      ref.read(relationsControllerProvider).loadFriends(),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(profileControllerProvider);
    final profile = controller.myProfile;
    final pending = ref.watch(relationsControllerProvider).pendingRequestCount;
    final handle = profile?.username;
    return Scaffold(
      appBar: AppBar(
        title: Text(handle != null && handle.isNotEmpty ? '@$handle' : '我的'),
        actions: [
          IconButton(
            tooltip: tr('搜索'),
            icon: const Icon(Icons.search),
            onPressed: () => context.push('/search'),
          ),
          IconButton(
            tooltip: tr('设置'),
            icon: const Icon(Icons.settings_outlined),
            onPressed: () => context.push('/settings'),
          ),
        ],
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : profile == null
            ? controller.isLoading(controller.accountId)
                  ? const Center(child: CircularProgressIndicator())
                  : StateMessage(
                      text: controller.errorOf(controller.accountId) == null
                          ? '资料未加载'
                          : '资料加载失败',
                      onRetry: _load,
                    )
            : WideContent(
                child: ListView(
                  key: const PageStorageKey('me.profile'),
                  children: [
                    ProfileHeader(
                      profile: profile,
                      isSelf: true,
                      actions: OutlinedButton(
                        onPressed: () => context.push('/me/edit'),
                        child: Text(tr('编辑资料')),
                      ),
                      onTapFollowing: () =>
                          context.push('/me/follows?kind=following'),
                      onTapFollowers: () =>
                          context.push('/me/follows?kind=followers'),
                    ),
                    _EntryRow(pendingRequests: pending),
                    const SizedBox(height: VexoMetrics.cardGap),
                    const _ServiceEntryRow(),
                    const SizedBox(height: VexoMetrics.cardGap),
                    AuthorPostsSection(userId: profile.id),
                  ],
                ),
              ),
      ),
    );
  }
}

class _EntryRow extends StatelessWidget {
  const _EntryRow({required this.pendingRequests});

  final int pendingRequests;

  @override
  Widget build(BuildContext context) => Material(
    color: VexoColors.surface,
    child: Row(
      children: [
        _Entry(
          icon: Icons.people_outline,
          label: pendingRequests > 0 ? trf('好友 · {0}', [pendingRequests]) : '好友',
          onTap: () => context.push('/me/friends'),
        ),
        _Entry(
          icon: Icons.bookmark_border,
          label: '收藏',
          onTap: () => context.push('/me/saved'),
        ),
        _Entry(
          icon: Icons.settings_outlined,
          label: '设置',
          onTap: () => context.push('/settings'),
        ),
      ],
    ),
  );
}

/// 服务入口：VIP/推广/活动/助手/小游戏/命令速查，全部走真实路由。
class _ServiceEntryRow extends StatelessWidget {
  const _ServiceEntryRow();

  @override
  Widget build(BuildContext context) => Material(
    color: VexoColors.surface,
    child: Column(
      children: [
        Row(
          children: [
            _Entry(
              icon: Icons.workspace_premium_outlined,
              label: 'VIP会员',
              onTap: () => context.push('/me/vip'),
            ),
            _Entry(
              icon: Icons.trending_up_outlined,
              label: '推流推广',
              onTap: () => context.push('/boost'),
            ),
            _Entry(
              icon: Icons.event_outlined,
              label: '活动',
              onTap: () => context.push('/activities'),
            ),
          ],
        ),
        Row(
          children: [
            _Entry(
              icon: Icons.smart_toy_outlined,
              label: 'AI助手',
              onTap: () => context.push('/assistant'),
            ),
            _Entry(
              icon: Icons.sports_esports_outlined,
              label: '小游戏',
              onTap: () => context.push('/games'),
            ),
            _Entry(
              icon: Icons.terminal_outlined,
              label: '命令速查',
              onTap: () => context.push('/tldr'),
            ),
          ],
        ),
      ],
    ),
  );
}

class _Entry extends StatelessWidget {
  const _Entry({required this.icon, required this.label, required this.onTap});

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Expanded(
    child: InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: 64),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(icon, size: 24, color: VexoColors.text),
            const SizedBox(height: 4),
            Text(label, style: const TextStyle(fontSize: 13)),
          ],
        ),
      ),
    ),
  );
}
