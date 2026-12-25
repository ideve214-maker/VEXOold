import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'data/saved_dto.dart';
import 'state/saved_controller.dart';

/// 收藏列表。取消收藏乐观单条移除、失败回滚原位置（controller 语义）。
class SavedPage extends ConsumerStatefulWidget {
  const SavedPage({super.key});

  @override
  ConsumerState<SavedPage> createState() => _SavedPageState();
}

class _SavedPageState extends ConsumerState<SavedPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    await ref.read(savedControllerProvider).load();
  }

  Future<void> _unsave(SavedItem item) async {
    final ok = await ref.read(savedControllerProvider).unsave(item);
    if (!mounted || ok) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(tr('取消收藏失败'))));
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final saved = ref.watch(savedControllerProvider);
    return Scaffold(
      appBar: AppBar(title: Text(tr('收藏'))),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : WideContent(child: _body(saved)),
      ),
    );
  }

  Widget _body(SavedController saved) {
    if (saved.loading && saved.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (saved.items.isEmpty) {
      return StateMessage(
        text: saved.error == null ? '暂无收藏' : '收藏加载失败',
        onRetry: saved.error == null ? null : _load,
      );
    }
    final limit = saved.limit;
    return ListView(
      key: const PageStorageKey('me.saved'),
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Text(
            limit == null
                ? trf('共 {0} 条', [saved.count])
                : trf('共 {0} / {1} 条{2}', [saved.count, limit, saved.plan == 'vip' ? tr(' · VIP 额度') : '']),
            style: const TextStyle(fontSize: 13, color: VexoColors.secondary),
          ),
        ),
        for (final item in saved.visibleItems) ...[
          _SavedRow(item: item, onUnsave: () => _unsave(item)),
          const SizedBox(height: VexoMetrics.cardGap),
        ],
        if (saved.hasMore)
          Padding(
            padding: const EdgeInsets.all(16),
            child: OutlinedButton(
              onPressed: saved.loading
                  ? null
                  : () => ref.read(savedControllerProvider).loadMore(),
              child: Text(saved.loading ? '加载中' : '加载更多'),
            ),
          ),
      ],
    );
  }
}

class _SavedRow extends StatelessWidget {
  const _SavedRow({required this.item, required this.onUnsave});

  final SavedItem item;
  final VoidCallback onUnsave;

  String get _kindLabel => switch (item.kind) {
    'post' => '帖子',
    'message' => '消息',
    _ => item.kind,
  };

  @override
  Widget build(BuildContext context) {
    final title = item.title.isNotEmpty ? item.title : item.excerpt;
    return Material(
      color: VexoColors.surface,
      child: InkWell(
        onTap: item.isPost ? () => context.push('/post/${item.target}') : null,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _kindLabel,
                      style: const TextStyle(
                        fontSize: 12,
                        color: VexoColors.tertiary,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      title.isEmpty ? '（无标题）' : title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(fontSize: 15, height: 1.45),
                    ),
                    if (item.title.isNotEmpty && item.excerpt.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        item.excerpt,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 13,
                          color: VexoColors.secondary,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              IconButton(
                tooltip: tr('取消收藏'),
                icon: const Icon(Icons.bookmark, color: VexoColors.accent),
                onPressed: onUnsave,
              ),
            ],
          ),
        ),
      ),
    );
  }
}
