import 'package:flutter/material.dart';

import '../../core/theme/vexo_theme.dart';
import '../profile/profile_widgets.dart';
import 'data/community_dto.dart';

/// 阶段4 社区页面共享组件。深色、文案只写事实、最小点击 48dp。

void showFactSnack(BuildContext context, String text) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
}

/// 确认对话框。返回 true 才执行；文案只写事实。
Future<bool> confirmAction(
  BuildContext context, {
  required String title,
  required String body,
  required String confirmLabel,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(false),
          child: const Text('取消'),
        ),
        FilledButton(
          onPressed: () => Navigator.of(context).pop(true),
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return result ?? false;
}

/// 社区头像：图片优先，无图用名称首字色块。
class CommunityAvatar extends StatelessWidget {
  const CommunityAvatar({super.key, required this.community, this.size = 48});

  final CommunityDto community;
  final double size;

  @override
  Widget build(BuildContext context) {
    final url = resolveMediaUrl(community.avatar);
    final letter = community.name.trim().isEmpty
        ? '组'
        : String.fromCharCodes(community.name.trim().runes.take(1));
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      color: VexoColors.surface3,
      child: Text(
        letter,
        style: TextStyle(
          fontSize: size * 0.42,
          fontWeight: FontWeight.w600,
          color: VexoColors.text,
        ),
      ),
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(12),
      child: url == null
          ? fallback
          : Image.network(
              url,
              width: size,
              height: size,
              fit: BoxFit.cover,
              errorBuilder: (_, __, ___) => fallback,
            ),
    );
  }
}

class RoleChip extends StatelessWidget {
  const RoleChip({super.key, required this.role});

  final CommunityRole role;

  @override
  Widget build(BuildContext context) {
    if (role == CommunityRole.none) return const SizedBox.shrink();
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: VexoColors.surface3,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        role.label,
        style: const TextStyle(fontSize: 11, color: VexoColors.secondary),
      ),
    );
  }
}

/// 社区行：名称、简介、成员数、私密标记、右侧动作区。
class CommunityRow extends StatelessWidget {
  const CommunityRow({
    super.key,
    required this.community,
    this.trailing,
    this.onTap,
  });

  final CommunityDto community;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final c = community;
    return Material(
      color: VexoColors.surface,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 72),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
            child: Row(
              children: [
                CommunityAvatar(community: c, size: 48),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Row(
                        children: [
                          Flexible(
                            child: Text(
                              c.name,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          if (c.isPrivate) ...[
                            const SizedBox(width: 6),
                            const Text(
                              '私密',
                              style: TextStyle(
                                fontSize: 11,
                                color: VexoColors.tertiary,
                              ),
                            ),
                          ],
                          if (c.joined && c.myRole != CommunityRole.none) ...[
                            const SizedBox(width: 6),
                            RoleChip(role: c.myRole),
                          ],
                        ],
                      ),
                      if (c.description.isNotEmpty)
                        Text(
                          c.description,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 13,
                            color: VexoColors.secondary,
                          ),
                        ),
                      Text(
                        '${formatCount(c.memberCount)} 名成员',
                        style: const TextStyle(
                          fontSize: 12,
                          color: VexoColors.tertiary,
                        ),
                      ),
                    ],
                  ),
                ),
                if (trailing != null) ...[const SizedBox(width: 8), trailing!],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// 加入动作按钮：按 DTO 语义呈现 已加入/已申请/申请加入/加入。
/// 已加入、已申请为事实状态文本，不可点；封禁不显示按钮。
class CommunityJoinButton extends StatelessWidget {
  const CommunityJoinButton({
    super.key,
    required this.community,
    required this.onJoin,
    required this.onApply,
  });

  final CommunityDto community;
  final VoidCallback onJoin;
  final VoidCallback onApply;

  @override
  Widget build(BuildContext context) {
    final c = community;
    if (c.banned) {
      return const Text(
        '已封禁',
        style: TextStyle(fontSize: 13, color: VexoColors.danger),
      );
    }
    if (c.joined) {
      return const Text(
        '已加入',
        style: TextStyle(fontSize: 13, color: VexoColors.secondary),
      );
    }
    if (c.pending) {
      return const Text(
        '已申请',
        style: TextStyle(fontSize: 13, color: VexoColors.secondary),
      );
    }
    return FilledButton(
      onPressed: c.canApply ? onApply : onJoin,
      child: Text(c.canApply ? '申请加入' : '加入'),
    );
  }
}
