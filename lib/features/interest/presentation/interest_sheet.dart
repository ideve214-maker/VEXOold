import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/cd/cd_binding.dart';
import '../../feed/data/post_dto.dart';
import '../data/interest_repository.dart';
import '../state/interest_controller.dart';

class InterestSheet extends StatefulWidget {
  const InterestSheet({
    super.key,
    required this.controller,
    this.first = false,
  });
  final InterestController controller;
  final bool first;
  @override
  State<InterestSheet> createState() => _InterestSheetState();
}

class _InterestSheetState extends State<InterestSheet> {
  late final _like = {...?widget.controller.preferences?.like};
  late final _dislike = {...?widget.controller.preferences?.dislike};
  late final _hidden = {...?widget.controller.preferences?.hiddenSources};
  void _cycle(String key) => setState(() {
    if (_like.remove(key)) {
      _dislike.add(key);
    } else if (!_dislike.remove(key)) {
      _like.add(key);
    }
  });
  @override
  Widget build(BuildContext context) => SafeArea(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: ListenableBuilder(
        listenable: widget.controller,
        builder: (context, _) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.first ? '兴趣偏好' : '兴趣偏好',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: interestCategories.entries
                  .map(
                    (e) => ChoiceChip(
                      label: Text(
                        '${tr(e.value)}${_dislike.contains(e.key) ? ' · ${tr('不想看')}' : ''}',
                      ),
                      selected:
                          _like.contains(e.key) || _dislike.contains(e.key),
                      onSelected: widget.controller.busy
                          ? null
                          : (_) => _cycle(e.key),
                    ),
                  )
                  .toList(),
            ),
            if (_hidden.isNotEmpty) ...[
              Text(tr('已隐藏来源')),
              Wrap(
                children: _hidden
                    .map(
                      (s) => InputChip(
                        label: Text(s),
                        onDeleted: () => setState(() => _hidden.remove(s)),
                      ),
                    )
                    .toList(),
              ),
            ],
            if (widget.controller.error != null) Text(widget.controller.error!),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: [
                TextButton(
                  onPressed: widget.controller.busy
                      ? null
                      : () async {
                          if (!widget.first || await widget.controller.skip()) {
                            if (context.mounted) Navigator.pop(context);
                          }
                        },
                  child: Text(widget.first ? '跳过' : '取消'),
                ),
                FilledButton(
                  onPressed: widget.controller.busy
                      ? null
                      : () async {
                          if (await widget.controller.save(
                                Interests(
                                  like: _like.toList(),
                                  dislike: _dislike.toList(),
                                  hiddenSources: _hidden.toList(),
                                  onboarded: true,
                                ),
                              ) &&
                              context.mounted) {
                            Navigator.pop(context);
                          }
                        },
                  child: Text(tr('保存')),
                ),
              ],
            ),
          ],
        ),
      ),
    ),
  );
}

Future<void> showNotInterested(
  BuildContext context,
  CdBinding binding,
  PostDto post,
) async {
  final controller = InterestController(binding);
  final id = post.id.toString();
  final category = binding.categoryOf?.call(
    id,
  ); // category is not in the required PostDto contract.
  try {
    final reason = await showModalBottomSheet<InterestReason>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              title: Text(tr('不感兴趣')),
              onTap: () => Navigator.pop(ctx, InterestReason.post),
            ),
            if (category != null &&
                category != 'other' &&
                binding.onInterestHidden != null)
              ListTile(
                title: Text(
                  trf('少推「{0}」类内容', [interestCategories[category] ?? category]),
                ),
                onTap: () => Navigator.pop(ctx, InterestReason.category),
              ),
            if (post.source != null &&
                post.source.toString().isNotEmpty &&
                binding.onInterestHidden != null)
              ListTile(
                title: Text(trf('不看{0}的帖子', [post.sourceLabel ?? post.source])),
                onTap: () => Navigator.pop(ctx, InterestReason.source),
              ),
          ],
        ),
      ),
    );
    if (reason != null) {
      final ok = await controller.hide(id, reason);
      if (context.mounted && !ok && controller.repository.supported != false) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(tr('反馈提交失败'))));
      }
    }
  } finally {
    controller.dispose();
  }
}
