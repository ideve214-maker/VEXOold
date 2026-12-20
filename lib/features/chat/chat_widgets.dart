import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'data/chat_dto.dart';

/// 聊天/通知等页面共享小组件。深色、文案只写事实、最小点击 48dp。

bool isPreview(WidgetRef ref) =>
    ref.watch(sessionProvider).phase == SessionPhase.preview;

/// 预览模式守卫：只显示事实文本，不发请求、不显示假数据。
class PreviewGuard extends ConsumerWidget {
  const PreviewGuard({super.key, required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      isPreview(ref) ? const StateMessage(text: '预览模式') : child;
}

/// 毫秒时间戳 → HH:mm / MM-dd HH:mm。null 返回空串不造假。
String formatChatTime(int? ms) {
  if (ms == null || ms <= 0) return '';
  final t = DateTime.fromMillisecondsSinceEpoch(ms);
  final now = DateTime.now();
  String two(int v) => v.toString().padLeft(2, '0');
  final hm = '${two(t.hour)}:${two(t.minute)}';
  if (t.year == now.year && t.month == now.month && t.day == now.day) {
    return hm;
  }
  return '${two(t.month)}-${two(t.day)} $hm';
}

/// 会话头像：群用群名首字，私聊用对方名首字。无 AI 角标。
class ConversationAvatar extends StatelessWidget {
  const ConversationAvatar({
    super.key,
    required this.conversation,
    required this.myId,
    this.size = 48,
  });

  final Conversation conversation;
  final String myId;
  final double size;

  @override
  Widget build(BuildContext context) {
    final title = conversation.titleFor(myId);
    return VexoAvatar(
      size: size,
      image: conversation.isGroup && conversation.avatar.isNotEmpty
          ? conversation.avatar
          : null,
      letter: title.isEmpty ? '聊' : title.characters.first,
      color: conversation.isGroup ? '#243044' : '#2F6F5E',
    );
  }
}

/// 未读角标。count<=0 不显示；静音会话由调用方传 muted 显示灰点。
class UnreadBadge extends StatelessWidget {
  const UnreadBadge({super.key, required this.count, this.muted = false});

  final int count;
  final bool muted;

  @override
  Widget build(BuildContext context) {
    if (count <= 0) return const SizedBox.shrink();
    if (muted) {
      return Container(
        width: 8,
        height: 8,
        decoration: const BoxDecoration(
          color: VexoColors.tertiary,
          shape: BoxShape.circle,
        ),
      );
    }
    return Container(
      constraints: const BoxConstraints(minWidth: 20, minHeight: 20),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: VexoColors.danger,
        borderRadius: BorderRadius.circular(10),
      ),
      child: Text(
        count > 99 ? '99+' : '$count',
        textAlign: TextAlign.center,
        style: const TextStyle(
          color: VexoColors.text,
          fontSize: 11,
          fontWeight: FontWeight.w700,
        ),
      ),
    );
  }
}

/// 消息摘要文本（会话列表）。私聊密文不呈现明文。
String messageSummary(ChatMessage? m) {
  if (m == null) return '';
  if (m.deleted) return '消息已撤回';
  if (m.encrypted) return '加密消息';
  return switch (m.kind) {
    MessageKind.image => '[图片]',
    MessageKind.video => '[视频]',
    MessageKind.audio => '[语音]',
    MessageKind.file => '[文件]',
    MessageKind.sticker =>
      m.sticker?.glyph.isNotEmpty == true ? m.sticker!.glyph : '[贴纸]',
    _ => m.plainText ?? '',
  };
}
