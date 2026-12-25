import 'package:flutter/material.dart';

import '../../core/theme/vexo_theme.dart';
import '../feed/data/post_dto.dart';
import '../profile/profile_widgets.dart';
import 'data/cocreation_dto.dart';
import '../../core/i18n/i18n.dart';

/// 阶段4 共创页面共享组件。深色、文案只写事实、最小点击 48dp。

class FactChip extends StatelessWidget {
  const FactChip({super.key, required this.label, this.accent = false});

  final String label;
  final bool accent;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
    decoration: BoxDecoration(
      color: VexoColors.surface3,
      borderRadius: BorderRadius.circular(8),
      border: accent ? Border.all(color: VexoColors.accent) : null,
    ),
    child: Text(
      label,
      style: TextStyle(
        fontSize: 11,
        color: accent ? VexoColors.accent : VexoColors.secondary,
      ),
    ),
  );
}

class AuthorLine extends StatelessWidget {
  const AuthorLine({super.key, required this.author, this.trailing});

  final AuthorDto? author;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) {
    final a = author ?? const AuthorDto(id: '');
    return Row(
      children: [
        VexoAvatar.author(a, size: 32),
        const SizedBox(width: 8),
        Flexible(
          child: Text(
            a.displayLabel,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
          ),
        ),
        if (a.vip) ...[const SizedBox(width: 6), const VipChip()],
        if (a.officialInternalLabel != null) ...[
          const SizedBox(width: 6),
          const OfficialChip(),
        ],
        if (trailing != null) ...[const Spacer(), trailing!],
      ],
    );
  }
}

/// 技能交换卡：分类、我会、我想要、状态。
class ExchangeCard extends StatelessWidget {
  const ExchangeCard({super.key, required this.post, this.onTap});

  final ExchangePostDto post;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final x = post;
    return Material(
      color: VexoColors.surface,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AuthorLine(
                author: x.author,
                trailing: Wrap(
                  spacing: 6,
                  children: [
                    FactChip(label: x.category.label),
                    if (!x.isOpen) const FactChip(label: '已关闭'),
                    if (x.mine) const FactChip(label: '我的'),
                    if (x.pending) const FactChip(label: '发布中'),
                  ],
                ),
              ),
              const SizedBox(height: 10),
              _line('我会', x.offers),
              const SizedBox(height: 6),
              _line('我想要', x.wants),
              if (x.note != null && x.note!.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  x.note!,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 13,
                    color: VexoColors.secondary,
                    height: 1.45,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  Widget _line(String label, String value) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      SizedBox(
        width: 52,
        child: Text(
          label,
          style: const TextStyle(fontSize: 13, color: VexoColors.tertiary),
        ),
      ),
      Expanded(
        child: Text(
          value,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 15, height: 1.45),
        ),
      ),
    ],
  );
}

/// 共创项目卡：标题、目标、状态、成员/上限、技能、进度。
class ProjectCard extends StatelessWidget {
  const ProjectCard({super.key, required this.project, this.onTap});

  final ProjectDto project;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = project;
    return Material(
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
                  Expanded(
                    child: Text(
                      p.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  FactChip(label: p.status.label, accent: p.isOpen),
                ],
              ),
              if (p.goal.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  p.goal,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 14, height: 1.45),
                ),
              ],
              const SizedBox(height: 10),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: [
                  FactChip(label: trf('成员 {0}/{1}', [p.memberCount, p.capacity])),
                  if (p.isOwner) const FactChip(label: '我发起的'),
                  if (p.myStatus == ProjectMyStatus.requested)
                    const FactChip(label: '已申请'),
                  if (p.isMember && !p.isOwner) const FactChip(label: '已加入'),
                  for (final skill in p.skills.take(4)) FactChip(label: skill),
                ],
              ),
              if (p.progress.total > 0) ...[
                const SizedBox(height: 10),
                LinearProgressIndicator(
                  value: p.progress.percent.clamp(0, 100) / 100,
                  minHeight: 6,
                  backgroundColor: VexoColors.surface3,
                  color: VexoColors.accent,
                ),
                const SizedBox(height: 4),
                Text(
                  trf('任务 {0}/{1}', [p.progress.done, p.progress.total]),
                  style: const TextStyle(
                    fontSize: 12,
                    color: VexoColors.tertiary,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// 横向筛选 chips（分类/状态）。选中态明确，最小点击 48dp。
class FilterChips<T> extends StatelessWidget {
  const FilterChips({
    super.key,
    required this.options,
    required this.selected,
    required this.onChanged,
  });

  /// (值, 文案)；值 null = 全部。
  final List<(T?, String)> options;
  final T? selected;
  final ValueChanged<T?> onChanged;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 56,
    child: ListView.separated(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
      itemCount: options.length,
      separatorBuilder: (_, __) => const SizedBox(width: 8),
      itemBuilder: (context, i) {
        final (value, label) = options[i];
        final isSelected = value == selected;
        return ChoiceChip(
          label: Text(label),
          selected: isSelected,
          onSelected: (_) => onChanged(value),
          showCheckmark: false,
          labelStyle: TextStyle(
            fontSize: 13,
            color: isSelected ? VexoColors.onAccent : VexoColors.secondary,
          ),
          selectedColor: VexoColors.accent,
          backgroundColor: VexoColors.surface2,
          side: const BorderSide(color: VexoColors.line),
          materialTapTargetSize: MaterialTapTargetSize.padded,
        );
      },
    ),
  );
}
