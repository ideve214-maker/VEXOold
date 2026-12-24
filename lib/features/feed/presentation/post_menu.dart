import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import 'package:flutter/services.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_binding.dart';
import '../../interest/presentation/interest_sheet.dart';
import '../data/post_dto.dart';

class PostMenu extends StatelessWidget {
  const PostMenu({super.key, required this.binding, required this.post});
  final CdBinding binding;
  final PostDto post;
  String get id => post.id.toString();
  bool get mine => authorId(post) == binding.accountId;
  Future<void> _edit(BuildContext context) async {
    final controller = TextEditingController(text: post.text);
    final value = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('编辑帖子')),
        content: TextField(
          controller: controller,
          minLines: 3,
          maxLines: 8,
          maxLength: binding.postLimit,
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text(tr('取消')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, controller.text.trim()),
            child: Text(tr('保存')),
          ),
        ],
      ),
    );
    controller.dispose();
    if (value == null ||
        value.isEmpty ||
        value.runes.length > binding.postLimit) {
      return;
    }
    (await binding.api.json(
      'POST',
      '/api/content/check',
      body: {'scope': 'post', 'text': value},
    )).requireOk();
    final data = (await binding.api.json(
      'POST',
      '/api/posts/${Uri.encodeComponent(id)}/edit',
      body: {'text': value},
    )).requireOk();
    if (!binding.api.active) return;
    if (data['post'] is Map) {
      binding.adoptPost(binding.decodePost(object(data['post'], 'post')));
    } else {
      binding.patchPost(id, {'text': value, 'edited': true});
    }
  }

  @override
  Widget build(BuildContext context) => PopupMenuButton<String>(
    tooltip: tr('更多'),
    itemBuilder: (_) => [
      PopupMenuItem(value: 'copy', child: Text(tr('复制正文'))),
      if (mine) ...[
        PopupMenuItem(value: 'edit', child: Text(tr('编辑'))),
        PopupMenuItem(value: 'delete', child: Text(tr('删除'))),
        if (isPublicPost(post) && binding.onBoost != null)
          PopupMenuItem(value: 'boost', child: Text(tr('推流加热'))),
      ] else ...[
        PopupMenuItem(value: 'hide', child: Text(tr('不感兴趣'))),
        if (binding.onReport != null)
          PopupMenuItem(value: 'report', child: Text(tr('举报'))),
      ],
      if (binding.onTranslate != null)
        PopupMenuItem(value: 'translate', child: Text(tr('翻译'))),
    ],
    onSelected: (value) async {
      try {
        switch (value) {
          case 'copy':
            await Clipboard.setData(ClipboardData(text: post.text));
          case 'edit':
            await _edit(context);
          case 'delete':
            final yes = await showDialog<bool>(
              context: context,
              builder: (ctx) => AlertDialog(
                title: Text(tr('删除帖子？')),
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
            if (yes == true) await binding.actions.deletePost(id);
          case 'hide':
            await showNotInterested(context, binding, post);
          case 'report':
            binding.onReport?.call(id);
          case 'boost':
            binding.onBoost?.call(id);
          case 'translate':
            binding.onTranslate?.call('post', id, post.text);
        }
      } catch (_) {
        if (context.mounted) {
          ScaffoldMessenger.of(
            context,
          ).showSnackBar(SnackBar(content: Text(tr('操作失败'))));
        }
      }
    },
  );
}
