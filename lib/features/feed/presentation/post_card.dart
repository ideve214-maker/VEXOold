import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../assistant/data/assistant_dto.dart';
import '../../assistant/state/assistant_controller.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/media/media_grid.dart';
import '../../../core/media/media_repository.dart';
import '../../../core/theme/vexo_theme.dart';
import '../../../shared/markdown_text.dart';
import '../../activities/activity_cards.dart';
import '../../activities/data/activities_dto.dart';
import '../data/post_dto.dart';
import 'post_action_bar.dart';
import 'post_menu.dart';
import 'repost_embed.dart';
import '../../../core/i18n/i18n.dart';

const _aud = {
  'public': '公开',
  'followers': '仅粉丝',
  'friends': '仅好友',
  'self': '仅自己',
};

class PostTextParts {
  PostTextParts(this.text, this.images, this.links);
  final String text;
  final List<MediaRef> images;
  final List<Uri> links;
  factory PostTextParts.parse(String input) {
    final images = <MediaRef>[], links = <Uri>[];
    bool image(Uri u) =>
        RegExp(
          r'\.(png|jpe?g|gif|webp|bmp|avif)$',
          caseSensitive: false,
        ).hasMatch(u.path) ||
        RegExp(
          r'^(i\.imgur\.com|i\.v2ex\.co|cdn\.v2ex\.com|imgur\.la|pbs\.twimg\.com|i\.loli\.net|s2\.loli\.net|tvax\d\.sinaimg\.cn|wx\d\.sinaimg\.cn)$',
          caseSensitive: false,
        ).hasMatch(u.host);
    String? accept(String raw, {bool forceImage = false}) {
      final u = Uri.tryParse(raw);
      if (u == null ||
          u.scheme != 'https' ||
          u.host.isEmpty ||
          u.userInfo.isNotEmpty ||
          u.queryParameters.keys.any(
            (k) => const {
              'token',
              'access_token',
              'refresh_token',
              'authorization',
            }.contains(k.toLowerCase()),
          )) {
        return null;
      }
      if (forceImage || image(u)) {
        if (images.length < 9 && !images.any((m) => m.url == raw)) {
          images.add(MediaRef(url: raw, kind: 'image'));
        }
      } else if (!links.contains(u)) {
        links.add(u);
      }
      return '';
    }

    var text = input.replaceAllMapped(
      RegExp(
        r'!\[[^\]\n]*\]\(\s*<?(https://[^\s)>]+)>?\s*\)',
        caseSensitive: false,
      ),
      (m) => accept(m[1]!, forceImage: true) ?? m[0]!,
    );
    text = text.replaceAllMapped(
      RegExp(
        r'\[([^\]\n]+)\]\(\s*(https://[^\s)]+)\s*\)',
        caseSensitive: false,
      ),
      (m) => accept(m[2]!) != null ? m[1]! : m[0]!,
    );
    text = text.replaceAllMapped(
      RegExp(r'https://[^\s<>"）)\]】，。；！？、]+', caseSensitive: false),
      (m) => accept(m[0]!) ?? m[0]!,
    );
    return PostTextParts(text.trim(), images, links);
  }
}

class PostAvatar extends StatelessWidget {
  const PostAvatar({
    super.key,
    required this.binding,
    required this.post,
    this.size = 40,
  });
  final CdBinding binding;
  final PostDto post;
  final double size;
  @override
  Widget build(BuildContext context) {
    final raw = authorField(post.author, 'avatar');
    final vip = authorField(post.author, 'vip') == true;
    Object? image;
    if (raw is Map) {
      image = raw['path'] ?? raw['image'] ?? raw['url'];
    } else if (raw is String) {
      image = raw;
    }
    final m = MediaRef.parse(image);
    final name = authorName(post);
    final letter = raw is Map && str(raw['letter']).isNotEmpty
        ? str(raw['letter'])
        : name.isEmpty
        ? '用'
        : String.fromCharCode(name.runes.first);
    // AI/internal is intentionally NOT an avatar decoration.
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: vip ? Border.all(color: VexoColors.vip, width: 2) : null,
        color: VexoColors.surface3,
      ),
      clipBehavior: Clip.antiAlias,
      child: m != null
          ? MediaImage(repository: binding.media, media: m)
          : Center(
              child: Text(
                letter,
                maxLines: 1,
                style: TextStyle(fontSize: size * .43),
              ),
            ),
    );
  }
}

