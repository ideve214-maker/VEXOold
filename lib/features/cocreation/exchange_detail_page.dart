import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../community/community_widgets.dart';
import '../profile/profile_widgets.dart';
import 'cocreation_page.dart';
import 'cocreation_widgets.dart';
import 'state/cocreation_controller.dart';

/// 技能交换详情：分类、我会、我想要、补充说明、作者。
/// 他人开放帖显示咨询（只建会话跳聊天）；自己的帖显示编辑/关闭/重开。
class ExchangeDetailPage extends ConsumerWidget {
  const ExchangeDetailPage({super.key, required this.exchangeId});

  final String exchangeId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(cocreationControllerProvider);
    final post = controller.exchangeOf(exchangeId);
    return Scaffold(
      appBar: AppBar(title: Text(tr('技能交换'))),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : post == null
            ? const StateMessage(text: '技能交换不存在或未加载')
            : WideContent(
                child: ListView(
                  key: PageStorageKey('exchange-detail-$exchangeId'),
                  padding: const EdgeInsets.all(16),
                  children: [
                    AuthorLine(
                      author: post.author,
                      trailing: Wrap(
                        spacing: 6,
                        children: [
                          FactChip(label: post.category.label),
                          if (!post.isOpen) const FactChip(label: '已关闭'),
                          if (post.mine) const FactChip(label: '我的'),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    _section('我会', post.offers),
                    _section('我想要', post.wants),
                    if (post.note != null && post.note!.isNotEmpty)
                      _section('补充说明', post.note!),
                    const SizedBox(height: 12),
                    if (post.canConsult)
                      FilledButton(
                        onPressed: () =>
                            consultAndGoChat(context, ref, post.id),
                        child: Text(tr('咨询')),
                      ),
                    if (post.mine) ...[
                      OutlinedButton(
                        onPressed: () =>
                            context.push('/co/exchange/edit?id=${post.id}'),
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size(0, VexoMetrics.tap),
                        ),
                        child: Text(tr('编辑')),
                      ),
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: () async {
                          final ok = post.isOpen
                              ? await controller.closeExchange(post.id)
                              : await controller.reopenExchange(post.id);
                          if (!context.mounted || ok) return;
                          showFactSnack(context, post.isOpen ? '关闭失败' : '重开失败');
                        },
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size(0, VexoMetrics.tap),
                        ),
                        child: Text(post.isOpen ? '关闭交换' : '重新开放'),
                      ),
                    ],
                  ],
                ),
              ),
      ),
    );
  }

  Widget _section(String title, String body) => Padding(
    padding: const EdgeInsets.only(bottom: 16),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: const TextStyle(
            fontSize: 13,
            color: VexoColors.tertiary,
            fontWeight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 6),
        Text(body, style: const TextStyle(fontSize: 16, height: 1.5)),
      ],
    ),
  );
}
