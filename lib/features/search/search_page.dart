import 'package:flutter/material.dart' hide SearchController;
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import 'data/search_dto.dart';
import 'state/search_controller.dart';

/// 全局搜索。防抖在 SearchController（300ms）；结果用户/帖子/社区三类，
/// 私聊内容不进服务端搜索（search_dto 铁律）。帖子用简单行呈现，
/// 不依赖 post_card（ChatGPT 线在写）。
class SearchPage extends ConsumerStatefulWidget {
  const SearchPage({super.key});

  @override
  ConsumerState<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends ConsumerState<SearchPage> {
  final _input = TextEditingController();
  int _tab = 0; // 0 全部 1 用户 2 帖子 3 社区

  @override
  void dispose() {
    _input.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final search = ref.watch(searchControllerProvider);
    final results = search.results;
    return Scaffold(
      appBar: AppBar(
        title: TextField(
          controller: _input,
          autofocus: true,
          textInputAction: TextInputAction.search,
          decoration: InputDecoration(
            hintText: tr('搜索用户、帖子、社区'),
            isDense: true,
            suffixIcon: _input.text.isEmpty
                ? null
                : IconButton(
                    tooltip: tr('清除'),
                    icon: const Icon(Icons.close, size: 20),
                    onPressed: () {
                      _input.clear();
                      ref.read(searchControllerProvider).clear();
                      setState(() {});
                    },
                  ),
          ),
          onChanged: (value) {
            setState(() {});
            if (phase == SessionPhase.signedIn) {
              ref.read(searchControllerProvider).onQueryChanged(value);
            }
          },
          onSubmitted: (value) {
            if (phase == SessionPhase.signedIn) {
              ref.read(searchControllerProvider).searchNow(value);
            }
          },
        ),
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : WideContent(child: _body(search, results)),
      ),
    );
  }

  Widget _body(SearchController search, SearchResults? results) {
    if (search.query.isEmpty) {
      return const StateMessage(text: '输入关键词搜索');
    }
    if (search.loading && results == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (results == null) {
      return StateMessage(
        text: search.error == null ? '无结果' : '搜索失败',
        onRetry: search.error == null
            ? null
            : () => ref.read(searchControllerProvider).searchNow(search.query),
      );
    }
    return Column(
      children: [
        SegmentBar(
          labels: [
            trf('全部 {0}', [results.total]),
            trf('用户 {0}', [results.users.length]),
            trf('帖子 {0}', [results.posts.length]),
            trf('社区 {0}', [results.communities.length]),
          ],
          selected: _tab,
          onChanged: (i) => setState(() => _tab = i),
        ),
        const Divider(height: 1),
        if (search.error != null)
          Padding(
            padding: EdgeInsets.fromLTRB(16, 8, 16, 0),
            child: Align(
              alignment: Alignment.centerLeft,
              child: Text(tr('搜索失败，显示上次结果'),
                style: TextStyle(fontSize: 12, color: VexoColors.warning),
              ),
            ),
          ),
        Expanded(
          child: results.isEmpty
              ? const StateMessage(text: '无结果')
              : ListView(
                  key: PageStorageKey('search.$_tab'),
                  children: [
                    if (_tab == 0 || _tab == 1) ..._userSection(results),
                    if (_tab == 0 || _tab == 2) ..._postSection(results),
                    if (_tab == 0 || _tab == 3) ..._communitySection(results),
                  ],
                ),
        ),
      ],
    );
  }

  List<Widget> _userSection(SearchResults results) {
    if (results.users.isEmpty) {
      return _tab == 1
          ? const [
              Padding(
                padding: EdgeInsets.all(32),
                child: StateMessage(text: '无用户结果'),
              ),
            ]
          : const [];
    }
    return [
      if (_tab == 0) const _SectionTitle('用户'),
      for (final user in results.users) ...[
        UserRow(author: user, onTap: () => context.push('/user/${user.id}')),
        const SizedBox(height: VexoMetrics.cardGap),
      ],
    ];
  }

  List<Widget> _postSection(SearchResults results) {
    if (results.posts.isEmpty) {
      return _tab == 2
          ? const [
              Padding(
                padding: EdgeInsets.all(32),
                child: StateMessage(text: '无帖子结果'),
              ),
            ]
          : const [];
    }
    return [
      if (_tab == 0) const _SectionTitle('帖子'),
      for (final post in results.posts) ...[
        SimplePostRow(
          post: post,
          onTap: () => context.push('/post/${post.id}'),
        ),
        const SizedBox(height: VexoMetrics.cardGap),
      ],
    ];
  }

  List<Widget> _communitySection(SearchResults results) {
    if (results.communities.isEmpty) {
      return _tab == 3
          ? const [
              Padding(
                padding: EdgeInsets.all(32),
                child: StateMessage(text: '无社区结果'),
              ),
            ]
          : const [];
    }
    return [
      if (_tab == 0) const _SectionTitle('社区'),
      for (final community in results.communities) ...[
        Material(
          color: VexoColors.surface,
          child: InkWell(
            onTap: () => context.push('/community/${community.id}'),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 64),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 8,
                ),
                child: Row(
                  children: [
                    const CircleAvatar(
                      radius: 24,
                      backgroundColor: VexoColors.surface3,
                      child: Icon(Icons.groups_outlined, size: 24),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(
                            community.name ?? community.id,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                          if (community.description != null)
                            Text(
                              community.description!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 13,
                                color: VexoColors.secondary,
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
        const SizedBox(height: VexoMetrics.cardGap),
      ],
    ];
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
    child: Text(
      text,
      style: const TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: VexoColors.secondary,
      ),
    ),
  );
}
