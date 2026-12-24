import 'dart:io';
import '../../../core/i18n/i18n.dart';
import 'package:flutter/material.dart';
import '../../../core/cd/cd_binding.dart';
import '../data/compose_draft_store.dart';
import '../state/compose_controller.dart';
import 'compose_tools.dart';

class ComposePage extends StatefulWidget {
  const ComposePage({
    super.key,
    required this.binding,
    this.quoteOf,
    this.story = false,
    this.store,
  });
  final CdBinding binding;
  final String? quoteOf;
  final bool story;
  final ComposeDraftStore? store;
  @override
  State<ComposePage> createState() => _ComposePageState();
}

class _ComposePageState extends State<ComposePage> {
  late final ComposeController _controller = ComposeController(
    binding: widget.binding,
    store:
        widget.store ?? ComposeDraftStore(accountId: widget.binding.accountId),
    quoteOf: widget.quoteOf,
    story: widget.story,
  );
  final _text = TextEditingController();
  @override
  void initState() {
    super.initState();
    _restore();
  }

  Future<void> _restore() async {
    await _controller.restore();
    if (mounted) {
      _text.text = _controller.draft.text;
      setState(() {});
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    _text.dispose();
    super.dispose();
  }

  Future<void> _publish() async {
    final post = await _controller.publish();
    if (post != null && mounted) Navigator.of(context).pop(post);
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: _controller,
    builder: (context, _) => PopScope(
      canPop: !_controller.busy,
      child: Scaffold(
        appBar: AppBar(
          title: Text(
            widget.story
                ? '发日常'
                : widget.quoteOf != null
                ? '引用转帖'
                : '发帖',
          ),
          actions: [
            TextButton(
              onPressed: _controller.valid ? _publish : null,
              child: Text(_controller.busy ? '发布中' : '发布'),
            ),
          ],
        ),
        body: !_controller.initialized
            ? const Center(child: CircularProgressIndicator())
            : ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  TextField(
                    controller: _text,
                    onChanged: _controller.setText,
                    enabled: !_controller.busy && !_controller.accepted,
                    minLines: 4,
                    maxLines: 12,
                    maxLength: _controller.limit,
                    decoration: InputDecoration(hintText: tr('写点什么…')),
                  ),
                  if (widget.quoteOf != null)
                    ListTile(
                      title: Text(tr('引用转帖')),
                      subtitle: Text(
                        widget.binding.postOf(widget.quoteOf!)?.text ??
                            '原帖未加载',
                      ),
                    ),
                  if (widget.story) ...[
                    Text(tr('公开')),
                    if (_controller.draft.attachments.isNotEmpty &&
                        _controller.draft.attachments.first.kind == 'image')
                      SizedBox(
                        height: 260,
                        child: Image.file(
                          File(_controller.draft.attachments.first.path),
                          fit: BoxFit.contain,
                          errorBuilder: (_, __, ___) =>
                              Center(child: Text(tr('图片不可用'))),
                        ),
                      ),
                  ],
                  if (!_controller.accepted)
                    ComposeTools(controller: _controller),
                  if (_controller.accepted)
                    TextButton(
                      onPressed: () async {
                        await _controller.discardConfirmed();
                        if (mounted && !_controller.accepted) _text.clear();
                      },
                      child: Text(tr("清除已发布草稿")),
                    ),
                  if (_controller.busy)
                    LinearProgressIndicator(
                      value: _controller.draft.attachments.isEmpty
                          ? null
                          : _controller.progress /
                                _controller.draft.attachments.length,
                    ),
                  if (_controller.error != null)
                    Text(
                      _controller.error!,
                      style: TextStyle(
                        color: Theme.of(context).colorScheme.error,
                      ),
                    ),
                ],
              ),
      ),
    ),
  );
}
