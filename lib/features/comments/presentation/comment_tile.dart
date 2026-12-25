import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../shared/markdown_text.dart';
import '../data/comment_dto.dart';
import '../state/comments_controller.dart';

class CommentTile extends StatelessWidget {
  const CommentTile({
    super.key,
    required this.comment,
    required this.controller,
    required this.depth,
  });
  final CommentDto comment;
  final CommentsController controller;
  final int depth;
  @override
  Widget build(BuildContext context) => Padding(
    padding: EdgeInsets.fromLTRB(depth > 0 ? 42 : 16, 8, 16, 8),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        CircleAvatar(
          radius: depth > 0 ? 14 : 17,
          child: Text(
            comment.authorName.isEmpty
                ? '用'
                : String.fromCharCode(comment.authorName.runes.first),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                comment.authorName,
                style: const TextStyle(fontWeight: FontWeight.w600),
              ),
              if (depth >= 2 && comment.replyName.isNotEmpty)
                Text(
                  trf('回复 @{0}', [comment.replyName]),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              MarkdownText(comment.text,
                  style: const TextStyle(fontSize: 15, height: 1.4)),
              Wrap(
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  Text(
                    timeLabel(comment.createdAt),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  if (!comment.deleted) ...[
                    TextButton(
                      onPressed: () => controller.like(comment),
                      child: Text(
                        trf('赞 {0}', [comment.likeCount]),
                        style: TextStyle(
                          color: comment.liked
                              ? Theme.of(context).colorScheme.primary
                              : null,
                        ),
                      ),
                    ),
                    TextButton(
                      onPressed: () => controller.reply(comment),
                      child: Text(tr('回复')),
                    ),
                    if (controller.binding.onTranslate != null)
                      TextButton(
                        onPressed: () => controller.binding.onTranslate!(
                          'comment',
                          comment.id,
                          comment.text,
                        ),
                        child: Text(tr('翻译')),
                      ),
                    if (comment.authorId == controller.binding.accountId)
                      TextButton(
                        onPressed: () async {
                          final confirm = await showDialog<bool>(
                            context: context,
                            builder: (ctx) => AlertDialog(
                              title: Text(tr('删除评论？')),
                              actions: [
                                TextButton(
                                  onPressed: () => Navigator.pop(ctx, false),
                                  child: Text(tr('取消')),
                                ),
                                FilledButton(
                                  onPressed: () => Navigator.pop(ctx, true),
                                  child: Text(tr('删除')),
                                ),
                              ],
                            ),
                          );
                          if (confirm == true) await controller.delete(comment);
                        },
                        child: Text(tr('删除')),
                      ),
                  ],
                ],
              ),
            ],
          ),
        ),
      ],
    ),
  );
}
