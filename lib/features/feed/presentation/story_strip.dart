import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../../../core/cd/cd_binding.dart';
import '../../feed/data/post_dto.dart';
import 'story_page.dart';
import 'post_card.dart';
import 'story_editor.dart';

class StoryGroup {
  const StoryGroup(this.author, this.posts, this.seen);
  final String author;
  final List<PostDto> posts;
  final bool seen;
}

class StorySeenStore {
  StorySeenStore(this.account, {Future<Directory> Function()? directory})
    : _directory = directory ?? getApplicationSupportDirectory;
  final String account;
  final Future<Directory> Function() _directory;
  Future<File> _file() async => File(
    p.join(
      (await _directory()).path,
      'vexo_story_seen_${base64Url.encode(utf8.encode(account))}.json',
    ),
  );
  Future<Set<String>> read() async {
    try {
      return (jsonDecode(await (await _file()).readAsString()) as List)
          .whereType<String>()
          .toSet();
    } catch (_) {
      return {};
    }
  }

  Future<void> write(Set<String> seen) async {
    final ids = seen.toList();
    await (await _file()).writeAsString(
      jsonEncode(ids.skip(ids.length > 400 ? ids.length - 400 : 0).toList()),
    );
  }
}

List<StoryGroup> groupStories(
  Iterable<PostDto> posts,
  Set<String> seen,
  String account, {
  DateTime? now,
}) {
  final today = now ?? DateTime.now();
  final groups = <String, List<PostDto>>{};
  for (final post in posts) {
    if (!isStory(post)) continue;
    final date = createdDate(post.createdAt);
    if (date != null && today.difference(date) >= const Duration(hours: 24)) {
      continue;
    }
    groups.putIfAbsent(authorId(post), () => []).add(post);
  }
  final list = groups.entries.map((e) {
    e.value.sort(
      (a, b) => (createdDate(a.createdAt)?.millisecondsSinceEpoch ?? 0)
          .compareTo(createdDate(b.createdAt)?.millisecondsSinceEpoch ?? 0),
    );
    return StoryGroup(
      e.key,
      e.value,
      e.value.every((x) => seen.contains(x.id.toString())),
    );
  }).toList();
  list.sort((a, b) {
    if (a.author == account) return -1;
    if (b.author == account) return 1;
    if (a.seen != b.seen) return a.seen ? 1 : -1;
    return (createdDate(b.posts.last.createdAt)?.millisecondsSinceEpoch ?? 0)
        .compareTo(
          createdDate(a.posts.last.createdAt)?.millisecondsSinceEpoch ?? 0,
        );
  });
  return list;
}

class StoryStrip extends StatefulWidget {
  const StoryStrip({super.key, required this.binding, required this.ids});
  final CdBinding binding;
  final List<String> ids;
  @override
  State<StoryStrip> createState() => _StoryStripState();
}

class _StoryStripState extends State<StoryStrip> {
  late final store = StorySeenStore(widget.binding.accountId);
  Set<String> seen = {};
  @override
  void initState() {
    super.initState();
    store.read().then((s) {
      if (mounted) setState(() => seen = s);
    });
  }

  Future<void> _open(StoryGroup group, List<StoryGroup> groups) async {
    await Navigator.of(context, rootNavigator: true).push(
      MaterialPageRoute<void>(
        builder: (_) => StoryPage(
          binding: widget.binding,
          group: group,
          followingGroups: groups
              .skip(groups.indexOf(group) + 1)
              .where((g) => g.author != widget.binding.accountId && !g.seen)
              .toList(),
          seen: seen,
          onSeen: (id) {
            if (seen.add(id)) {
              store.write(seen).catchError((_) {});
              if (mounted) setState(() {});
            }
          },
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final posts = widget.ids.map(widget.binding.postOf).whereType<PostDto>();
    final groups = groupStories(posts, seen, widget.binding.accountId);
    return SizedBox(
      height: 104,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        children: [
          _StoryButton(
            label: '发日常',
            letter: '+',
            onTap: () => Navigator.of(context, rootNavigator: true).push(
              MaterialPageRoute(
                builder: (_) => StoryEditor(binding: widget.binding),
              ),
            ),
            seen: false,
          ),
          for (final group in groups)
            _StoryButton(
              label: group.author == widget.binding.accountId
                  ? '我的日常'
                  : authorName(group.posts.last),
              letter: authorName(group.posts.last).isEmpty
                  ? '用'
                  : String.fromCharCode(
                      authorName(group.posts.last).runes.first,
                    ),
              avatar: PostAvatar(
                binding: widget.binding,
                post: group.posts.last,
                size: 58,
              ),
              onTap: () => _open(group, groups),
              seen: group.seen,
            ),
        ],
      ),
    );
  }
}

class _StoryButton extends StatelessWidget {
  const _StoryButton({
    required this.label,
    required this.letter,
    required this.onTap,
    required this.seen,
    this.avatar,
  });
  final String label, letter;
  final VoidCallback onTap;
  final bool seen;
  final Widget? avatar;
  @override
  Widget build(BuildContext context) => SizedBox(
    width: 86,
    child: InkWell(
      onTap: onTap,
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Container(
            padding: const EdgeInsets.all(2),
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              border: Border.all(
                color: seen
                    ? Colors.grey
                    : Theme.of(context).colorScheme.primary,
                width: 2,
              ),
            ),
            child:
                avatar ??
                CircleAvatar(
                  radius: 29,
                  child: Text(letter, style: const TextStyle(fontSize: 22)),
                ),
          ),
          const SizedBox(height: 4),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 12),
          ),
        ],
      ),
    ),
  );
}
