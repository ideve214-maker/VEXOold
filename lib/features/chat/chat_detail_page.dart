import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'chat_widgets.dart';
import 'data/chat_dto.dart';
import 'data/e2ee_engine.dart';
import 'state/chat_controller.dart';

/// 会话详情（阶段5 页面层）。
///
/// - 群聊明文可发；私聊只走 E2EE 密文链（controller.sendDmPayload）；
/// - E2EE 引擎未就绪（生产注入 UnavailableE2eeEngine）时私聊发送
///   禁用并显示事实文本，不假装能发、不降级明文；
/// - 私聊密文消息只呈现「加密消息」占位，明文不呈现（解密注入
///   待真实 Olm 桥落地，TODO）；
/// - 草稿：有草稿标记时显示事实横幅；正文恢复待本地 DEK（TODO）。
class ChatDetailPage extends StatelessWidget {
  const ChatDetailPage({
    super.key,
    required this.conversationId,
    this.initialDraft,
  });

  final String conversationId;

  /// 本地预填草稿（如技能交换咨询），只进输入框不发送、不进 URL。
  final String? initialDraft;

  @override
  Widget build(BuildContext context) => ChatDetailView(
    conversationId: conversationId,
    initialDraft: initialDraft,
  );
}

class ChatDetailView extends ConsumerStatefulWidget {
  const ChatDetailView({
    super.key,
    required this.conversationId,
    this.embedded = false,
    this.initialDraft,
  });

  final String conversationId;
  final String? initialDraft;

  /// 宽屏双栏内嵌时不显示返回按钮。
  final bool embedded;

  @override
  ConsumerState<ChatDetailView> createState() => _ChatDetailViewState();
}

class _ChatDetailViewState extends ConsumerState<ChatDetailView> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  bool _sending = false;
  String? _sendError;
  ChatMessage? _replyTo;

  @override
  void initState() {
    super.initState();
    final draft = widget.initialDraft;
    if (draft != null && draft.isNotEmpty) _input.text = draft;
    WidgetsBinding.instance.addPostFrameCallback((_) => _open());
  }

  @override
  void didUpdateWidget(ChatDetailView old) {
    super.didUpdateWidget(old);
    if (old.conversationId != widget.conversationId) {
      _input.clear();
      _replyTo = null;
      _sendError = null;
      WidgetsBinding.instance.addPostFrameCallback((_) => _open());
    }
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    if (!mounted) return;
    if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
    final controller = ref.read(chatControllerProvider);
    controller.setOpenConversation(widget.conversationId);
    if (controller.conversationById(widget.conversationId) == null) {
      await controller.loadConversation(widget.conversationId);
    }
    await controller.loadMessages(widget.conversationId);
    await controller.markRead(widget.conversationId);
    _jumpToBottom();
  }

  void _jumpToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      }
    });
  }

  bool get _e2eeReady => ref.read(e2eeEngineProvider) is! UnavailableE2eeEngine;

  Future<void> _send(Conversation conv) async {
    final text = _input.text.trim();
    if (text.isEmpty || _sending) return;
    final controller = ref.read(chatControllerProvider);
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      if (conv.isE2ee) {
        await controller.sendDmPayload(
          conv.id,
          E2eePayload.text(text),
          replyToId: _replyTo?.id,
        );
      } else {
        await controller.sendGroupText(conv.id, text, replyToId: _replyTo?.id);
      }
      _input.clear();
      setState(() => _replyTo = null);
      _jumpToBottom();
    } catch (e) {
      // 失败保留输入内容，只显示事实错误。
      setState(() => _sendError = '发送失败');
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(chatControllerProvider);
    final conv = controller.conversationById(widget.conversationId);
    final title = conv?.titleFor(controller.accountId) ?? '会话';
    final messages = controller.messagesOf(widget.conversationId);
    final dmBlocked = (conv?.isE2ee ?? false) && !_e2eeReady;

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: !widget.embedded,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
            if (conv != null && controller.isTyping(conv.id))
              const Text(
                '对方正在输入',
                style: TextStyle(fontSize: 12, color: VexoColors.secondary),
              )
            else if (conv?.isE2ee ?? false)
              const Text(
                '端到端加密私聊',
                style: TextStyle(fontSize: 12, color: VexoColors.secondary),
              ),
          ],
        ),
        actions: [
          IconButton(
            icon: const Icon(Icons.more_horiz),
            tooltip: '会话信息',
            onPressed: conv == null
                ? null
                : () => context.push('/chat/${conv.id}/info'),
          ),
        ],
      ),
      body: PreviewGuard(
        child: Column(
          children: [
            if (conv?.hasDraft ?? false) const _FactBar(text: '有未发送草稿'),
            if (dmBlocked) const _FactBar(text: '加密未就绪，私聊暂不能发送'),
            Expanded(
              child: conv == null
                  ? StateMessage(
                      text: controller.error == null ? '会话未加载' : '加载失败',
                      onRetry: _open,
                    )
                  : messages.isEmpty
                  ? const StateMessage(text: '暂无消息')
                  : ListView.builder(
                      controller: _scroll,
                      padding: const EdgeInsets.all(16),
                      itemCount:
                          messages.length +
                          (controller.hasMoreMessages(conv.id) ? 1 : 0),
                      itemBuilder: (context, i) {
                        if (controller.hasMoreMessages(conv.id) && i == 0) {
                          return Center(
                            child: TextButton(
                              onPressed: () =>
                                  controller.loadMoreMessages(conv.id),
                              child: const Text('加载更早消息'),
                            ),
                          );
                        }
                        final m =
                            messages[i -
                                (controller.hasMoreMessages(conv.id) ? 1 : 0)];
                        return _MessageBubble(
                          key: ValueKey(m.id),
                          message: m,
                          showAuthor: conv.isGroup && !m.mine,
                          onLongPress: m.deleted
                              ? null
                              : () => setState(() => _replyTo = m),
                        );
                      },
                    ),
            ),
            if (_replyTo != null)
              _FactBar(
                text: '回复：${messageSummary(_replyTo)}',
                onClose: () => setState(() => _replyTo = null),
              ),
            if (_sendError != null) _FactBar(text: _sendError!),
            _Composer(
              input: _input,
              enabled: conv != null && !dmBlocked && !_sending,
              hint: dmBlocked ? '加密未就绪' : '输入消息',
              onChanged: (_) {
                if (conv != null) controller.sendTyping(conv.id);
              },
              onSend: conv == null ? null : () => _send(conv),
            ),
          ],
        ),
      ),
    );
  }
}

