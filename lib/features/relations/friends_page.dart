import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../feed/data/post_dto.dart';
import '../profile/profile_widgets.dart';
import 'data/relations_dto.dart';
import 'state/relations_controller.dart';

/// 好友：列表 + 申请处理（收到/发出）。服务器确认后单条迁移，
/// 其余条目顺序不变（点击不回顶部）。
class FriendsPage extends ConsumerStatefulWidget {
  const FriendsPage({super.key});

  @override
  ConsumerState<FriendsPage> createState() => _FriendsPageState();
}

class _FriendsPageState extends ConsumerState<FriendsPage> {
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    await ref.read(relationsControllerProvider).loadFriends();
  }

  Future<void> _action(FriendAction action, String userId) async {
    final ok = await ref
        .read(relationsControllerProvider)
        .friendAction(action, userId);
    if (!mounted || ok) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(tr('操作失败'))));
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final relations = ref.watch(relationsControllerProvider);
    final requestCount = relations.incoming.length + relations.outgoing.length;
    return Scaffold(
      appBar: AppBar(title: Text(tr('好友'))),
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
                        trf('好友 {0}', [relations.friends.length]),
                        trf('申请 {0}', [requestCount]),
                      ],
                      selected: _tab,
                      onChanged: (i) => setState(() => _tab = i),
                    ),
                    const Divider(height: 1),
                    Expanded(
                      child:
                          relations.loading &&
                              relations.friends.isEmpty &&
                              requestCount == 0
                          ? const Center(child: CircularProgressIndicator())
                          : _tab == 0
                          ? _friendsList(relations)
                          : _requestsList(relations),
                    ),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _row(FriendEntry entry, Widget trailing) {
    final author =
        entry.user ??
        AuthorDto(id: entry.userId, displayName: entry.displayLabel);
    final mutual = entry.mutualFriends;
    return UserRow(
      author: author,
      subtitle: mutual != null && mutual > 0 ? trf('共同好友 {0}', [mutual]) : null,
      trailing: trailing,
      onTap: () => context.push('/user/${entry.userId}'),
    );
  }

  Widget _friendsList(RelationsController relations) {
    if (relations.friends.isEmpty) {
      return StateMessage(
        text: relations.error == null ? '暂无好友' : '好友加载失败',
        onRetry: relations.error == null ? null : _load,
      );
    }
    return ListView.separated(
      key: const PageStorageKey('me.friends'),
      itemCount: relations.friends.length,
      separatorBuilder: (_, __) => const SizedBox(height: VexoMetrics.cardGap),
      itemBuilder: (context, i) {
        final entry = relations.friends[i];
        return _row(
          entry,
          PopupMenuButton<String>(
            tooltip: tr('更多'),
            onSelected: (value) {
              if (value == 'remove') {
                _action(FriendAction.remove, entry.userId);
              }
            },
            itemBuilder: (_) => [
              PopupMenuItem(value: 'remove', child: Text(tr('删除好友'))),
            ],
          ),
        );
      },
    );
  }

  Widget _requestsList(RelationsController relations) {
    if (relations.incoming.isEmpty && relations.outgoing.isEmpty) {
      return const StateMessage(text: '暂无好友申请');
    }
    return ListView(
      key: const PageStorageKey('me.friendRequests'),
      children: [
        if (relations.incoming.isNotEmpty) ...[
          const _SectionTitle('收到的申请'),
          for (final entry in relations.incoming) ...[
            _row(
              entry,
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  OutlinedButton(
                    onPressed: () =>
                        _action(FriendAction.decline, entry.userId),
                    child: Text(tr('拒绝')),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: () => _action(FriendAction.accept, entry.userId),
                    child: Text(tr('接受')),
                  ),
                ],
              ),
            ),
            const SizedBox(height: VexoMetrics.cardGap),
          ],
        ],
        if (relations.outgoing.isNotEmpty) ...[
          const _SectionTitle('发出的申请'),
          for (final entry in relations.outgoing) ...[
            _row(
              entry,
              OutlinedButton(
                onPressed: () => _action(FriendAction.cancel, entry.userId),
                child: Text(tr('撤销')),
              ),
            ),
            const SizedBox(height: VexoMetrics.cardGap),
          ],
        ],
      ],
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
    child: Text(
      text,
      style: const TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: VexoColors.secondary,
      ),
    ),
  );
}
