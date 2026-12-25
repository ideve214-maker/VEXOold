import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'community_widgets.dart';
import 'data/community_dto.dart';
import 'state/community_controller.dart';

/// 社区详情：社区头、成员数、加入/申请/退出、频道列表、成员列表。
/// 管理入口按权限矩阵显隐（editInfo/invite/addChannel 任一），
/// 解散仅所有者，退出不含所有者。宽屏双栏（左频道右成员）。
class CommunityDetailPage extends ConsumerStatefulWidget {
  const CommunityDetailPage({super.key, required this.communityId});

  final String communityId;

  @override
  ConsumerState<CommunityDetailPage> createState() =>
      _CommunityDetailPageState();
}

class _CommunityDetailPageState extends ConsumerState<CommunityDetailPage> {
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    setState(() => _loading = true);
    await ref
        .read(communityControllerProvider)
        .loadCommunity(widget.communityId);
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _run(Future<bool> future, String failText) async {
    final ok = await future;
    if (!mounted || ok) return;
    showFactSnack(context, failText);
  }

  Future<void> _leave(CommunityDto c) async {
    final yes = await confirmAction(
      context,
      title: '退出社区',
      body: trf('退出「{0}」后，频道消息不再显示。', [c.name]),
      confirmLabel: '退出',
    );
    if (!yes || !mounted) return;
    await _run(
      ref.read(communityControllerProvider).leaveCommunity(c.id),
      '退出失败',
    );
  }

  Future<void> _dissolve(CommunityDto c) async {
    final yes = await confirmAction(
      context,
      title: '解散社区',
      body: trf('解散「{0}」后，社区、频道与成员关系全部移除。', [c.name]),
      confirmLabel: '解散',
    );
    if (!yes || !mounted) return;
    final ok = await ref
        .read(communityControllerProvider)
        .dissolveCommunity(c.id);
    if (!mounted) return;
    if (ok) {
      context.pop();
    } else {
      showFactSnack(context, '解散失败');
    }
  }