class _FactBar extends StatelessWidget {
  const _FactBar({required this.text, this.onClose});

  final String text;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) => Material(
    color: VexoColors.surface2,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: Row(
        children: [
          Expanded(
            child: Text(
              text,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 13, color: VexoColors.secondary),
            ),
          ),
          if (onClose != null)
            IconButton(
              icon: const Icon(Icons.close, size: 18),
              onPressed: onClose,
              constraints: const BoxConstraints(
                minWidth: VexoMetrics.tap,
                minHeight: VexoMetrics.tap,
              ),
            ),
        ],
      ),
    ),
  );
}

class _Composer extends StatelessWidget {
  const _Composer({
    required this.input,
    required this.enabled,
    required this.hint,
    required this.onChanged,
    required this.onSend,
  });

  final TextEditingController input;
  final bool enabled;
  final String hint;
  final ValueChanged<String> onChanged;
  final VoidCallback? onSend;

  @override
  Widget build(BuildContext context) => SafeArea(
    top: false,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: TextField(
              controller: input,
              enabled: enabled,
              minLines: 1,
              maxLines: 4,
              onChanged: onChanged,
              decoration: InputDecoration(hintText: hint),
            ),
          ),
          const SizedBox(width: 8),
          FilledButton(
            onPressed: enabled ? onSend : null,
            child: const Text('发送'),
          ),
        ],
      ),
    ),
  );
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    super.key,
    required this.message,
    required this.showAuthor,
    this.onLongPress,
  });

  final ChatMessage message;
  final bool showAuthor;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final m = message;
    if (m.deleted) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 6),
        child: Center(
          child: Text(
            '消息已撤回',
            style: TextStyle(fontSize: 12, color: VexoColors.tertiary),
          ),
        ),
      );
    }
    final mine = m.mine;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: GestureDetector(
        onLongPress: onLongPress,
        child: Container(
          constraints: const BoxConstraints(maxWidth: 520),
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: mine ? VexoColors.accent : VexoColors.surface2,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (showAuthor && m.authorName.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Text(
                    m.authorName,
                    style: const TextStyle(
                      fontSize: 12,
                      color: VexoColors.secondary,
                    ),
                  ),
                ),
              if (m.forwarded)
                const Text(
                  '转发消息',
                  style: TextStyle(fontSize: 12, color: VexoColors.tertiary),
                ),
              if (m.replyTo != null)
                Container(
                  margin: const EdgeInsets.only(bottom: 4),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: VexoColors.surface3,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    m.replyTo!.deleted ? '原消息已撤回' : '引用消息',
                    style: const TextStyle(
                      fontSize: 12,
                      color: VexoColors.secondary,
                    ),
                  ),
                ),
              _content(m, mine),
              const SizedBox(height: 2),
              Text(
                formatChatTime(m.createdAt),
                style: TextStyle(
                  fontSize: 11,
                  color: mine ? VexoColors.onAccent : VexoColors.tertiary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _content(ChatMessage m, bool mine) {
    final color = mine ? VexoColors.onAccent : VexoColors.text;
    if (m.encrypted) {
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.lock, size: 14, color: color),
          const SizedBox(width: 4),
          Text('加密消息', style: TextStyle(color: color, fontSize: 15)),
        ],
      );
    }
    return switch (m.kind) {
      MessageKind.sticker => Text(
        m.sticker?.glyph.isNotEmpty == true ? m.sticker!.glyph : '[贴纸]',
        style: const TextStyle(fontSize: 40),
      ),
      MessageKind.image => _MediaPlaceholder(
        icon: Icons.image,
        label: '[图片]',
        color: color,
      ),
      MessageKind.video => _MediaPlaceholder(
        icon: Icons.play_circle_outline,
        label: '[视频]',
        color: color,
      ),
      MessageKind.audio => _MediaPlaceholder(
        icon: Icons.mic,
        label: m.media != null && m.media!.duration > 0
            ? '语音 ${m.media!.duration}秒'
            : '[语音]',
        color: color,
      ),
      MessageKind.file => _MediaPlaceholder(
        icon: Icons.attach_file,
        label: m.media?.name.isNotEmpty == true ? m.media!.name : '[文件]',
        color: color,
      ),
      _ => Text(
        m.plainText ?? '',
        style: TextStyle(color: color, fontSize: 15, height: 1.4),
      ),
    };
  }
}

class _MediaPlaceholder extends StatelessWidget {
  const _MediaPlaceholder({
    required this.icon,
    required this.label,
    required this.color,
  });

  final IconData icon;
  final String label;
  final Color color;

  // TODO 媒体票据加载/播放接 core/media 后替换占位。
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(icon, size: 18, color: color),
      const SizedBox(width: 6),
      Flexible(
        child: Text(label, style: TextStyle(color: color, fontSize: 15)),
      ),
    ],
  );
}
