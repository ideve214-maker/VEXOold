import 'dart:async';
import '../../../core/i18n/i18n.dart';
import 'package:flutter/material.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/media/media_repository.dart';
import '../../../core/media/media_grid.dart';
import 'story_strip.dart';
import 'post_card.dart';

class StoryPage extends StatefulWidget {
  const StoryPage({
    super.key,
    required this.binding,
    required this.group,
    required this.seen,
    required this.onSeen,
    this.followingGroups = const [],
  });
  final CdBinding binding;
  final StoryGroup group;
  final List<StoryGroup> followingGroups;
  final Set<String> seen;
  final void Function(String) onSeen;
  @override
  State<StoryPage> createState() => _StoryPageState();
}

class _StoryPageState extends State<StoryPage> with WidgetsBindingObserver {
  int _index = 0;
  int _groupIndex = 0;
  late final List<StoryGroup> _groups = [
    widget.group,
    ...widget.followingGroups,
  ];
  StoryGroup get _group => _groups[_groupIndex];
  Timer? _timer;
  Timer? _progressTimer;
  Duration _remaining = const Duration(seconds: 5);
  DateTime? _started;
  bool _paused = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final unread = _group.posts.indexWhere(
      (p) => !widget.seen.contains(p.id.toString()),
    );
    _index = unread < 0 ? 0 : unread;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _start();
    });
  }

  bool get _video =>
      MediaRef.list(_group.posts[_index].media).firstOrNull?.video ?? false;
  void _start() {
    widget.onSeen(_group.posts[_index].id.toString());
    _remaining = const Duration(seconds: 5);
    _resume();
  }

  void _resume() {
    if (_paused || _video || _started != null) return;
    _started = DateTime.now();
    _progressTimer?.cancel();
    _progressTimer = Timer.periodic(const Duration(milliseconds: 80), (_) {
      if (mounted) setState(() {});
    });
    _timer = Timer(_remaining, _next);
  }

  void _pause() {
    _timer?.cancel();
    _progressTimer?.cancel();
    if (_started != null) {
      _remaining -= (DateTime.now().difference(_started!));
      if (_remaining.isNegative) _remaining = Duration.zero;
      _started = null;
    }
  }

  void _next() {
    if (!mounted) return;
    _pause();
    if (_index + 1 >= _group.posts.length) {
      var next = _groupIndex + 1;
      while (next < _groups.length &&
          _groups[next].posts.every(
            (p) => widget.seen.contains(p.id.toString()),
          )) {
        next++;
      }
      if (next == _groups.length) {
        Navigator.pop(context);
        return;
      }
      setState(() {
        _groupIndex = next;
        _index = _group.posts.indexWhere(
          (p) => !widget.seen.contains(p.id.toString()),
        );
      });
    } else {
      setState(() => _index++);
    }
    _start();
  }

  void _previous() {
    if (_index == 0) return;
    _pause();
    setState(() => _index--);
    _start();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    _paused = s != AppLifecycleState.resumed;
    if (_paused) {
      _pause();
    } else {
      _resume();
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _progressTimer?.cancel();
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final post = _group.posts[_index];
    final media = MediaRef.list(post.media).firstOrNull;
    return Scaffold(
      backgroundColor: Colors.black,
      body: SafeArea(
        child: Column(
          children: [
            Row(
              children: [
                for (var i = 0; i < _group.posts.length; i++)
                  Expanded(
                    child: Padding(
                      padding: const EdgeInsets.all(2),
                      child: LinearProgressIndicator(
                        value: i < _index
                            ? 1
                            : i > _index
                            ? 0
                            : _video
                            ? null
                            : (1 -
                                      (_remaining -
                                                  (_started == null
                                                      ? Duration.zero
                                                      : DateTime.now()
                                                            .difference(
                                                              _started!,
                                                            )))
                                              .inMilliseconds /
                                          5000)
                                  .clamp(0.0, 1.0),
                      ),
                    ),
                  ),
              ],
            ),
            ListTile(
              leading: PostAvatar(
                binding: widget.binding,
                post: post,
                size: 36,
              ),
              title: Text(authorName(post)),
              subtitle: Text(timeLabel(post.createdAt)),
              trailing: IconButton(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.close),
                tooltip: tr('关闭'),
              ),
            ),
            Expanded(
              child: Stack(
                fit: StackFit.expand,
                children: [
                  if (media == null)
                    Center(
                      child: Padding(
                        padding: const EdgeInsets.all(24),
                        child: Text(
                          post.text,
                          style: const TextStyle(fontSize: 24),
                        ),
                      ),
                    )
                  else if (media.video)
                    MediaVideo(
                      key: ValueKey(post.id),
                      repository: widget.binding.media,
                      media: media,
                      autoplay: true,
                      onEnded: _next,
                    )
                  else
                    MediaImage(
                      repository: widget.binding.media,
                      media: media,
                      fit: BoxFit.contain,
                    ),
                  if (media != null && post.text.isNotEmpty)
                    Align(
                      alignment: Alignment.bottomCenter,
                      child: ColoredBox(
                        color: Colors.black54,
                        child: Padding(
                          padding: const EdgeInsets.all(12),
                          child: Text(post.text.toString()),
                        ),
                      ),
                    ),
                  if (media?.video != true)
                    Row(
                      children: [
                        Expanded(
                          child: GestureDetector(
                            behavior: HitTestBehavior.translucent,
                            onTap: _previous,
                            onLongPressStart: (_) {
                              _paused = true;
                              _pause();
                            },
                            onLongPressEnd: (_) {
                              _paused = false;
                              _resume();
                            },
                          ),
                        ),
                        Expanded(
                          child: GestureDetector(
                            behavior: HitTestBehavior.translucent,
                            onTap: _next,
                            onLongPressStart: (_) {
                              _paused = true;
                              _pause();
                            },
                            onLongPressEnd: (_) {
                              _paused = false;
                              _resume();
                            },
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                IconButton(
                  onPressed: _previous,
                  icon: const Icon(Icons.chevron_left),
                  tooltip: tr('上一条'),
                ),
                Text('${_index + 1} / ${_group.posts.length}'),
                IconButton(
                  onPressed: _next,
                  icon: const Icon(Icons.chevron_right),
                  tooltip: tr('下一条'),
                ),
                if (authorId(post) == widget.binding.accountId)
                  TextButton(
                    onPressed: () async {
                      try {
                        await widget.binding.actions.deletePost(
                          post.id.toString(),
                        );
                        if (context.mounted) Navigator.pop(context);
                      } catch (_) {
                        if (context.mounted) {
                          ScaffoldMessenger.of(
                            context,
                          ).showSnackBar(SnackBar(content: Text(tr('删除失败'))));
                        }
                      }
                    },
                    child: Text(tr('删除')),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
