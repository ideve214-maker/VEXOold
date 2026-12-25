import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/i18n/i18n.dart';
import '../../core/theme/vexo_theme.dart';
import '../../core/cd/cd_binding.dart';
import '../../core/media/media_grid.dart';
import '../../core/media/media_repository.dart';
import '../chat/chat_widgets.dart';
import 'activities_page.dart' show activityStateLabel;
import 'data/activities_dto.dart';
import 'state/activities_controller.dart';

/// 帖子内投票卡（照 79_v2 pollCard）：未投可点选/多选提交，
/// 已投或截止显示结果条。高度固定公式供 PostCard.extent 对齐。
double pollCardHeight(PollDto poll, double s) {
  final can = poll.canVoteAt(DateTime.now().millisecondsSinceEpoch);
  return (28 + poll.options.length * 46 + (poll.allowMultiple && can ? 52 : 0) + 26) * s;
}

double activityCardHeight(double s) => 104 * s;

class PollCardView extends ConsumerStatefulWidget {
  const PollCardView({super.key, required this.poll});
  final PollDto poll;
  @override
  ConsumerState<PollCardView> createState() => _PollCardViewState();
}

class _PollCardViewState extends ConsumerState<PollCardView> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      try {
        final c = ref.read(activitiesControllerProvider);
        if (c.poll(widget.poll.id) == null) c.upsertPoll(widget.poll);
      } on StateError {
        // 预览/测试无组合根时只呈现。
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    ActivitiesController? controller;
    try {
      controller = ref.watch(activitiesControllerProvider);
    } on StateError {
      controller = null;
    }
    final poll = controller?.poll(widget.poll.id) ?? widget.poll;
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    final show = poll.options.any((o) => o.votes != null);
    final can = poll.canVoteAt(nowMs);
    final picks = controller?.picks(poll.id) ?? const <String>{};
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: VexoColors.surface2,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: VexoColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            height: 28,
            child: Row(children: [
              const Icon(Icons.poll_outlined, size: 18, color: VexoColors.accent),
              const SizedBox(width: 6),
              Expanded(child: Text(poll.question, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600))),
            ]),
          ),
          for (final o in poll.options)
            SizedBox(
              height: 46,
              child: Padding(
                padding: const EdgeInsets.only(bottom: 6),
                child: _option(o, poll, show, can, picks.contains(o.id), controller),
              ),
            ),
          if (poll.allowMultiple && can)
            SizedBox(
              height: 52,
              child: Align(
                alignment: Alignment.centerLeft,
                child: FilledButton(
                  onPressed: controller == null || controller.busy || picks.isEmpty
                      ? null
                      : () => controller!.vote(poll.id),
                  child: Text(tr('投票')),
                ),
              ),
            ),
          SizedBox(
            height: 26,
            child: Text(
              [
                poll.allowMultiple ? '多选' : '单选',
                if (show) trf('{0}票', [poll.totalVotes]),
                if (poll.voted) '已投票',
                if (poll.isExpiredAt(nowMs)) '已截止'
                else if (poll.closesAt != null) trf('截止 {0}', [formatChatTime(poll.closesAt)]),
              ].join(' · '),
              style: const TextStyle(color: VexoColors.secondary, fontSize: 12),
            ),
          ),
        ],
      ),
    );
  }

  Widget _option(PollOption o, PollDto poll, bool show, bool can, bool picked, ActivitiesController? controller) {
    final pct = show && poll.totalVotes > 0 ? ((o.votes ?? 0) * 100 / poll.totalVotes).round() : 0;
    final selected = o.voted || picked;
    final content = Row(children: [
      Expanded(child: Text(o.text, maxLines: 1, overflow: TextOverflow.ellipsis)),
      if (selected) const Icon(Icons.check, size: 18, color: VexoColors.accent),
      if (show) Text('$pct%', style: const TextStyle(color: VexoColors.secondary)),
    ]);
    return Material(
      color: VexoColors.surface3,
      borderRadius: BorderRadius.circular(8),
      child: InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: !can || controller == null || controller.busy
            ? null
            : () => poll.allowMultiple ? controller.togglePick(poll.id, o.id) : controller.vote(poll.id, [o.id]),
        child: Stack(children: [
          if (show)
            FractionallySizedBox(
              widthFactor: poll.totalVotes > 0 ? ((o.votes ?? 0) / poll.totalVotes).clamp(0, 1).toDouble() : 0,
              child: Container(decoration: BoxDecoration(color: VexoColors.accent.withValues(alpha: .25), borderRadius: BorderRadius.circular(8))),
            ),
          Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: Center(child: content)),
          if (selected)
            Positioned.fill(child: DecoratedBox(decoration: BoxDecoration(border: Border.all(color: VexoColors.accent), borderRadius: BorderRadius.circular(8)))),
        ]),
      ),
    );
  }
}

/// 帖子内活动卡（照 79_v2 actCard）：点开详情报名。
class ActivityCardView extends ConsumerStatefulWidget {
  const ActivityCardView({super.key, required this.activity});
  final ActivityDto activity;
  @override
  ConsumerState<ActivityCardView> createState() => _ActivityCardViewState();
}

class _ActivityCardViewState extends ConsumerState<ActivityCardView> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      try {
        final c = ref.read(activitiesControllerProvider);
        if (c.activity(widget.activity.id) == null) c.upsertActivity(widget.activity);
      } on StateError {
        // 预览/测试无组合根时只呈现。
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    ActivitiesController? controller;
    try {
      controller = ref.watch(activitiesControllerProvider);
    } on StateError {
      controller = null;
    }
    final a = controller?.activity(widget.activity.id) ?? widget.activity;
    return Material(
      color: VexoColors.surface2,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: () {
          try {
            context.push('/activity/${a.id}');
          } catch (_) {}
        },
        child: Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: VexoColors.line)),
          child: Row(children: [
            if (a.coverMediaId != null && ref.watch(cdBindingProvider) != null)
              ClipRRect(borderRadius: BorderRadius.circular(8), child: SizedBox(width: 64, height: 64, child: MediaImage(repository: ref.watch(cdBindingProvider)!.media, media: MediaRef(id: a.coverMediaId!, kind: 'image'), preview: true)))
            else
              const Icon(Icons.event_outlined, size: 36, color: VexoColors.accent),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
                Text(a.title.isEmpty ? '活动' : a.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                Text(
                  [
                    activityStateLabel(a.state),
                    if (a.startsAt != null) formatChatTime(a.startsAt),
                    a.online ? '线上活动' : a.place,
                  ].where((v) => v.isNotEmpty).join(' · '),
                  maxLines: 1, overflow: TextOverflow.ellipsis,
                  style: const TextStyle(color: VexoColors.secondary, fontSize: 12),
                ),
                Text(
                  trf('{0}{1} 人报名', [a.count, a.cap != null ? ' / ${a.cap}' : '']) +
                      (a.joined
                          ? ' · ${tr('已报名')}'
                          : a.full
                              ? ' · ${tr('名额已满')}'
                              : ''),
                  style: const TextStyle(color: VexoColors.secondary, fontSize: 12),
                ),
              ]),
            ),
            const Icon(Icons.chevron_right, color: VexoColors.secondary),
          ]),
        ),
      ),
    );
  }
}