class PostCard extends StatelessWidget {
  const PostCard({
    super.key,
    required this.binding,
    required this.post,
    required this.onOpen,
    required this.onComment,
    this.boosted = false,
    this.detail = false,
  });
  final CdBinding binding;
  final PostDto post;
  final void Function(String) onOpen;
  final VoidCallback onComment;
  final bool boosted, detail;

  static List<MediaRef> mediaFor(PostDto post, PostTextParts parts) {
    final seen = <String>{};
    return [
      ...MediaRef.list(post.media),
      ...parts.images,
    ].where((m) => seen.add(m.id ?? m.url ?? '')).toList();
  }

  static String meta(PostDto p) {
    final tags = p.tagged;
    return [
      if (str(p.mood).isNotEmpty && p.mood != '__nova_story__') str(p.mood),
      if (str(p.location).isNotEmpty) '📍 ${p.location}',
      if (tags.isNotEmpty) trf('{0} 位好友', [tags.length]),
    ].join(' · ');
  }

  static double textHeight(
    String text,
    double width,
    TextScaler scale, {
    int? maxLines,
  }) {
    if (text.isEmpty) return 0;
    final painter = TextPainter(
      text: TextSpan(
        text: MarkdownText.plain(text),
        style: const TextStyle(fontSize: 16, height: 1.5),
      ),
      textDirection: TextDirection.ltr,
      textScaler: scale,
      maxLines: maxLines,
      ellipsis: maxLines == null ? null : '…',
    )..layout(maxWidth: math.max(1, width));
    final h = painter.height.ceilToDouble();
    painter.dispose();
    return h;
  }

