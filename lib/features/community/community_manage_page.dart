import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'community_widgets.dart';
import 'data/community_dto.dart';
import 'state/community_controller.dart';

/// 社区管理：编辑资料、邀请码生成/撤销、成员角色调整/移出、频道增删改。
/// 权限不足的操作整段不显示（editInfo/invite/addChannel/editChannel/
/// delChannel/kick/setMod/setAdmin 按权限矩阵逐项判定）。
class CommunityManagePage extends ConsumerStatefulWidget {
  const CommunityManagePage({super.key, required this.communityId});

  final String communityId;

  @override
  ConsumerState<CommunityManagePage> createState() =>
      _CommunityManagePageState();
}

class _CommunityManagePageState extends ConsumerState<CommunityManagePage> {
  final _name = TextEditingController();
  final _description = TextEditingController();
  bool _seeded = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _name.dispose();
    _description.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    final controller = ref.read(communityControllerProvider);
    await controller.loadCommunity(widget.communityId);
    final community = controller.communityOf(widget.communityId);
    if (community != null && community.can(CommunityAction.invite)) {
      await controller.loadInvites(widget.communityId);
    }
    if (mounted) _seed(community);
  }

  void _seed(CommunityDto? community) {
    if (_seeded || community == null) return;
    _seeded = true;
    _name.text = community.name;
    _description.text = community.description;
  }

  Future<void> _run(Future<bool> future, String failText) async {
    final ok = await future;
    if (!mounted || ok) return;
    showFactSnack(context, failText);
  }

  Future<void> _saveInfo(CommunityDto c) async {
    final input = EditCommunityInput(
      name: _name.text,
      description: _description.text,
    );
    final error = input.validate();
    if (error != null) {
      showFactSnack(context, error);
      return;
    }
    final ok = await ref
        .read(communityControllerProvider)
        .editCommunity(c.id, input);
    if (!mounted) return;
    showFactSnack(context, ok ? '已保存' : '保存失败');
  }

  Future<void> _createInvite(CommunityDto c) async {
    final invite = await ref
        .read(communityControllerProvider)
        .createInvite(c.id);
    if (!mounted) return;
    showFactSnack(context, invite != null ? '邀请码已生成' : '生成失败');
  }

  Future<void> _createChannel(CommunityDto c) async {
    final input = await showDialog<CreateChannelInput>(
      context: context,
      builder: (_) => const _CreateChannelDialog(),
    );
    if (input == null || !mounted) return;
    await _run(
      ref.read(communityControllerProvider).createChannel(c.id, input),
      '创建频道失败',
    );
  }

  Future<void> _renameChannel(CommunityDto c, ChannelDto channel) async {
    final name = await showDialog<String>(
      context: context,
      builder: (_) => _TextInputDialog(title: '频道改名', initial: channel.name),
    );
    if (name == null || name.trim().isEmpty || !mounted) return;
    await _run(
      ref
          .read(communityControllerProvider)
          .renameChannel(c.id, channel.id, name.trim()),
      '改名失败',
    );
  }

  Future<void> _deleteChannel(CommunityDto c, ChannelDto channel) async {
    final yes = await confirmAction(
      context,
      title: '删除频道',
      body: trf('删除「{0}」后，频道消息全部移除。', [channel.name]),
      confirmLabel: '删除',
    );
    if (!yes || !mounted) return;
    await _run(
      ref.read(communityControllerProvider).deleteChannel(c.id, channel.id),
      '删除频道失败',
    );
  }

  Future<void> _setRole(
    CommunityDto c,
    CommunityMemberDto member,
    CommunityRole role,
  ) async {
    await _run(
      ref
          .read(communityControllerProvider)
          .setMemberRole(c.id, member.userId, role),
      '角色调整失败',
    );
  }

  Future<void> _kick(CommunityDto c, CommunityMemberDto member) async {
    final yes = await confirmAction(
      context,
      title: '移出成员',
      body: trf('将「{0}」移出社区。', [member.user.displayLabel]),
      confirmLabel: '移出',
    );
    if (!yes || !mounted) return;
    await _run(
      ref.read(communityControllerProvider).kickMember(c.id, member.userId),
      '移出失败',
    );
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(communityControllerProvider);
    final community = controller.communityOf(widget.communityId);
    if (community != null) _seed(community);
    return Scaffold(
      appBar: AppBar(title: Text(tr('社区管理'))),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : community == null
            ? StateMessage(text: '社区不存在或未加载', onRetry: _load)
            : WideContent(child: _body(controller, community)),
      ),
    );
  }

  Widget _body(CommunityController controller, CommunityDto c) {
    final canEdit = c.can(CommunityAction.editInfo);
    final canInvite = c.can(CommunityAction.invite);
    final canAddChannel = c.can(CommunityAction.addChannel);
    final canEditChannel = c.can(CommunityAction.editChannel);
    final canDeleteChannel = c.can(CommunityAction.delChannel);
    final canManageMembers = c.members.any(
      (m) => canManageMember(c.myRole, m.role),
    );
    if (!canEdit &&
        !canInvite &&
        !canAddChannel &&
        !canEditChannel &&
        !canDeleteChannel &&
        !canManageMembers) {
      return const StateMessage(text: '当前角色没有管理权限');
    }
    return ListView(
      key: PageStorageKey('community-manage-${c.id}'),
      padding: const EdgeInsets.only(bottom: 24),
      children: [
        if (canEdit) ...[
          _title('社区资料'),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: _name,
                  maxLength: 20,
                  decoration: InputDecoration(labelText: tr('名称')),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _description,
                  maxLength: 80,
                  maxLines: 2,
                  decoration: InputDecoration(labelText: tr('简介')),
                ),
                const SizedBox(height: 12),
                FilledButton(
                  onPressed: () => _saveInfo(c),
                  child: Text(tr('保存')),
                ),
              ],
            ),
          ),
        ],
        if (canInvite) ...[
          _title('邀请码'),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: FilledButton.icon(
              onPressed: () => _createInvite(c),
              icon: const Icon(Icons.add, size: 18),
              label: Text(tr('生成邀请码')),
            ),
          ),
          for (final invite in controller.invitesOf(c.id))
            _inviteTile(c, invite),
        ],
        if (canAddChannel || canEditChannel || canDeleteChannel) ...[
          _title('频道'),
          if (canAddChannel)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: FilledButton.icon(
                onPressed: () => _createChannel(c),
                icon: const Icon(Icons.add, size: 18),
                label: Text(tr('创建频道')),
              ),
            ),
          for (final channel in c.channels)
            ListTile(
              key: ValueKey('manage-channel-${channel.id}'),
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
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (canEditChannel)
                    IconButton(
                      tooltip: tr('改名'),
                      icon: const Icon(Icons.edit_outlined),
                      onPressed: () => _renameChannel(c, channel),
                    ),
                  if (canDeleteChannel)
                    IconButton(
                      tooltip: tr('删除频道'),
                      icon: const Icon(Icons.delete_outline),
                      onPressed: () => _deleteChannel(c, channel),
                    ),
                ],
              ),
            ),
        ],
        if (canManageMembers) ...[
          _title('成员角色'),
          for (final member in c.members) _memberTile(c, member),
        ],
      ],
    );
  }

  Widget _title(String text) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 20, 16, 10),
    child: Text(
      text,
      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
    ),
  );

  Widget _inviteTile(CommunityDto c, CommunityInviteDto invite) {
    final status = invite.revoked
        ? '已撤销'
        : invite.exhausted
        ? '已用完'
        : trf('已用 {0}{1} 次', [invite.uses, invite.maxUses == null ? '' : '/${invite.maxUses}']);
    return ListTile(
      key: ValueKey('invite-${invite.id}'),
      minTileHeight: 56,
      title: Text(invite.code),
      subtitle: Text(status),
      trailing: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          IconButton(
            tooltip: tr('复制邀请码'),
            icon: const Icon(Icons.copy_outlined),
            onPressed: () async {
              await Clipboard.setData(ClipboardData(text: invite.code));
              if (mounted) showFactSnack(context, '邀请码已复制');
            },
          ),
          if (!invite.revoked)
            TextButton(
              onPressed: () => _run(
                ref
                    .read(communityControllerProvider)
                    .revokeInvite(c.id, invite.id),
                '撤销失败',
              ),
              child: Text(tr('撤销')),
            ),
        ],
      ),
    );
  }

  Widget _memberTile(CommunityDto c, CommunityMemberDto member) {
    final assignable = assignableRoles(c.myRole, member.role);
    final canKick =
        c.can(CommunityAction.kick) && canManageMember(c.myRole, member.role);
    return UserRow(
      key: ValueKey('manage-member-${member.userId}'),
      author: member.user,
      subtitle: member.role.label,
      onTap: () => context.push('/user/${member.userId}'),
      trailing: (assignable.isEmpty && !canKick)
          ? RoleChip(role: member.role)
          : PopupMenuButton<String>(
              tooltip: tr('成员操作'),
              icon: const Icon(Icons.more_horiz),
              onSelected: (value) {
                if (value == 'kick') {
                  _kick(c, member);
                } else {
                  final role = CommunityRole.values.firstWhere(
                    (r) => r.name == value,
                  );
                  _setRole(c, member, role);
                }
              },
              itemBuilder: (_) => [
                for (final role in assignable)
                  PopupMenuItem(
                    value: role.name,
                    child: Text(trf('设为{0}', [tr(role.label)])),
                  ),
                if (canKick)
                  PopupMenuItem(value: 'kick', child: Text(tr('移出社区'))),
              ],
            ),
    );
  }
}

