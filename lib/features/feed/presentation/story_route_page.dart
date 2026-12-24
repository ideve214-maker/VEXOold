import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';

import '../../../core/cd/cd_binding.dart';
import 'story_page.dart';
import 'story_strip.dart';

/// /story/:id 路由页：深链打开单条日常。信息流内打开仍走 root
/// Navigator push 的 StoryPage（带同作者分组与后续组）；路由页只有
/// 单条数据，按单组呈现，已读状态与 StoryStrip 共用 StorySeenStore。
class StoryRoutePage extends StatefulWidget {
  const StoryRoutePage({
    super.key,
    required this.binding,
    required this.postId,
  });
  final CdBinding binding;
  final String postId;

  @override
  State<StoryRoutePage> createState() => _StoryRoutePageState();
}

class _StoryRoutePageState extends State<StoryRoutePage> {
  bool _loading = true;
  bool _missing = false;
  Set<String> _seen = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final store = StorySeenStore(widget.binding.accountId);
    try {
      _seen = await store.read();
      if (widget.binding.postOf(widget.postId) == null) {
        final post = await widget.binding.fetchPost(widget.postId);
        if (post == null) _missing = true;
      }
    } catch (_) {
      _missing = widget.binding.postOf(widget.postId) == null;
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final post = widget.binding.postOf(widget.postId);
    if (_loading && post == null) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    if (_missing || post == null || !isStory(post)) {
      return Scaffold(
        appBar: AppBar(title: Text(tr('日常'))),
        body: Center(child: Text(tr('日常不存在'))),
      );
    }
    final store = StorySeenStore(widget.binding.accountId);
    return StoryPage(
      binding: widget.binding,
      group: StoryGroup(authorId(post), [post], _seen.contains(widget.postId)),
      seen: _seen,
      onSeen: (id) {
        if (_seen.add(id)) store.write(_seen).catchError((_) {});
      },
    );
  }
}
