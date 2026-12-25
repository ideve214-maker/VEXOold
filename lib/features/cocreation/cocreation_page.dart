import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../auth/session.dart';
import '../community/community_widgets.dart';
import '../profile/profile_widgets.dart';
import 'cocreation_widgets.dart';
import 'data/cocreation_dto.dart';
import 'state/cocreation_controller.dart';

/// 共创：技能交换/共创项目两档，分类与状态筛选，发布入口。
/// 预览模式零假数据零请求；筛选切换重拉对应档，列表单条更新不回顶部。
class CocreationPage extends ConsumerStatefulWidget {
  const CocreationPage({super.key});

  @override
  ConsumerState<CocreationPage> createState() => _CocreationPageState();
}

class _CocreationPageState extends ConsumerState<CocreationPage> {
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  bool get _signedIn =>
      ref.read(sessionProvider).phase == SessionPhase.signedIn;

  Future<void> _load() async {
    if (!_signedIn) return;
    final controller = ref.read(cocreationControllerProvider);
    await Future.wait([controller.loadExchange(), controller.loadProjects()]);
  }

  Future<void> _setCategory(ExchangeCategory? category) async {
    if (!_signedIn) return;
    final controller = ref.read(cocreationControllerProvider);
    await controller.loadExchange(
      filter: category == null
          ? controller.exchangeFilter.copyWith(clearCategory: true)
          : controller.exchangeFilter.copyWith(category: category),
    );
  }

  Future<void> _search(String query) async {
    if (!_signedIn) return;
    final controller = ref.read(cocreationControllerProvider);
    if (_tab == 0) {
      await controller.loadExchange(
        filter: controller.exchangeFilter.copyWith(query: query.trim()),
      );
    } else {
      await controller.loadProjects(
        filter: controller.projectFilter.copyWith(query: query.trim()),
      );
    }
  }

  Future<void> _setMine(bool mine) async {
    if (!_signedIn) return;
    final controller = ref.read(cocreationControllerProvider);
    if (_tab == 0) {
      await controller.loadExchange(
        filter: controller.exchangeFilter.copyWith(mine: mine),
      );
    } else {
      await controller.loadProjects(
        filter: controller.projectFilter.copyWith(
          mine: mine,
          clearStatus: mine,
        ),
      );
    }
  }

  Widget _matchBox(CocreationController controller) {
    final match = controller.match!;
    final String text;
    if (match.need == 'post') {
      text = '先发布你的技能交换，才能为你匹配。';
    } else if (match.items.isEmpty) {
      text = '暂时没有匹配的技能交换。';
    } else {
      text =
          '${trf('为你找到 {0} 条匹配', [match.items.length])}'
          '${match.isRuleFallback ? tr('（关键词匹配）') : ''}：'
          '${match.items.map((i) => i.post.offers).where((o) => o.isNotEmpty).take(3).join('、')}';
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
      child: Text(text),
    );
  }

  Future<void> _setProjectStatus(ProjectStatus? status) async {
    if (!_signedIn) return;
    final controller = ref.read(cocreationControllerProvider);
    await controller.loadProjects(
      filter: status == null
          ? controller.projectFilter.copyWith(clearStatus: true)
          : controller.projectFilter.copyWith(status: status),
    );
  }

