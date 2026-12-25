import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'chat_detail_page.dart';
import 'chat_widgets.dart';
import 'data/chat_dto.dart';
import 'state/chat_controller.dart';

/// 聊天入口（五入口之一）：会话列表、消息请求入口、搜索入口。
/// 宽屏（≥960dp）左列表右对话双栏；窄屏点开进详情页。
/// 置顶/未读角标/静音/隐藏由 controller 状态驱动，单条更新不回顶部。
class ChatPage extends ConsumerStatefulWidget {
  const ChatPage({super.key});

  @override
  ConsumerState<ChatPage> createState() => _ChatPageState();
}

class _ChatPageState extends ConsumerState<ChatPage> {
  String? _selectedId;
  bool _showHidden = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
      final controller = ref.read(chatControllerProvider);
      controller.loadConversations();
      controller.loadRequests();
    });
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(chatControllerProvider);
    final wide = MediaQuery.sizeOf(context).width >= 960;
    final list = _ConversationList(
      controller: controller,
      showHidden: _showHidden,
      selectedId: wide ? _selectedId : null,
      onToggleHidden: () => setState(() => _showHidden = !_showHidden),
      onOpen: (conv) {
        if (wide) {
          setState(() => _selectedId = conv.id);
        } else {
          context.push('/chat/${conv.id}');
        }
      },
    );
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('聊天')),
        actions: [
          IconButton(
            icon: const Icon(Icons.search),
            tooltip: tr('搜索'),
            onPressed: () => context.push('/search'),
          ),
        ],
      ),
      body: isPreview(ref)
          ? ListView(
              children: [
                ListTile(
                  minTileHeight: VexoMetrics.tap,
                  leading: CircleAvatar(
                    backgroundColor: VexoColors.surface3,
                    child: Icon(
                      Icons.person_add_alt,
                      color: VexoColors.secondary,
                    ),
                  ),
                  title: Text(tr('消息请求')),
                ),
                const Divider(height: 1),
                const Padding(
                  padding: EdgeInsets.all(32),
                  child: StateMessage(text: '预览模式'),
                ),
              ],
            )
          : wide
          ? Row(
              children: [
                SizedBox(width: 360, child: list),
                const VerticalDivider(width: 1),
                Expanded(
                  child: _selectedId == null
                      ? const StateMessage(text: '未选择会话')
                      : ChatDetailView(
                          key: ValueKey(_selectedId),
                          conversationId: _selectedId!,
                          embedded: true,
                        ),
                ),
              ],
            )
          : list,
    );
  }
}

class _ConversationList extends StatelessWidget {
  const _ConversationList({
    required this.controller,
    required this.showHidden,
    required this.selectedId,
    required this.onToggleHidden,
    required this.onOpen,
  });

  final ChatController controller;
  final bool showHidden;
  final String? selectedId;
  final VoidCallback onToggleHidden;
  final ValueChanged<Conversation> onOpen;

  @override
  Widget build(BuildContext context) {
    final visible = controller.visibleConversations;
    final hidden = controller.hiddenConversations;
    return RefreshIndicator(
      onRefresh: controller.loadConversations,
      child: ListView(
        children: [
          ListTile(
            minTileHeight: VexoMetrics.tap,
            leading: const CircleAvatar(
              backgroundColor: VexoColors.surface3,
              child: Icon(Icons.person_add_alt, color: VexoColors.secondary),
            ),
            title: Text(tr('消息请求')),
            trailing: UnreadBadge(count: controller.pendingRequests),
            onTap: () => context.push('/chat/requests'),
          ),
          const Divider(height: 1),
          if (controller.loading && visible.isEmpty)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (visible.isEmpty)
            Padding(
              padding: const EdgeInsets.all(32),
              child: StateMessage(
                text: controller.error == null ? '暂无会话' : '加载失败',
                onRetry: controller.error == null
                    ? null
                    : controller.loadConversations,
              ),
            ),
          for (final conv in visible)
            _ConversationTile(
              key: ValueKey(conv.id),
              conversation: conv,
              myId: controller.accountId,
              selected: conv.id == selectedId,
              onTap: () => onOpen(conv),
              onAction: (action) => _act(context, conv, action),
            ),
          if (hidden.isNotEmpty) ...[
            ListTile(
              minTileHeight: VexoMetrics.tap,
              title: Text(
                trf('已隐藏会话 {0}', [hidden.length]),
                style: const TextStyle(color: VexoColors.secondary),
              ),
              trailing: Icon(
                showHidden ? Icons.expand_less : Icons.expand_more,
              ),
              onTap: onToggleHidden,
            ),
            if (showHidden)
              for (final conv in hidden)
                _ConversationTile(
                  key: ValueKey('hidden-${conv.id}'),
                  conversation: conv,
                  myId: controller.accountId,
                  selected: conv.id == selectedId,
                  onTap: () => onOpen(conv),
                  onAction: (action) => _act(context, conv, action),
                ),
          ],
        ],
      ),
    );
  }

