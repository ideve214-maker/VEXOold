import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../feed/data/post_dto.dart';
import 'profile_widgets.dart';
import 'state/profile_controller.dart';

/// 作者帖子两档（全部/照片）。分页 cursor 透传；照片档本地过滤 media。
/// 列表单条呈现，加载更多追加不重置滚动位置。
class AuthorPostsSection extends ConsumerStatefulWidget {
  const AuthorPostsSection({super.key, required this.userId});

  final String userId;

  @override
  ConsumerState<AuthorPostsSection> createState() => _AuthorPostsSectionState();
}

class _AuthorPostsSectionState extends ConsumerState<AuthorPostsSection> {
  int _tab = 0;
  List<PostDto> _posts = const [];
  String? _cursor;
  bool _loading = false;
  bool _loaded = false;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load({bool more = false}) async {
    if (_loading) return;
    setState(() => _loading = true);
    final response = await ref
        .read(profileControllerProvider)
        .loadAuthorPosts(widget.userId, cursor: more ? _cursor : null);
    if (!mounted) return;
    setState(() {
      _loading = false;
      _loaded = true;
      if (response == null) {
        _failed = !more;
      } else {
        _failed = false;
        _cursor = response.nextCursor;
        if (more) {
          final seen = {for (final p in _posts) p.id};
          _posts = [
            ..._posts,
            for (final p in response.posts)
              if (!seen.contains(p.id)) p,
          ];
        } else {
          _posts = response.posts;
        }
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final photoPosts = [
      for (final p in _posts)
        if (p.media.isNotEmpty) p,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SegmentBar(
          labels: const ['全部', '照片'],
          selected: _tab,
          onChanged: (i) => setState(() => _tab = i),
        ),
        const Divider(height: 1),
        if (!_loaded && _loading)
          const Padding(
            padding: EdgeInsets.all(32),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (_failed)
          StateMessage(text: '帖子加载失败', onRetry: () => _load())
        else if (_tab == 0)
          _allList()
        else
          _photoGrid(photoPosts),
        if (_cursor != null)
          Padding(
            padding: const EdgeInsets.all(16),
            child: OutlinedButton(
              onPressed: _loading ? null : () => _load(more: true),
              child: Text(_loading ? '加载中' : '加载更多'),
            ),
          ),
      ],
    );
  }

  Widget _allList() {
    if (_posts.isEmpty) {
      return const Padding(
        padding: EdgeInsets.all(32),
        child: StateMessage(text: '暂无帖子'),
      );
    }
    return Column(
      children: [
        for (final post in _posts) ...[
          SimplePostRow(
            post: post,
            onTap: () => context.push('/post/${post.id}'),
          ),
          const SizedBox(height: VexoMetrics.cardGap),
        ],
      ],
    );
  }

  Widget _photoGrid(List<PostDto> photoPosts) {
    if (photoPosts.isEmpty) {
      return const Padding(
        padding: EdgeInsets.all(32),
        child: StateMessage(text: '暂无照片'),
      );
    }
    // 每帖取首张媒体做网格；点击进帖子详情。
    return GridView.builder(
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      padding: const EdgeInsets.all(2),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 3,
        mainAxisSpacing: 2,
        crossAxisSpacing: 2,
      ),
      itemCount: photoPosts.length,
      itemBuilder: (context, i) {
        final post = photoPosts[i];
        final url = mediaItemUrl(post.media.first);
        return InkWell(
          onTap: () => context.push('/post/${post.id}'),
          child: url == null
              ? const ColoredBox(
                  color: VexoColors.surface2,
                  child: Icon(Icons.image_outlined, color: VexoColors.tertiary),
                )
              : Image.network(
                  url,
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) => const ColoredBox(
                    color: VexoColors.surface2,
                    child: Icon(
                      Icons.image_outlined,
                      color: VexoColors.tertiary,
                    ),
                  ),
                ),
        );
      },
    );
  }
}