  Future<void> _appeal(CommunityGoneInfo gone) async {
    final body = await showDialog<String>(
      context: context,
      builder: (_) => const _AppealDialog(),
    );
    if (body == null || body.trim().length < 4 || !mounted) return;
    final ok = await ref
        .read(communityControllerProvider)
        .appealCommunity(widget.communityId, body.trim());
    if (!mounted) return;
    showFactSnack(context, ok ? '申诉已提交' : '申诉提交失败');
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(communityControllerProvider);
    final community = controller.communityOf(widget.communityId);
    final gone = controller.goneOf(widget.communityId);
    return Scaffold(
      appBar: AppBar(title: Text(community?.name ?? '社区')),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : community == null
            ? _empty(gone)
            : LayoutBuilder(
                builder: (context, constraints) => constraints.maxWidth >= 960
                    ? _wide(community)
                    : _narrow(community),
              ),
      ),
    );
  }

  Widget _empty(CommunityGoneInfo? gone) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (gone != null) {
      return StateMessage(
        text: gone.userMessage,
        onRetry: gone.appealable ? () => _appeal(gone) : null,
      );
    }
    return StateMessage(text: '社区不存在或已移除', onRetry: _load);
  }

  Widget _narrow(CommunityDto c) => WideContent(
    child: ListView(
      key: PageStorageKey('community-detail-${c.id}'),
      children: [
        _header(c),
        _actions(c),
        const Divider(height: 1),
        _sectionTitle(trf('频道 {0}', [c.channels.length])),
        ..._channelTiles(c),
        const Divider(height: 1),
        _sectionTitle(trf('成员 {0}', [formatCount(c.memberCount)])),
        ..._memberTiles(c),
      ],
    ),
  );

  Widget _wide(CommunityDto c) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Expanded(
        flex: 55,
        child: ListView(
          key: PageStorageKey('community-detail-wide-${c.id}'),
          children: [
            _header(c),
            _actions(c),
            const Divider(height: 1),
            _sectionTitle(trf('频道 {0}', [c.channels.length])),
            ..._channelTiles(c),
          ],
        ),
      ),
      const VerticalDivider(width: 1),
      Expanded(
        flex: 45,
        child: ListView(
          key: PageStorageKey('community-members-${c.id}'),
          children: [
            _sectionTitle(trf('成员 {0}', [formatCount(c.memberCount)])),
            ..._memberTiles(c),
          ],
        ),
      ),
    ],
  );

  Widget _header(CommunityDto c) {
    final coverUrl = resolveMediaUrl(c.cover);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          height: 140,
          width: double.infinity,
          child: coverUrl == null
              ? const ColoredBox(color: VexoColors.surface2)
              : Image.network(
                  coverUrl,
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) =>
                      const ColoredBox(color: VexoColors.surface2),
                ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              CommunityAvatar(community: c, size: 64),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            c.name,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (c.isPrivate) ...[
                          const SizedBox(width: 6),
                          Text(tr('私密'),
                            style: TextStyle(
                              fontSize: 11,
                              color: VexoColors.tertiary,
                            ),
                          ),
                        ],
                        if (c.joined) ...[
                          const SizedBox(width: 6),
                          RoleChip(role: c.myRole),
                        ],
                      ],
                    ),
                    Text(
                      trf('{0} 名成员', [formatCount(c.memberCount)]),
                      style: const TextStyle(
                        fontSize: 13,
                        color: VexoColors.secondary,
                      ),
                    ),
                    if (c.description.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(
                        c.description,
                        style: const TextStyle(fontSize: 14, height: 1.45),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _actions(CommunityDto c) {
    final controller = ref.read(communityControllerProvider);
    final canManage =
        c.can(CommunityAction.editInfo) ||
        c.can(CommunityAction.invite) ||
        c.can(CommunityAction.addChannel);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
      child: Wrap(
        spacing: 12,
        runSpacing: 8,
        children: [
          if (!c.joined && !c.pending && !c.banned)
            FilledButton(
              onPressed: () => _run(
                c.canApply
                    ? controller.applyCommunity(c.id)
                    : controller.joinCommunity(c.id),
                c.canApply ? '申请失败' : '加入失败',
              ),
              child: Text(c.canApply ? '申请加入' : '加入社区'),
            ),
          if (c.pending) Chip(label: Text(tr('已申请，等待审核'))),
          if (c.banned)
            Chip(
              label: Text(tr('已封禁'), style: TextStyle(color: VexoColors.danger)),
            ),
          if (canManage)
            OutlinedButton.icon(
              onPressed: () => context.push('/community/${c.id}/manage'),
              icon: const Icon(Icons.settings_outlined, size: 18),
              label: Text(tr('管理')),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, VexoMetrics.tap),
              ),
            ),
          if (c.joined && c.myRole != CommunityRole.owner)
            OutlinedButton(
              onPressed: () => _leave(c),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, VexoMetrics.tap),
              ),
              child: Text(tr('退出社区')),
            ),
          if (c.can(CommunityAction.dissolve))
            OutlinedButton(
              onPressed: () => _dissolve(c),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, VexoMetrics.tap),
                foregroundColor: VexoColors.danger,
              ),
              child: Text(tr('解散社区')),
            ),
        ],
      ),
    );
  }

  Widget _sectionTitle(String text) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
    child: Text(
      text,
      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
    ),
  );

  List<Widget> _channelTiles(CommunityDto c) {
    if (c.channels.isEmpty) {
      return [
        Padding(
          padding: EdgeInsets.fromLTRB(16, 4, 16, 16),
          child: Text(tr('暂无频道'),
            style: TextStyle(fontSize: 13, color: VexoColors.secondary),
          ),
        ),
      ];
    }
    return [
      for (final channel in c.channels)
        Material(
          color: VexoColors.surface,
          child: ListTile(
            key: ValueKey('channel-${channel.id}'),
            minTileHeight: 56,
            leading: Icon(
              channel.kind == ChannelKind.announce
                  ? Icons.campaign_outlined
                  : Icons.tag,
              color: VexoColors.secondary,
            ),
            title: Text(channel.name),
            subtitle: channel.kind == ChannelKind.announce
                ? Text(tr('公告频道'))
                : null,
            trailing: const Icon(Icons.chevron_right),
            onTap: () =>
                context.push('/community/${c.id}/channel/${channel.id}'),
          ),
        ),
    ];
  }

  List<Widget> _memberTiles(CommunityDto c) {
    if (c.members.isEmpty) {
      return [
        Padding(
          padding: EdgeInsets.fromLTRB(16, 4, 16, 16),
          child: Text(tr('成员列表未加载'),
            style: TextStyle(fontSize: 13, color: VexoColors.secondary),
          ),
        ),
      ];
    }
    return [
      for (final member in c.members)
        UserRow(
          key: ValueKey('member-${member.userId}'),
          author: member.user,
          trailing: RoleChip(role: member.role),
          onTap: () => context.push('/user/${member.userId}'),
        ),
    ];
  }
}

class _AppealDialog extends StatefulWidget {
  const _AppealDialog();

  @override
  State<_AppealDialog> createState() => _AppealDialogState();
}

class _AppealDialogState extends State<_AppealDialog> {
  final _body = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _body.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(tr('提交申诉')),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextField(
          controller: _body,
          maxLines: 4,
          decoration: InputDecoration(labelText: tr('申诉内容')),
        ),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(_error!, style: const TextStyle(color: VexoColors.danger)),
        ],
      ],
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(
        onPressed: () {
          if (_body.text.trim().length < 4) {
            setState(() => _error = '申诉内容至少 4 字');
            return;
          }
          Navigator.of(context).pop(_body.text);
        },
        child: Text(tr('提交')),
      ),
    ],
  );
}
