import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'chat_widgets.dart';
import 'data/chat_dto.dart';
import 'state/chat_controller.dart';

/// 会话信息：群成员/角色、置顶/静音/隐藏开关、删除会话。
/// 成员角色调整/踢人/退群等管理动作 controller 未暴露，
/// 本页只呈现事实与已有开关（TODO 管理动作接线）。
class ChatInfoPage extends ConsumerStatefulWidget {
  const ChatInfoPage({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<ChatInfoPage> createState() => _ChatInfoPageState();
}

class _ChatInfoPageState extends ConsumerState<ChatInfoPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
      final controller = ref.read(chatControllerProvider);
      if (controller.conversationById(widget.conversationId) == null) {
        controller.loadConversation(widget.conversationId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(chatControllerProvider);
    final conv = controller.conversationById(widget.conversationId);
    return Scaffold(
      appBar: AppBar(title: Text(tr('会话信息'))),
      body: PreviewGuard(
        child: conv == null
            ? const StateMessage(text: '会话未加载')
            : WideContent(
                child: ListView(
                  children: [
                    Padding(
                      padding: const EdgeInsets.all(16),
                      child: Row(
                        children: [
                          ConversationAvatar(
                            conversation: conv,
                            myId: controller.accountId,
                            size: 64,
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  conv.titleFor(controller.accountId),
                                  style: const TextStyle(
                                    fontSize: 19,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  conv.isGroup
                                      ? trf('群聊 · {0}人', [conv.memberCount ?? conv.members.length])
                                      : '端到端加密私聊',
                                  style: const TextStyle(
                                    fontSize: 13,
                                    color: VexoColors.secondary,
                                  ),
                                ),
                                if (conv.myNickname.isNotEmpty)
                                  Text(
                                    trf('我的群昵称：{0}', [conv.myNickname]),
                                    style: const TextStyle(
                                      fontSize: 13,
                                      color: VexoColors.secondary,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                    const Divider(height: 1),
                    SwitchListTile(
                      title: Text(tr('置顶')),
                      value: conv.pinned,
                      onChanged: (v) => controller.setPinned(conv.id, v),
                    ),
                    SwitchListTile(
                      title: Text(tr('静音')),
                      value: conv.muted,
                      onChanged: (v) => controller.setMuted(conv.id, v),
                    ),
                    SwitchListTile(
                      title: Text(tr('隐藏会话')),
                      value: conv.hidden,
                      onChanged: (v) => controller.setHidden(conv.id, v),
                    ),
                    const Divider(height: 1),
                    if (conv.isGroup) ...[
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
                        child: Text(
                          trf('成员 {0}', [conv.memberCount ?? conv.members.length]),
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w600,
                            color: VexoColors.secondary,
                          ),
                        ),
                      ),
                      for (final m in conv.members)
                        ListTile(
                          key: ValueKey(m.id),
                          minTileHeight: VexoMetrics.tap,
                          leading: VexoAvatar(
                            size: 40,
                            letter: m.label.isEmpty
                                ? '用'
                                : m.label.characters.first,
                            color: '#243044',
                          ),
                          title: Text(
                            m.label,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                          subtitle: m.username.isEmpty
                              ? null
                              : Text('@${m.username}'),
                          trailing: _roleLabel(m.role) == null
                              ? null
                              : Text(
                                  _roleLabel(m.role)!,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: VexoColors.secondary,
                                  ),
                                ),
                          onTap: m.id == controller.accountId
                              ? null
                              : () => context.push('/user/${m.id}'),
                        ),
                      const Divider(height: 1),
                    ] else if (conv.peerId != null)
                      ListTile(
                        minTileHeight: VexoMetrics.tap,
                        title: Text(tr('查看主页')),
                        trailing: const Icon(Icons.chevron_right),
                        onTap: () => context.push('/user/${conv.peerId}'),
                      ),
                    ListTile(
                      minTileHeight: VexoMetrics.tap,
                      title: Text(tr('删除会话'),
                        style: TextStyle(color: VexoColors.danger),
                      ),
                      onTap: () => _delete(context, controller, conv),
                    ),
                  ],
                ),
              ),
      ),
    );
  }

  String? _roleLabel(MemberRole role) => switch (role) {
    MemberRole.owner => '群主',
    MemberRole.admin => '管理员',
    MemberRole.member => '成员',
    MemberRole.unknown => null,
  };

  Future<void> _delete(
    BuildContext context,
    ChatController controller,
    Conversation conv,
  ) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('删除会话')),
        content: Text(conv.titleFor(controller.accountId)),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('取消')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('删除')),
          ),
        ],
      ),
    );
    if (ok != true || !context.mounted) return;
    final done = await controller.deleteConversation(conv.id);
    if (done && context.mounted) context.go('/chat');
  }
}
