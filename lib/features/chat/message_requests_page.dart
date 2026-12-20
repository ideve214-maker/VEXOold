import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'chat_widgets.dart';
import 'state/chat_controller.dart';

/// 消息请求：接受/拒绝/拉黑。正文只显示密文占位事实文本，
/// 私聊明文不呈现（密文契约阻断项，见数据层 TODO）。
class MessageRequestsPage extends ConsumerStatefulWidget {
  const MessageRequestsPage({super.key});

  @override
  ConsumerState<MessageRequestsPage> createState() =>
      _MessageRequestsPageState();
}

class _MessageRequestsPageState extends ConsumerState<MessageRequestsPage> {
  final Set<String> _busy = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
      ref.read(chatControllerProvider).loadRequests();
    });
  }

  Future<void> _act(String id, String action) async {
    if (_busy.contains(id)) return;
    setState(() => _busy.add(id));
    try {
      final conv = await ref
          .read(chatControllerProvider)
          .actRequest(id, action);
      if (!mounted) return;
      if (action == 'accept' && conv != null) {
        context.push('/chat/${conv.id}');
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('操作失败')));
      }
    } finally {
      if (mounted) setState(() => _busy.remove(id));
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(chatControllerProvider);
    final requests = controller.requests;
    return Scaffold(
      appBar: AppBar(title: const Text('消息请求')),
      body: PreviewGuard(
        child: WideContent(
          child: requests.isEmpty
              ? StateMessage(
                  text: controller.error == null ? '暂无消息请求' : '加载失败',
                  onRetry: controller.error == null
                      ? null
                      : controller.loadRequests,
                )
              : ListView.separated(
                  itemCount: requests.length,
                  separatorBuilder: (_, __) => const Divider(height: 1),
                  itemBuilder: (context, i) {
                    final r = requests[i];
                    final name = r.senderName.isNotEmpty
                        ? r.senderName
                        : r.senderId;
                    final busy = _busy.contains(r.id);
                    return Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 10,
                      ),
                      child: Row(
                        children: [
                          VexoAvatar(
                            size: 48,
                            letter: name.isEmpty ? '用' : name.characters.first,
                            color: '#243044',
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  name,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w600,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                const Text(
                                  '加密消息请求',
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: VexoColors.secondary,
                                  ),
                                ),
                                Text(
                                  formatChatTime(r.createdAt),
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: VexoColors.tertiary,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          TextButton(
                            onPressed: busy ? null : () => _act(r.id, 'block'),
                            child: const Text(
                              '拉黑',
                              style: TextStyle(color: VexoColors.danger),
                            ),
                          ),
                          TextButton(
                            onPressed: busy ? null : () => _act(r.id, 'delete'),
                            child: const Text('拒绝'),
                          ),
                          FilledButton(
                            onPressed: busy ? null : () => _act(r.id, 'accept'),
                            child: const Text('接受'),
                          ),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ),
    );
  }
}
