import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/cd/cd_api.dart';
import '../../composer/data/compose_draft_store.dart';
import '../../composer/state/compose_controller.dart';
import '../../composer/presentation/compose_page.dart';
import '../data/post_dto.dart';
import 'post_share.dart';
import 'repost_embed.dart';

const reactionEmojis = ['❤️', '😂', '👍', '😮', '😢', '🔥'];

class PostActionBar extends StatelessWidget {
  const PostActionBar({
    super.key,
    required this.binding,
    required this.post,
    required this.onComment,
  });
  final CdBinding binding;
  final PostDto post;
  final VoidCallback onComment;
  String get id => post.id.toString();
  int get myReaction => integer(post.myReaction) ?? -1;
  int get likes => post.reactions.fold<int>(0, (sum, n) => sum + n);
  Future<void> _act(
    BuildContext context,
    Future<void> Function() action,
  ) async {
    try {
      await action();
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(tr('操作失败'))));
      }
    }
  }

  Future<void> _reactions(BuildContext context) async {
    final index = await showModalBottomSheet<int>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceEvenly,
          children: [
            for (var i = 0; i < 6; i++)
              TextButton(
                onPressed: () => Navigator.pop(ctx, i),
                child: Text(
                  reactionEmojis[i],
                  style: const TextStyle(fontSize: 24),
                ),
              ),
          ],
        ),
      ),
    );
    if (index != null && context.mounted) {
      await _act(context, () async {
        await binding.actions.react(id, index);
      });
    }
  }

  Future<void> _repost(BuildContext context) async {
    final ref = CdRepostRef.of(post, binding);
    final target = ref != null && !ref.deleted ? ref.id : id;
    final original =
        binding.postOf(target) ?? (target == id ? post : ref?.embedded);
    if (original == null || !isPublicPost(original)) return;
    final existing = idOf(original.myRepost);
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              title: Text(existing == null ? '转帖' : '撤销转帖'),
              onTap: () =>
                  Navigator.pop(ctx, existing == null ? 'repost' : 'undo'),
            ),
            ListTile(
              title: Text(tr('引用转帖')),
              onTap: () => Navigator.pop(ctx, 'quote'),
            ),
          ],
        ),
      ),
    );
    if (!context.mounted || action == null) return;
    await _act(context, () async {
      if (action == 'quote') {
        await Navigator.of(context, rootNavigator: true).push(
          MaterialPageRoute(
            builder: (_) => ComposePage(binding: binding, quoteOf: target),
          ),
        );
      } else if (action == 'undo') {
        await binding.actions.deletePost(existing!);
        final fresh = await binding.fetchPost(target);
        if (fresh == null) return;
      } else {
        final controller = ComposeController(
          binding: binding,
          store: ComposeDraftStore(accountId: binding.accountId),
          quoteOf: target,
        );
        try {
          final created = await controller.publish(directRepost: true);
          if (created == null) throw const CdFailure(0, '转帖失败');
          await binding.fetchPost(target);
        } finally {
          controller.dispose();
        }
      }
    });
  }

  Widget _button(
    BuildContext context,
    String label,
    IconData icon,
    int? count,
    VoidCallback? onTap, {
    bool selected = false,
    VoidCallback? onLongPress,
    String? emoji,
  }) {
    final color = selected
        ? Theme.of(context).colorScheme.primary
        : Theme.of(context).colorScheme.onSurfaceVariant;
    return Expanded(
      child: Semantics(
        button: true,
        label: label,
        child: InkWell(
          onTap: onTap,
          onLongPress: onLongPress,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 48),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (emoji != null)
                  Text(emoji, style: const TextStyle(fontSize: 18))
                else
                  Icon(icon, size: 20, color: color),
                if (count != null && count > 0)
                  Flexible(
                    child: Text(
                      count >= 10000
                          ? trf('{0}万', [(count / 10000).toStringAsFixed(1)])
                          : count.toString(),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 11, color: color),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final saved = binding.isSaved?.call(id);
    return Row(
      children: [
        _button(
          context,
          '评论',
          Icons.chat_bubble_outline,
          integer(post.commentCount),
          onComment,
        ),
        _button(
          context,
          '转帖',
          Icons.repeat,
          integer(post.repostCount),
          isPublicPost(post) ? () => _repost(context) : null,
          selected: post.myRepost != null,
        ),
        _button(
          context,
          '点赞',
          myReaction >= 0 ? Icons.favorite : Icons.favorite_border,
          likes,
          () => _act(context, () async {
            await binding.actions.react(
              id,
              myReaction >= 0 && myReaction < 6 ? myReaction : 0,
            );
          }),
          selected: myReaction >= 0,
          onLongPress: () => _reactions(context),
          emoji: myReaction > 0 && myReaction < 6
              ? reactionEmojis[myReaction]
              : null,
        ),
        _button(
          context,
          '阅读',
          Icons.bar_chart,
          integer(post.viewCount),
          () => showDialog<void>(
            context: context,
            builder: (ctx) => AlertDialog(
              title: Text(tr('阅读')),
              content: Text(
                post.viewCount == null ? '暂无阅读数据' : post.viewCount.toString(),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: Text(tr('关闭')),
                ),
              ],
            ),
          ),
        ),
        _button(
          context,
          '收藏',
          saved == true ? Icons.bookmark : Icons.bookmark_border,
          integer(post.bookmarkCount),
          () => _act(context, () async {
            await binding.actions.toggleSaved(id);
          }),
          selected: saved == true,
        ),
        _button(
          context,
          '分享',
          Icons.ios_share,
          null,
          isPublicPost(post)
              ? () => PostShare(binding).sheet(context, post)
              : null,
        ),
      ],
    );
  }
}
