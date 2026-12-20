import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../feed/data/post_dto.dart';
import '../profile/profile_widgets.dart';
import 'community_widgets.dart';
import 'data/community_dto.dart';
import 'state/community_controller.dart';

/// 频道：消息列表分页（上翻加载更早）、发送、置顶/删除按权限。
/// 公告频道发言限制真实呈现：版主以下只显示事实文本，无输入框。
class ChannelPage extends ConsumerStatefulWidget {
  const ChannelPage({
    super.key,
    required this.communityId,
    required this.channelId,
  });

  final String communityId;
  final String channelId;

  @override
  ConsumerState<ChannelPage> createState() => _ChannelPageState();
}

class _ChannelPageState extends ConsumerState<ChannelPage> {
  final _input = TextEditingController();
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    final controller = ref.read(communityControllerProvider);
    if (controller.communityOf(widget.communityId) == null) {
      await controller.loadCommunity(widget.communityId);
    }
    final community = controller.communityOf(widget.communityId);
    if (community == null || !community.joined) return;
    await controller.loadChannelMessages(widget.channelId);
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    final ok = await ref
        .read(communityControllerProvider)
        .sendChannelMessage(widget.channelId, text: text);
    if (!mounted) return;
    setState(() => _sending = false);
    if (ok) {
      _input.clear();
    } else {
      showFactSnack(context, '发送失败');
    }
  }

  Future<void> _action(String action, ChannelMessageDto message) async {
    if (action == 'delete') {
      final yes = await confirmAction(
        context,
        title: '删除消息',
        body: '删除后所有成员都看不到这条消息。',
        confirmLabel: '删除',
      );
      if (!yes || !mounted) return;
    }
    final ok = await ref
        .read(communityControllerProvider)
        .channelMessageAction(widget.channelId, action, message.id);
    if (!mounted || ok) return;
    showFactSnack(context, '操作失败');
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(communityControllerProvider);
    final community = controller.communityOf(widget.communityId);
    ChannelDto? channel;
    if (community != null) {
      for (final ch in community.channels) {
        if (ch.id == widget.channelId) channel = ch;
      }
    }
    return Scaffold(
      appBar: AppBar(
        title: Text(channel?.name ?? '频道'),
        actions: [
          if (channel?.kind == ChannelKind.announce)
            const Padding(
              padding: EdgeInsets.only(right: 16),
              child: Center(
                child: Text(
                  '公告频道',
                  style: TextStyle(fontSize: 12, color: VexoColors.tertiary),
                ),
              ),
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : community == null || channel == null
            ? StateMessage(text: '频道不存在或未加载', onRetry: _load)
            : !community.joined
            ? const StateMessage(text: '加入社区后查看频道')
            : WideContent(
                child: Column(
                  children: [
                    Expanded(child: _messages(controller, community)),
                    const Divider(height: 1),
                    _composer(community, channel),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _messages(CommunityController controller, CommunityDto community) {
    final state = controller.channelMessagesOf(widget.channelId);
    if (state.loading && state.messages.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (state.messages.isEmpty) {
      return StateMessage(
        text: state.error != null ? '加载失败' : '暂无消息',
        onRetry: state.error != null ? _load : null,
      );
    }
    return ListView.builder(
      key: PageStorageKey('channel-${widget.channelId}'),
      padding: const EdgeInsets.symmetric(vertical: 8),
      itemCount: state.messages.length + (state.hasMore ? 1 : 0),
      itemBuilder: (context, i) {
        if (state.hasMore && i == 0) {
          return Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
            child: OutlinedButton(
              onPressed: state.loadingMore
                  ? null
                  : () => controller.loadMoreChannelMessages(widget.channelId),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, VexoMetrics.tap),
              ),
              child: Text(state.loadingMore ? '加载中' : '加载更早消息'),
            ),
          );
        }
        final message = state.messages[state.hasMore ? i - 1 : i];
        return _MessageRow(
          key: ValueKey('channel-message-${message.id}'),
          message: message,
          pinned: state.pins.contains(message.id),
          canPin: community.can(CommunityAction.pinMsg),
          canDelete:
              message.isMine(controller.accountId) ||
              community.can(CommunityAction.delMsg),
          onAction: (action) => _action(action, message),
          onTapAuthor: message.author == null
              ? null
              : () => context.push('/user/${message.author!.id}'),
        );
      },
    );
  }

  Widget _composer(CommunityDto community, ChannelDto channel) {
    if (!community.canPostIn(channel)) {
      return Padding(
        padding: const EdgeInsets.all(16),
        child: Text(
          channel.kind == ChannelKind.announce
              ? '公告频道，版主以上可发言'
              : '当前角色不能在此频道发言',
          style: const TextStyle(fontSize: 13, color: VexoColors.secondary),
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: TextField(
              controller: _input,
              minLines: 1,
              maxLines: 4,
              decoration: const InputDecoration(hintText: '发送消息'),
              onSubmitted: (_) => _send(),
            ),
          ),
          const SizedBox(width: 8),
          FilledButton(
            onPressed: _sending ? null : _send,
            child: Text(_sending ? '发送中' : '发送'),
          ),
        ],
      ),
    );
  }
}

class _MessageRow extends StatelessWidget {
  const _MessageRow({
    super.key,
    required this.message,
    required this.pinned,
    required this.canPin,
    required this.canDelete,
    required this.onAction,
    this.onTapAuthor,
  });

  final ChannelMessageDto message;
  final bool pinned;
  final bool canPin;
  final bool canDelete;
  final ValueChanged<String> onAction;
  final VoidCallback? onTapAuthor;

  @override
  Widget build(BuildContext context) {
    final author = message.author ?? const AuthorDto(id: '');
    final menuItems = <PopupMenuEntry<String>>[
      if (canPin)
        PopupMenuItem(
          value: pinned ? 'unpin' : 'pin',
          child: Text(pinned ? '取消置顶' : '置顶'),
        ),
      if (canDelete) const PopupMenuItem(value: 'delete', child: Text('删除')),
    ];
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          InkWell(
            onTap: onTapAuthor,
            customBorder: const CircleBorder(),
            child: VexoAvatar.author(author, size: 40),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Flexible(
                      child: Text(
                        author.displayLabel,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    if (author.officialInternalLabel != null) ...[
                      const SizedBox(width: 6),
                      const OfficialChip(),
                    ],
                    if (pinned) ...[
                      const SizedBox(width: 6),
                      const Text(
                        '置顶',
                        style: TextStyle(
                          fontSize: 11,
                          color: VexoColors.accent,
                        ),
                      ),
                    ],
                    if (message.pending) ...[
                      const SizedBox(width: 6),
                      const Text(
                        '发送中',
                        style: TextStyle(
                          fontSize: 11,
                          color: VexoColors.tertiary,
                        ),
                      ),
                    ],
                  ],
                ),
                if (message.text.isNotEmpty)
                  Text(
                    message.text,
                    style: const TextStyle(fontSize: 15, height: 1.45),
                  ),
                if (message.media != null)
                  const Text(
                    '媒体消息',
                    style: TextStyle(fontSize: 13, color: VexoColors.secondary),
                  ),
              ],
            ),
          ),
          if (menuItems.isNotEmpty)
            PopupMenuButton<String>(
              tooltip: '消息操作',
              icon: const Icon(Icons.more_horiz),
              onSelected: onAction,
              itemBuilder: (_) => menuItems,
            ),
        ],
      ),
    );
  }
}