class _CreateChannelDialog extends StatefulWidget {
  const _CreateChannelDialog();

  @override
  State<_CreateChannelDialog> createState() => _CreateChannelDialogState();
}

class _CreateChannelDialogState extends State<_CreateChannelDialog> {
  final _name = TextEditingController();
  ChannelKind _kind = ChannelKind.text;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(tr('创建频道')),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextField(
          controller: _name,
          maxLength: 20,
          decoration: InputDecoration(labelText: tr('频道名')),
        ),
        SizedBox(height: 12),
        SegmentedButton<ChannelKind>(
          segments: [
            ButtonSegment(value: ChannelKind.text, label: Text(tr('文字频道'))),
            ButtonSegment(value: ChannelKind.announce, label: Text(tr('公告频道'))),
          ],
          selected: {_kind},
          onSelectionChanged: (v) => setState(() => _kind = v.first),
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
          final input = CreateChannelInput(name: _name.text, kind: _kind);
          final error = input.validate();
          if (error != null) {
            setState(() => _error = error);
            return;
          }
          Navigator.of(context).pop(input);
        },
        child: Text(tr('创建')),
      ),
    ],
  );
}

class _TextInputDialog extends StatefulWidget {
  const _TextInputDialog({required this.title, required this.initial});

  final String title;
  final String initial;

  @override
  State<_TextInputDialog> createState() => _TextInputDialogState();
}

class _TextInputDialogState extends State<_TextInputDialog> {
  late final _text = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _text,
      autofocus: true,
      maxLength: 20,
      decoration: InputDecoration(labelText: tr('名称')),
      onSubmitted: (v) => Navigator.of(context).pop(v),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(
        onPressed: () => Navigator.of(context).pop(_text.text),
        child: Text(tr('保存')),
      ),
    ],
  );
}
