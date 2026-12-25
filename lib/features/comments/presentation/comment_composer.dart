import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import '../state/comments_controller.dart';

class CommentComposer extends StatefulWidget {
  const CommentComposer({super.key, required this.controller});
  final CommentsController controller;
  @override
  State<CommentComposer> createState() => _CommentComposerState();
}

class _CommentComposerState extends State<CommentComposer> {
  late final _input = TextEditingController(text: widget.controller.draft);
  final _focus = FocusNode();
  @override
  void dispose() {
    _input.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final ok = await widget.controller.publish();
    if (ok && mounted) _input.clear();
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: widget.controller,
    builder: (context, _) {
      final c = widget.controller;
      return SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.all(8),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (c.replyTo != null)
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        trf('回复 @{0}', [c.replyTo!.authorName]),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    IconButton(
                      onPressed: c.sending ? null : () => c.reply(null),
                      icon: const Icon(Icons.close),
                      tooltip: tr('取消回复'),
                    ),
                  ],
                ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Expanded(
                    child: TextField(
                      controller: _input,
                      focusNode: _focus,
                      enabled: !c.sending && !c.deletedPost,
                      onChanged: c.setDraft,
                      maxLength: 280,
                      minLines: 1,
                      maxLines: 5,
                      decoration: InputDecoration(
                        hintText: tr('发表评论'),
                        counterText: '',
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed:
                        c.sending || c.deletedPost || c.draft.trim().isEmpty
                        ? null
                        : _send,
                    child: Text(c.sending ? '发送中' : '发送'),
                  ),
                ],
              ),
            ],
          ),
        ),
      );
    },
  );
}
