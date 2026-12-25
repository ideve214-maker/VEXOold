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

/// 社区：发现/已加入两档、搜索入口、创建社区、邀请码加入。
/// 预览模式零假数据零请求；单条加入只 patch 目标行，不回顶部。
class CommunityPage extends ConsumerStatefulWidget {
  const CommunityPage({super.key});

  @override
  ConsumerState<CommunityPage> createState() => _CommunityPageState();
}

class _CommunityPageState extends ConsumerState<CommunityPage> {
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    await ref.read(communityControllerProvider).loadCommunities();
  }

  Future<void> _join(CommunityDto c) async {
    final ok = await ref.read(communityControllerProvider).joinCommunity(c.id);
    if (!mounted || ok) return;
    showFactSnack(context, '加入失败');
  }

  Future<void> _apply(CommunityDto c) async {
    final ok = await ref.read(communityControllerProvider).applyCommunity(c.id);
    if (!mounted || ok) return;
    showFactSnack(context, '申请失败');
  }

  Future<void> _create() async {
    final input = await showDialog<CreateCommunityInput>(
      context: context,
      builder: (_) => const _CreateCommunityDialog(),
    );
    if (input == null || !mounted) return;
    final ok = await ref
        .read(communityControllerProvider)
        .createCommunity(input);
    if (!mounted) return;
    showFactSnack(context, ok ? '社区已创建' : '创建失败');
  }

  Future<void> _joinByCode() async {
    final code = await showDialog<String>(
      context: context,
      builder: (_) => const _JoinCodeDialog(),
    );
    if (code == null || code.trim().isEmpty || !mounted) return;
    final ok = await ref
        .read(communityControllerProvider)
        .joinByCode(code.trim());
    if (!mounted) return;
    showFactSnack(context, ok ? '已加入社区' : '邀请码无效或已失效');
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(communityControllerProvider);
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('社区')),
        actions: [
          IconButton(
            tooltip: tr('搜索'),
            icon: const Icon(Icons.search),
            onPressed: phase == SessionPhase.preview
                ? null
                : () => context.push('/search'),
          ),
        ],
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : WideContent(
                child: Column(
                  children: [
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                      child: Row(
                        children: [
                          Expanded(
                            child: FilledButton.icon(
                              onPressed: _create,
                              icon: const Icon(Icons.add, size: 18),
                              label: Text(tr('创建社区')),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: OutlinedButton(
                              onPressed: _joinByCode,
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(0, VexoMetrics.tap),
                              ),
                              child: Text(tr('邀请码加入')),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                      child: Row(
                        children: [
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: () => context.push('/games'),
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(0, VexoMetrics.tap),
                              ),
                              icon: const Icon(
                                Icons.sports_esports_outlined,
                                size: 18,
                              ),
                              label: Text(tr('小游戏')),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed: () => context.push('/tldr'),
                              style: OutlinedButton.styleFrom(
                                minimumSize: const Size(0, VexoMetrics.tap),
                              ),
                              icon: const Icon(
                                Icons.terminal_outlined,
                                size: 18,
                              ),
                              label: Text(tr('命令速查')),
                            ),
                          ),
                        ],
                      ),
                    ),
                    SegmentBar(
                      labels: [
                        trf('发现 {0}', [controller.discoverCommunities.length]),
                        trf('已加入 {0}', [controller.joinedCommunities.length]),
                      ],
                      selected: _tab,
                      onChanged: (i) => setState(() => _tab = i),
                    ),
                    const Divider(height: 1),
                    Expanded(child: _list(controller)),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _list(CommunityController controller) {
    final items = _tab == 0
        ? controller.discoverCommunities
        : controller.joinedCommunities;
    if (controller.loading && controller.communities.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (items.isEmpty) {
      return StateMessage(
        text: controller.error != null
            ? '加载失败'
            : (_tab == 0 ? '暂无可发现的社区' : '尚未加入社区'),
        onRetry: controller.error != null ? _load : null,
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        key: PageStorageKey('community-tab-$_tab'),
        itemCount: items.length,
        separatorBuilder: (_, __) => const Divider(height: 1),
        itemBuilder: (context, i) {
          final c = items[i];
          return CommunityRow(
            key: ValueKey('community-${c.id}'),
            community: c,
            onTap: () => context.push('/community/${c.id}'),
            trailing: CommunityJoinButton(
              community: c,
              onJoin: () => _join(c),
              onApply: () => _apply(c),
            ),
          );
        },
      ),
    );
  }
}

class _CreateCommunityDialog extends StatefulWidget {
  const _CreateCommunityDialog();

  @override
  State<_CreateCommunityDialog> createState() => _CreateCommunityDialogState();
}

class _CreateCommunityDialogState extends State<_CreateCommunityDialog> {
  final _name = TextEditingController();
  final _description = TextEditingController();
  bool _private = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    _description.dispose();
    super.dispose();
  }

  void _submit() {
    final input = CreateCommunityInput(
      name: _name.text,
      description: _description.text,
      visibility: _private
          ? CommunityVisibility.private
          : CommunityVisibility.public,
    );
    final error = input.validate();
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    Navigator.of(context).pop(input);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(tr('创建社区')),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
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
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(tr('私密社区')),
            subtitle: Text(tr('加入需要申请')),
            value: _private,
            onChanged: (v) => setState(() => _private = v),
          ),
          if (_error != null)
            Text(_error!, style: const TextStyle(color: VexoColors.danger)),
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(onPressed: _submit, child: Text(tr('创建'))),
    ],
  );
}

class _JoinCodeDialog extends StatefulWidget {
  const _JoinCodeDialog();

  @override
  State<_JoinCodeDialog> createState() => _JoinCodeDialogState();
}

class _JoinCodeDialogState extends State<_JoinCodeDialog> {
  final _code = TextEditingController();

  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(tr('邀请码加入')),
    content: TextField(
      controller: _code,
      autofocus: true,
      decoration: InputDecoration(labelText: tr('邀请码')),
      onSubmitted: (v) => Navigator.of(context).pop(v),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(
        onPressed: () => Navigator.of(context).pop(_code.text),
        child: Text(tr('加入')),
      ),
    ],
  );
}
