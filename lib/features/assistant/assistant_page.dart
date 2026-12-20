import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../chat/chat_widgets.dart';
import '../profile/profile_widgets.dart';
import 'state/assistant_controller.dart';

/// AI 助手：问答、历史、常见问题。失败保留问题（controller 语义）。
class AssistantPage extends ConsumerStatefulWidget {
  const AssistantPage({super.key});

  @override
  ConsumerState<AssistantPage> createState() => _AssistantPageState();
}

class _AssistantPageState extends ConsumerState<AssistantPage> {
  final _input = TextEditingController();
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
      ref.read(assistantControllerProvider).loadFaq();
    });
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _ask([String? preset]) async {
    final question = (preset ?? _input.text).trim();
    if (question.isEmpty) return;
    _input.clear();
    await ref.read(assistantControllerProvider).ask(question);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(assistantControllerProvider);
    return Scaffold(
      appBar: AppBar(
        title: const Text('AI 助手'),
        actions: [
          if (controller.messages.isNotEmpty)
            TextButton(onPressed: controller.clear, child: const Text('清空')),
        ],
      ),
      body: PreviewGuard(
        child: WideContent(
          child: Column(
            children: [
              Expanded(
                child: controller.messages.isEmpty
                    ? ListView(
                        padding: const EdgeInsets.all(16),
                        children: [
                          if (controller.faq.isEmpty)
                            const StateMessage(text: '暂无常见问题')
                          else ...[
                            const Text(
                              '常见问题',
                              style: TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            const SizedBox(height: 8),
                            for (final item in controller.faq)
                              ListTile(
                                minTileHeight: VexoMetrics.tap,
                                contentPadding: EdgeInsets.zero,
                                title: Text(item.question),
                                trailing: const Icon(Icons.chevron_right),
                                onTap: controller.busy
                                    ? null
                                    : () => _ask(item.question),
                              ),
                          ],
                        ],
                      )
                    : ListView.builder(
                        controller: _scroll,
                        padding: const EdgeInsets.all(16),
                        itemCount: controller.messages.length,
                        itemBuilder: (context, i) {
                          final m = controller.messages[i];
                          return Align(
                            alignment: m.isUser
                                ? Alignment.centerRight
                                : Alignment.centerLeft,
                            child: Container(
                              constraints: const BoxConstraints(maxWidth: 560),
                              margin: const EdgeInsets.symmetric(vertical: 4),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 8,
                              ),
                              decoration: BoxDecoration(
                                color: m.isUser
                                    ? VexoColors.accent
                                    : VexoColors.surface2,
                                borderRadius: BorderRadius.circular(16),
                              ),
                              child: Text(
                                m.text,
                                style: TextStyle(
                                  color: m.isUser
                                      ? VexoColors.onAccent
                                      : VexoColors.text,
                                  fontSize: 15,
                                  height: 1.45,
                                ),
                              ),
                            ),
                          );
                        },
                      ),
              ),
              if (controller.busy)
                const Padding(
                  padding: EdgeInsets.symmetric(vertical: 6),
                  child: Text(
                    '正在回答',
                    style: TextStyle(color: VexoColors.secondary),
                  ),
                ),
              SafeArea(
                top: false,
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _input,
                          enabled: !controller.busy,
                          minLines: 1,
                          maxLines: 4,
                          maxLength: 300,
                          decoration: const InputDecoration(
                            hintText: '输入问题',
                            counterText: '',
                          ),
                          onSubmitted: (_) => _ask(),
                        ),
                      ),
                      const SizedBox(width: 8),
                      FilledButton(
                        onPressed: controller.busy ? null : () => _ask(),
                        child: const Text('发送'),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
