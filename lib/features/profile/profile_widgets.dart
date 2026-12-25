import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';

import '../../core/network/api_client.dart';
import '../../core/theme/vexo_theme.dart';
import '../feed/data/post_dto.dart';
import 'data/profile_dto.dart';

/// 阶段3 页面共享组件。规格：实施与验收 2.5 设计系统。
/// 铁律：AI 内部账号头像不加 AI 角标；文案只写事实；
/// 最小点击 48dp；宽屏内容限宽居中。

/// 相对媒体路径拼 apiOrigin；绝对 http(s) 原样；其余返回 null 不加载。
String? resolveMediaUrl(String? raw) {
  final value = raw?.trim();
  if (value == null || value.isEmpty) return null;
  if (value.startsWith('//')) return 'https:$value';
  if (value.startsWith('http://47.239.0.90')) {
    return 'https://47.239.0.90${value.substring(16)}';
  }
  if (value.startsWith('https://') || value.startsWith('http://')) {
    return value;
  }
  if (value.startsWith('/')) return '$apiOrigin$value';
  return '$apiOrigin/$value';
}

Color parseAvatarColor(String? raw) {
  final hex = raw?.replaceFirst('#', '');
  if (hex != null && hex.length == 6) {
    final value = int.tryParse(hex, radix: 16);
    if (value != null) return Color(0xFF000000 | value);
  }
  return VexoColors.surface3;
}

/// 计数格式：null 显示「—」（未加载不显示假数），万级缩写。
String formatCount(int? value) {
  if (value == null) return '—';
  if (value >= 10000) {
    final wan = value / 10000;
    return trf('{0}万', [wan.toStringAsFixed(wan >= 100 ? 0 : 1)]);
  }
  return '$value';
}

/// 头像。VIP 金环装饰；不加任何 AI 角标。
class VexoAvatar extends StatelessWidget {
  const VexoAvatar({
    super.key,
    required this.size,
    this.image,
    this.letter,
    this.color,
    this.vip = false,
  });

  factory VexoAvatar.author(AuthorDto author, {double size = 40, Key? key}) =>
      VexoAvatar(
        key: key,
        size: size,
        image: author.avatarImage,
        letter: author.avatarLetter,
        color: author.avatarColor,
        vip: author.vip,
      );

  factory VexoAvatar.profile(
    ProfileDto profile, {
    double size = 80,
    Key? key,
  }) => VexoAvatar(
    key: key,
    size: size,
    image: profile.avatarImage,
    letter: profile.avatarLetter,
    color: profile.avatarColor,
    vip: profile.vip,
  );

  final double size;
  final String? image;
  final String? letter;
  final String? color;
  final bool vip;

  @override
  Widget build(BuildContext context) {
    final url = resolveMediaUrl(image);
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      color: parseAvatarColor(color),
      child: Text(
        (letter == null || letter!.isEmpty) ? '用' : letter!,
        style: TextStyle(
          fontSize: size * 0.42,
          fontWeight: FontWeight.w600,
          color: VexoColors.text,
        ),
      ),
    );
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        border: vip
            ? Border.all(color: VexoColors.vip, width: size >= 80 ? 3 : 2)
            : Border.all(color: VexoColors.line),
      ),
      child: ClipOval(
        child: url == null
            ? fallback
            : Image.network(
                url,
                width: size,
                height: size,
                fit: BoxFit.cover,
                errorBuilder: (_, __, ___) => fallback,
              ),
      ),
    );
  }
}

/// 宽屏限宽居中（Windows 自适应）；窄屏占满。
class WideContent extends StatelessWidget {
  const WideContent({super.key, required this.child, this.maxWidth = 760});

  final Widget child;
  final double maxWidth;

  @override
  Widget build(BuildContext context) => Align(
    alignment: Alignment.topCenter,
    child: ConstrainedBox(
      constraints: BoxConstraints(maxWidth: maxWidth),
      child: child,
    ),
  );
}

/// 事实性空状态/错误状态。无解释、无安慰话。
class StateMessage extends StatelessWidget {
  const StateMessage({super.key, required this.text, this.onRetry});

