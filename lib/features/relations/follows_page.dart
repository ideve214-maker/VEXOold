import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'data/relations_dto.dart';
import 'state/relations_controller.dart';

/// 关注/粉丝列表（我的）。行内关注/取关单条更新，不回顶部。
class FollowsPage extends ConsumerStatefulWidget {
  const FollowsPage({super.key, this.initialKind = FollowKind.following});

  final FollowKind initialKind;

  @override
  ConsumerState<FollowsPage> createState() => _FollowsPageState();
}

class _FollowsPageState extends ConsumerState<FollowsPage> {
  late int _tab = widget.initialKind == FollowKind.followers ? 1 : 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    final relations = ref.read(relationsControllerProvider);
    await Future.wait([
      relations.loadFollowList(FollowKind.following, relations.accountId),
      relations.loadFollowList(FollowKind.followers, relations.accountId),
    ]);
  }

  Future<void> _toggle(String userId) async {
    final ok = await ref.read(relationsControllerProvider).toggleFollow(userId);
    if (!mounted || ok) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(tr('操作失败'))));
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final relations = ref.watch(relationsControllerProvider);
    return Scaffold(
      appBar: AppBar(title: Text(tr('关注与粉丝'))),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : WideContent(
                child: Column(
                  children: [
                    SegmentBar(
                      labels: [
                        trf('关注 {0}', [relations.following.length]),
                        trf('粉丝 {0}', [relations.followers.length]),
                      ],
                      selected: _tab,
                      onChanged: (i) => setState(() => _tab = i),
                    ),
                    const Divider(height: 1),
                    Expanded(child: _list(relations)),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _list(RelationsController relations) {
    final entries = _tab == 0 ? relations.following : relations.followers;
    if (entries.isEmpty) {
      if (relations.loading) {
        return const Center(child: CircularProgressIndicator());
      }
      return StateMessage(
        text: relations.error != null
            ? '列表加载失败'
            : (_tab == 0 ? '暂无关注' : '暂无粉丝'),
        onRetry: relations.error == null ? null : _load,
      );
    }
    return ListView.separated(
      key: PageStorageKey('me.follows.$_tab'),
      itemCount: entries.length,
      separatorBuilder: (_, __) => const SizedBox(height: VexoMetrics.cardGap),
      itemBuilder: (context, i) {
        final entry = entries[i];
        final isSelf = entry.id == relations.accountId;
        final following = _tab == 0
            ? relations.isFollowing(entry.id)
            : entry.followedByMe;
        return UserRow(
          author: entry.user,
          trailing: isSelf
              ? null
              : following
              ? OutlinedButton(
                  onPressed: () => _toggle(entry.id),
                  child: Text(tr('已关注')),
                )
              : FilledButton(
                  onPressed: () => _toggle(entry.id),
                  child: Text(tr('关注')),
                ),
          onTap: () => context.push('/user/${entry.id}'),
        );
      },
    );
  }
}
