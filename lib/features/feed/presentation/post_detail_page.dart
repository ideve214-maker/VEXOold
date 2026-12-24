import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import '../../../core/cd/cd_binding.dart';
import '../../comments/state/comments_controller.dart';
import '../../comments/presentation/comment_list.dart';
import '../../comments/presentation/comment_composer.dart';
import '../data/post_dto.dart';
import 'post_card.dart';

class PostDetailPage extends StatefulWidget {
  const PostDetailPage({
    super.key,
    required this.binding,
    required this.postId,
  });
  final CdBinding binding;
  final String postId;
  @override
  State<PostDetailPage> createState() => _PostDetailPageState();
}

class _PostDetailPageState extends State<PostDetailPage> {
  late final comments = CommentsController(
    binding: widget.binding,
    postId: widget.postId,
  );
  late final Listenable entity = widget.binding.postChanges(widget.postId);
  bool _loading = true, _missing = false;
  String? _error;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final p = await widget.binding.fetchPost(widget.postId);
      if (!mounted) return;
      setState(() {
        _missing = p == null;
        _error = null;
      });
      if (p != null) await comments.load();
    } catch (_) {
      if (mounted) setState(() => _error = '帖子加载失败');
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  void dispose() {
    comments.dispose();
    super.dispose();
  }

  void _open(String id) {
    if (id != widget.postId) {
      Navigator.of(context, rootNavigator: true).push(
        MaterialPageRoute<void>(
          builder: (_) => PostDetailPage(binding: widget.binding, postId: id),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(tr('帖子'))),
    body: ListenableBuilder(
      listenable: Listenable.merge([entity, comments]),
      builder: (context, _) {
        final PostDto? post = widget.binding.postOf(widget.postId);
        if (_missing || comments.deletedPost) {
          return Center(child: Text(tr('帖子不存在')));
        }
        if (post == null) {
          return Center(
            child: _loading
                ? const CircularProgressIndicator()
                : TextButton(onPressed: _load, child: Text(_error ?? '加载帖子')),
          );
        }
        return Column(
          children: [
            Expanded(
              child: ListView(
                key: PageStorageKey('detail:${widget.postId}'),
                children: [
                  if (_error != null)
                    TextButton(onPressed: _load, child: Text(_error!)),
                  PostCard(
                    binding: widget.binding,
                    post: post,
                    detail: true,
                    onOpen: _open,
                    onComment: () => FocusScope.of(context).nextFocus(),
                  ),
                  CommentList(controller: comments),
                ],
              ),
            ),
            CommentComposer(controller: comments),
          ],
        );
      },
    ),
  );
}
