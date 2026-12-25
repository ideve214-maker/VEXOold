import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import '../data/comment_dto.dart';
import '../state/comments_controller.dart';
import 'comment_tile.dart';

class CommentList extends StatelessWidget {
  const CommentList({super.key, required this.controller});
  final CommentsController controller;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: controller,
    builder: (context, _) {
      final items = controller.comments;
      final ids = items.map((c) => c.id).toSet();
      final children = <String, List<CommentDto>>{};
      final roots = <CommentDto>[];
      for (final c in items) {
        if (c.parentId == null || !ids.contains(c.parentId)) {
          roots.add(c);
        } else {
          children.putIfAbsent(c.parentId!, () => []).add(c);
        }
      }
      final rendered = <String>{};
      List<({CommentDto item, int depth})> flat(
        String id,
        int depth,
        Set<String> seen,
      ) {
        if (depth > 50 || !seen.add(id)) return [];
        return [
          for (final c in children[id] ?? const <CommentDto>[])
            if (!seen.contains(c.id)) ...[
              (item: c, depth: depth),
              ...flat(c.id, depth + 1, seen),
            ],
        ];
      }

      return Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (controller.loading && items.isEmpty)
            const Padding(
              padding: EdgeInsets.all(16),
              child: Center(child: CircularProgressIndicator()),
            ),
          if (controller.error != null)
            TextButton(
              onPressed: controller.load,
              child: Text(controller.error!),
            ),
          if (controller.loaded && items.isEmpty && !controller.deletedPost)
            Padding(padding: EdgeInsets.all(16), child: Text(tr('暂无评论'))),
          for (final root in roots)
            if (rendered.add(root.id)) ...[
              CommentTile(
                key: ValueKey(root.id),
                comment: root,
                controller: controller,
                depth: 0,
              ),
              Builder(
                builder: (_) {
                  final replies = flat(root.id, 1, {});
                  final open = controller.expanded.contains(root.id);
                  rendered.addAll(replies.map((r) => r.item.id));
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      for (final r in open ? replies : replies.take(3))
                        CommentTile(
                          key: ValueKey(r.item.id),
                          comment: r.item,
                          controller: controller,
                          depth: r.depth,
                        ),
                      if (replies.length > 3)
                        Padding(
                          padding: const EdgeInsets.only(left: 42),
                          child: TextButton(
                            onPressed: () => controller.toggle(root.id),
                            child: Text(
                              open ? '收起回复' : trf('展开 {0} 条回复', [replies.length - 3]),
                            ),
                          ),
                        ),
                    ],
                  );
                },
              ),
            ],
        ],
      );
    },
  );
}