  static double extent(
    PostDto p,
    CdBinding binding,
    double width,
    double viewport,
    TextScaler scale, {
    bool detail = false,
  }) {
    final inner = math.max(1.0, width - 32);
    final parts = PostTextParts.parse(p.text);
    final media = mediaFor(p, parts);
    final ref = CdRepostRef.of(p, binding);
    final s = math.max(1.0, scale.scale(12) / 12);
    final header = math.max(48.0, 42 * s);
    return 8 +
        16 +
        header +
        8 +
        textHeight(parts.text, inner, scale) +
        (parts.text.isEmpty ? 0 : 8) +
        (meta(p).isEmpty ? 0 : 28 * s) +
        (media.isEmpty
            ? 0
            : MediaGrid.heightFor(media, inner, viewport, detail: detail) + 8) +
        parts.links.length * 44 +
        (ref == null
            ? 0
            : RepostEmbed.extent(ref, binding, inner, viewport, s) + 8) +
        (p.poll != null
            ? pollCardHeight(PollDto.fromJson(p.poll!), s) + 8
            : p.activity != null
            ? activityCardHeight(s) + 8
            : 0) +
        48 +
        8;
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, box) {
      final parts = PostTextParts.parse(post.text);
      final media = mediaFor(post, parts);
      final ref = CdRepostRef.of(post, binding);
      final scale = MediaQuery.textScalerOf(context);
      final s = math.max(1.0, scale.scale(12) / 12);
      final viewport = MediaQuery.sizeOf(context).height;
      final inner = box.maxWidth - 32;
      final audience = str(post.audienceLabel).isNotEmpty
          ? str(post.audienceLabel)
          : _aud[post.audience] ?? (post.isPublic == false ? '非公开' : '公开');
      final top = [
        timeLabel(post.createdAt),
        str(post.sourceLabel).isNotEmpty ? str(post.sourceLabel) : audience,
        if (post.edited == true) '已编辑',
        if (boosted) '曝光中',
      ].where((v) => v.isNotEmpty).join(' · ');
      final total = extent(
        post,
        binding,
        box.maxWidth,
        viewport,
        scale,
        detail: detail,
      );
      return SizedBox(
        height: total,
        child: Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Material(
            color: VexoColors.surface,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(
                    height: math.max(48.0, 42 * s),
                    child: Row(
                      children: [
                        InkWell(
                          onTap: binding.onUser == null
                              ? null
                              : () => binding.onUser!(authorId(post)),
                          child: PostAvatar(binding: binding, post: post),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: InkWell(
                            onTap: binding.onUser == null
                                ? null
                                : () => binding.onUser!(authorId(post)),
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  authorName(post),
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w600,
                                    fontSize: 15,
                                  ),
                                ),
                                Text(
                                  top,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: VexoColors.secondary,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                        PostMenu(binding: binding, post: post),
                      ],
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (parts.text.isNotEmpty) ...[
                    SizedBox(
                      height: textHeight(parts.text, inner, scale),
                      child: InkWell(
                        onTap: detail ? null : () => onOpen(post.id.toString()),
                        child: _AutoTranslateText(
                          postId: post.id.toString(),
                          text: parts.text,
                        ),
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  if (meta(post).isNotEmpty)
                    SizedBox(
                      height: 28 * s,
                      child: Text(
                        meta(post),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: VexoColors.secondary,
                          fontSize: 13,
                        ),
                      ),
                    ),
                  if (media.isNotEmpty) ...[
                    MediaGrid(
                      repository: binding.media,
                      media: media,
                      detail: detail,
                      onMore: () => onOpen(post.id.toString()),
                    ),
                    const SizedBox(height: 8),
                  ],
                  for (final link in parts.links)
                    SizedBox(
                      height: 44,
                      child: OutlinedButton(
                        onPressed: () => launchUrl(
                          link,
                          mode: LaunchMode.externalApplication,
                        ),
                        child: Row(
                          children: [
                            const Icon(Icons.link, size: 18),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                link.host,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  if (ref != null) ...[
                    SizedBox(
                      height: RepostEmbed.extent(
                        ref,
                        binding,
                        inner,
                        viewport,
                        s,
                      ),
                      child: RepostEmbed(
                        binding: binding,
                        reference: ref,
                        onOpen: onOpen,
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  if (post.poll != null) ...[
                    SizedBox(
                      height: pollCardHeight(PollDto.fromJson(post.poll!), s),
                      child: PollCardView(poll: PollDto.fromJson(post.poll!)),
                    ),
                    const SizedBox(height: 8),
                  ] else if (post.activity != null) ...[
                    SizedBox(
                      height: activityCardHeight(s),
                      child: ActivityCardView(
                        activity: ActivityDto.fromJson(post.activity!),
                      ),
                    ),
                    const SizedBox(height: 8),
                  ],
                  SizedBox(
                    height: 48,
                    child: PostActionBar(
                      binding: binding,
                      post: post,
                      onComment: onComment,
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
              ),
            ),
          ),
        ),
      );
    },
  );
}

/// 自动翻译开时，外文帖子就地显示译文，可切回原文（照旧版）。
class _AutoTranslateText extends ConsumerStatefulWidget {
  const _AutoTranslateText({required this.postId, required this.text});
  final String postId;
  final String text;
  @override
  ConsumerState<_AutoTranslateText> createState() => _AutoTranslateTextState();
}

class _AutoTranslateTextState extends ConsumerState<_AutoTranslateText> {
  String? _translated;
  bool _showOriginal = false;
  bool _requested = false;

  @override
  Widget build(BuildContext context) {
    bool on;
    try {
      on = ref.watch(autoTranslateProvider);
    } on StateError {
      return MarkdownText(widget.text);
    }
    if (on && !_requested && needsAutoTranslate(widget.text)) {
      _requested = true;
      WidgetsBinding.instance.addPostFrameCallback((_) async {
        final r = await ref.read(assistantControllerProvider).translate(
              'post:${widget.postId}',
              widget.text,
              scene: TranslateScene.post,
            );
        if (mounted && r != null) setState(() => _translated = r.text);
      });
    }
    if (!on) _requested = false;
    final showTr = on && _translated != null && !_showOriginal;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Flexible(
          child: MarkdownText(
            showTr ? _translated! : widget.text,
            overflow: TextOverflow.fade,
          ),
        ),
        if (on && _translated != null)
          GestureDetector(
            onTap: () => setState(() => _showOriginal = !_showOriginal),
            child: Text(
              showTr ? '已翻译 · 查看原文' : '原文 · 查看翻译',
              style: const TextStyle(fontSize: 12, color: VexoColors.accent),
            ),
          ),
      ],
    );
  }
}