  Future<void> _act(
    BuildContext context,
    Conversation conv,
    String action,
  ) async {
    switch (action) {
      case 'pin':
        await controller.setPinned(conv.id, !conv.pinned);
      case 'mute':
        await controller.setMuted(conv.id, !conv.muted);
      case 'hide':
        controller.setHidden(conv.id, !conv.hidden);
      case 'delete':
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
        if (ok == true) await controller.deleteConversation(conv.id);
    }
  }
}

class _ConversationTile extends StatelessWidget {
  const _ConversationTile({
    super.key,
    required this.conversation,
    required this.myId,
    required this.selected,
    required this.onTap,
    required this.onAction,
  });

  final Conversation conversation;
  final String myId;
  final bool selected;
  final VoidCallback onTap;
  final ValueChanged<String> onAction;

  @override
  Widget build(BuildContext context) {
    final conv = conversation;
    final summary = conv.hasDraft
        ? trf('[草稿] {0}', [messageSummary(conv.lastMessage)])
        : messageSummary(conv.lastMessage);
    return Material(
      color: selected
          ? VexoColors.surface3
          : conv.pinned
          ? VexoColors.surface
          : VexoColors.bg,
      child: InkWell(
        onTap: onTap,
        onLongPress: () => _menu(context),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          child: Row(
            children: [
              ConversationAvatar(conversation: conv, myId: myId),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            conv.titleFor(myId),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        if (conv.pinned)
                          const Icon(
                            Icons.push_pin,
                            size: 14,
                            color: VexoColors.tertiary,
                          ),
                        if (conv.muted)
                          const Icon(
                            Icons.notifications_off,
                            size: 14,
                            color: VexoColors.tertiary,
                          ),
                        const SizedBox(width: 6),
                        Text(
                          formatChatTime(conv.lastMessage?.createdAt),
                          style: const TextStyle(
                            fontSize: 12,
                            color: VexoColors.tertiary,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            summary,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 13,
                              color: VexoColors.secondary,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        UnreadBadge(count: conv.unread, muted: conv.muted),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _menu(BuildContext context) {
    final conv = conversation;
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: VexoColors.surface,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              minTileHeight: VexoMetrics.tap,
              title: Text(conv.pinned ? '取消置顶' : '置顶'),
              onTap: () {
                Navigator.pop(context);
                onAction('pin');
              },
            ),
            ListTile(
              minTileHeight: VexoMetrics.tap,
              title: Text(conv.muted ? '取消静音' : '静音'),
              onTap: () {
                Navigator.pop(context);
                onAction('mute');
              },
            ),
            ListTile(
              minTileHeight: VexoMetrics.tap,
              title: Text(conv.hidden ? '取消隐藏' : '隐藏会话'),
              onTap: () {
                Navigator.pop(context);
                onAction('hide');
              },
            ),
            ListTile(
              minTileHeight: VexoMetrics.tap,
              title: Text(tr('删除会话'),
                style: TextStyle(color: VexoColors.danger),
              ),
              onTap: () {
                Navigator.pop(context);
                onAction('delete');
              },
            ),
          ],
        ),
      ),
    );
  }
}