  final String text;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            text,
            textAlign: TextAlign.center,
            style: const TextStyle(color: VexoColors.secondary, fontSize: 14),
          ),
          if (onRetry != null) ...[
            const SizedBox(height: 12),
            OutlinedButton(onPressed: onRetry, child: Text(tr('重试'))),
          ],
        ],
      ),
    ),
  );
}

/// 用户行（好友/关注/搜索共用）。整行可点，右侧动作区独立。
class UserRow extends StatelessWidget {
  const UserRow({
    super.key,
    required this.author,
    this.subtitle,
    this.trailing,
    this.onTap,
  });

  final AuthorDto author;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final handle = author.username;
    final sub =
        subtitle ?? (handle == null || handle.isEmpty ? null : '@$handle');
    return Material(
      color: VexoColors.surface,
      child: InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 64),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: Row(
              children: [
                VexoAvatar.author(author, size: 48),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: [
                      Row(
                        children: [
                          Flexible(
                            child: Text(
                              author.displayLabel,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                fontSize: 15,
                                height: 20 / 15,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          if (author.vip) ...[
                            const SizedBox(width: 6),
                            const VipChip(),
                          ],
                          if (author.officialInternalLabel != null) ...[
                            const SizedBox(width: 6),
                            const OfficialChip(),
                          ],
                        ],
                      ),
                      if (sub != null)
                        Text(
                          sub,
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
                if (trailing != null) ...[const SizedBox(width: 8), trailing!],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class VipChip extends StatelessWidget {
  const VipChip({super.key});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
    decoration: BoxDecoration(
      color: VexoColors.surface3,
      borderRadius: BorderRadius.circular(8),
      border: Border.all(color: VexoColors.vip),
    ),
    child: const Text(
      'VIP',
      style: TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.w700,
        color: VexoColors.vip,
      ),
    ),
  );
}

/// 「官方内部账号」文字标签（badge == 'internal'，自己的主页不显示）。
class OfficialChip extends StatelessWidget {
  const OfficialChip({super.key});

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
    decoration: BoxDecoration(
      color: VexoColors.surface3,
      borderRadius: BorderRadius.circular(8),
    ),
    child: Text(tr('官方内部账号'),
      style: TextStyle(fontSize: 11, color: VexoColors.secondary),
    ),
  );
}

/// 分段标签栏（全部/照片、关注/粉丝、搜索分类）。
/// 单条切换不重建列表滚动位置（IndexedStack 由页面持有）。
class SegmentBar extends StatelessWidget {
  const SegmentBar({
    super.key,
    required this.labels,
    required this.selected,
    required this.onChanged,
  });

  final List<String> labels;
  final int selected;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) => Material(
    color: VexoColors.surface,
    child: Row(
      children: [
        for (var i = 0; i < labels.length; i++)
          Expanded(
            child: InkWell(
              onTap: () => onChanged(i),
              child: Semantics(
                selected: selected == i,
                button: true,
                child: Container(
                  constraints: const BoxConstraints(minHeight: 48),
                  alignment: Alignment.center,
                  padding: const EdgeInsets.symmetric(
                    horizontal: 4,
                    vertical: 10,
                  ),
                  decoration: BoxDecoration(
                    border: Border(
                      bottom: BorderSide(
                        width: 3,
                        color: selected == i
                            ? VexoColors.accent
                            : Colors.transparent,
                      ),
                    ),
                  ),
                  child: Text(
                    labels[i],
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: selected == i
                          ? FontWeight.w600
                          : FontWeight.w400,
                      color: selected == i
                          ? VexoColors.accent
                          : VexoColors.secondary,
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    ),
  );
}

/// 资料头：封面 180dp、头像 80dp、昵称 22sp、@handle、简介、计数。
/// 动作区（编辑/关注等）由页面注入，计数点击由页面注入。
class ProfileHeader extends StatelessWidget {
  const ProfileHeader({
    super.key,
    required this.profile,
    required this.isSelf,
    this.actions,
    this.onTapFollowing,
    this.onTapFollowers,
  });

  final ProfileDto profile;
  final bool isSelf;
  final Widget? actions;
  final VoidCallback? onTapFollowing;
  final VoidCallback? onTapFollowers;

  @override
  Widget build(BuildContext context) {
    final coverUrl = resolveMediaUrl(profile.cover);
    final handle = profile.username;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          height: 180,
          width: double.infinity,
          child: coverUrl == null
              ? const ColoredBox(color: VexoColors.surface2)
              : Image.network(
                  coverUrl,
                  fit: BoxFit.cover,
                  errorBuilder: (_, __, ___) =>
                      const ColoredBox(color: VexoColors.surface2),
                ),
        ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Transform.translate(
                offset: const Offset(0, -40),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    VexoAvatar.profile(profile, size: 80),
                    const Spacer(),
                    if (actions != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: actions,
                      ),
                  ],
                ),
              ),
              Transform.translate(
                offset: const Offset(0, -28),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Flexible(
                          child: Text(
                            profile.displayLabel,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 22,
                              height: 28 / 22,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        if (profile.vip) ...[
                          const SizedBox(width: 8),
                          const VipChip(),
                        ],
                        if (!isSelf &&
                            profile.officialInternalLabel != null) ...[
                          const SizedBox(width: 8),
                          const OfficialChip(),
                        ],
                      ],
                    ),
                    if (handle != null && handle.isNotEmpty)
                      Text(
                        '@$handle',
                        style: const TextStyle(
                          fontSize: 14,
                          color: VexoColors.secondary,
                        ),
                      ),
                    if (profile.bio != null && profile.bio!.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text(
                        profile.bio!,
                        style: const TextStyle(fontSize: 15, height: 1.45),
                      ),
                    ],
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        _Count(
                          value: profile.counts.posts,
                          label: '帖子',
                          onTap: null,
                        ),
                        const SizedBox(width: 20),
                        _Count(
                          value: profile.counts.followers,
                          label: '粉丝',
                          onTap: onTapFollowers,
                        ),
                        const SizedBox(width: 20),
                        _Count(
                          value: profile.counts.following,
                          label: '关注',
                          onTap: onTapFollowing,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Count extends StatelessWidget {
  const _Count({required this.value, required this.label, required this.onTap});

  final int? value;
  final String label;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final content = ConstrainedBox(
      constraints: const BoxConstraints(minHeight: 48),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            formatCount(value),
            style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
          ),
          const SizedBox(width: 4),
          Text(
            label,
            style: const TextStyle(fontSize: 13, color: VexoColors.secondary),
          ),
        ],
      ),
    );
    if (onTap == null) return content;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(8),
      child: content,
    );
  }
}

/// 简单帖子行（主页全部档/搜索帖子结果）。
/// 不依赖 post_card（ChatGPT 线在写），只呈现作者/正文/计数事实。
class SimplePostRow extends StatelessWidget {
  const SimplePostRow({super.key, required this.post, this.onTap});

  final PostDto post;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Material(
    color: VexoColors.surface,
    child: InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                VexoAvatar.author(post.author, size: 40),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    post.author.displayLabel,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                if (post.media.isNotEmpty)
                  Text(
                    trf('{0} 张媒体', [post.media.length]),
                    style: const TextStyle(
                      fontSize: 12,
                      color: VexoColors.tertiary,
                    ),
                  ),
              ],
            ),
            if (post.text.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text(
                post.text,
                maxLines: 4,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 15, height: 1.45),
              ),
            ],
            const SizedBox(height: 8),
            Text(
              trf('评论 {0} · 收藏 {1} · 转帖 {2}', [formatCount(post.commentCount), formatCount(post.bookmarkCount), formatCount(post.repostCount)]),
              style: const TextStyle(fontSize: 12, color: VexoColors.tertiary),
            ),
          ],
        ),
      ),
    ),
  );
}

/// 从帖子 media 原样透传项里提取图片地址（string 或 map 的 url/path/image/src）。
/// TODO media 细字段待样本定型（post_dto 透传），取不到返回 null 显示占位块。
String? mediaItemUrl(Object? item) {
  if (item is String) return resolveMediaUrl(item);
  if (item is Map) {
    for (final key in ['url', 'path', 'image', 'src', 'thumb']) {
      final value = item[key];
      if (value is String) {
        final url = resolveMediaUrl(value);
        if (url != null) return url;
      }
    }
  }
  return null;
}