  @override
  Widget build(BuildContext context) {
    ref.listen(sessionProvider.select((s) => s.phase), (prev, next) {
      if (next == SessionPhase.signedIn && prev != SessionPhase.signedIn) {
        _load();
      }
    });
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(cocreationControllerProvider);
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('共创')),
        actions: [
          if (phase != SessionPhase.preview)
            IconButton(
              tooltip: _tab == 0 ? '发布技能交换' : '发起项目',
              icon: const Icon(Icons.add),
              onPressed: () => context.push(
                _tab == 0 ? '/co/exchange/edit' : '/co/project/edit',
              ),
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
                    SegmentBar(
                      labels: [
                        trf('技能交换 {0}', [controller.exchangePosts.length]),
                        trf('共创项目 {0}', [controller.projects.length]),
                      ],
                      selected: _tab,
                      onChanged: (i) => setState(() => _tab = i),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                      child: Text(
                        _tab == 0
                            ? '用你擅长的，交换你想学的'
                            : '让想法，变成共同完成的事',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
                      child: TextField(
                        decoration: InputDecoration(
                          hintText: _tab == 0
                              ? '搜索技能，例如 吉他、Python'
                              : '搜索项目、技能',
                          prefixIcon: const Icon(Icons.search),
                          isDense: true,
                        ),
                        textInputAction: TextInputAction.search,
                        onSubmitted: _search,
                      ),
                    ),
                    const Divider(height: 1),
                    if (_tab == 0)
                      FilterChips<ExchangeCategory>(
                        options: [
                          (null, '全部'),
                          for (final c in ExchangeCategory.values)
                            if (c != ExchangeCategory.unknown) (c, c.label),
                        ],
                        selected: controller.exchangeFilter.category,
                        onChanged: _setCategory,
                      )
                    else
                      FilterChips<ProjectStatus>(
                        options: const [
                          (null, '全部'),
                          (ProjectStatus.recruiting, '招募中'),
                          (ProjectStatus.active, '进行中'),
                          (ProjectStatus.completed, '已完成'),
                        ],
                        selected: controller.projectFilter.status,
                        onChanged: _setProjectStatus,
                      ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Row(
                        children: [
                          FilterChip(
                            label: Text(_tab == 0 ? '我发布的' : '我参与的'),
                            selected: _tab == 0
                                ? controller.exchangeFilter.mine
                                : controller.projectFilter.mine,
                            onSelected: _setMine,
                          ),
                          if (_tab == 0) ...[
                            const SizedBox(width: 8),
                            ActionChip(
                              avatar: const Icon(Icons.auto_awesome, size: 16),
                              label: Text(
                                controller.matchBusy ? '匹配中…' : '为我匹配',
                              ),
                              onPressed: controller.matchBusy
                                  ? null
                                  : () => controller.loadMatch(),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (_tab == 0 && controller.match != null)
                      _matchBox(controller),
                    const Divider(height: 1),
                    Expanded(
                      child: _tab == 0
                          ? _exchangeList(controller)
                          : _projectList(controller),
                    ),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _exchangeList(CocreationController controller) {
    final items = controller.exchangePosts;
    if (controller.loading && items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (items.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            const SizedBox(height: 120),
            StateMessage(
              text: controller.error != null
                  ? '加载失败，下拉重试'
                  : '还没有人发布，来做第一个吧',
              onRetry: _load,
            ),
            Center(
              child: FilledButton(
                onPressed: () => context.push('/co/exchange/edit'),
                child: Text(tr('发布技能交换')),
              ),
            ),
          ],
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        key: const PageStorageKey('co-exchange'),
        itemCount: items.length,
        separatorBuilder: (_, __) => const Divider(height: 1),
        itemBuilder: (context, i) {
          final x = items[i];
          return ExchangeCard(
            key: ValueKey('exchange-${x.id}'),
            post: x,
            onTap: () => context.push('/co/exchange/${x.id}'),
          );
        },
      ),
    );
  }

  Widget _projectList(CocreationController controller) {
    final items = controller.projects;
    if (controller.loading && items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (items.isEmpty) {
      return RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            const SizedBox(height: 120),
            StateMessage(
              text: controller.error != null
                  ? '加载失败，下拉重试'
                  : '还没有项目，发起一个吧',
              onRetry: _load,
            ),
            Center(
              child: FilledButton(
                onPressed: () => context.push('/co/project/edit'),
                child: Text(tr('发起项目')),
              ),
            ),
          ],
        ),
      );
    }
    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.separated(
        key: const PageStorageKey('co-projects'),
        itemCount: items.length,
        separatorBuilder: (_, __) => const Divider(height: 1),
        itemBuilder: (context, i) {
          final p = items[i];
          return ProjectCard(
            key: ValueKey('project-${p.id}'),
            project: p,
            onTap: () => context.push('/co/project/${p.id}'),
          );
        },
      ),
    );
  }
}

/// 咨询结果提示（详情页共用）：只建会话，直达会话页；
/// 预填草稿经 extra 本地传递进输入框，不发送、不进 URL。
Future<void> consultAndGoChat(
  BuildContext context,
  WidgetRef ref,
  String exchangeId,
) async {
  final result = await ref
      .read(cocreationControllerProvider)
      .consultExchange(exchangeId);
  if (!context.mounted) return;
  if (result == null) {
    showFactSnack(context, '咨询失败');
    return;
  }
  final conversationId = result.conversationId;
  if (conversationId != null && conversationId.isNotEmpty) {
    context.push('/chat/$conversationId', extra: result.draft);
  } else {
    context.go('/chat');
  }
}
