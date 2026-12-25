import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/cd/cd_binding.dart';
import '../../core/media/media_grid.dart';
import '../../core/media/media_repository.dart';
import '../../core/theme/vexo_theme.dart';
import '../chat/chat_widgets.dart';
import '../profile/profile_widgets.dart';
import 'data/activities_dto.dart';
import 'state/activities_controller.dart';

/// 活动列表。套壳版无活动列表接口，活动挂在帖子上；
/// 本页呈现信息流已缓存的活动，点开详情报名。
class ActivitiesPage extends ConsumerWidget {
  const ActivitiesPage({super.key, this.activities = const []});

  final List<ActivityDto> activities;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.watch(activitiesControllerProvider);
    final items = activities.isNotEmpty
        ? [for (final a in activities) controller.activity(a.id) ?? a]
        : controller.cachedActivities;
    return Scaffold(
      appBar: AppBar(title: Text(tr('活动'))),
      body: PreviewGuard(
        child: WideContent(
          child: items.isEmpty
              ? const StateMessage(text: '暂无活动')
              : ListView.separated(
                  itemCount: items.length,
                  separatorBuilder: (_, __) => const Divider(height: 1),
                  itemBuilder: (context, i) => ActivityTile(
                    activity: items[i],
                    onTap: () => context.push('/activity/${items[i].id}'),
                  ),
                ),
        ),
      ),
    );
  }
}

String activityStateLabel(ActivityState state) => switch (state) {
  ActivityState.upcoming => '未开始',
  ActivityState.ongoing => '进行中',
  ActivityState.ended => '已结束',
  ActivityState.unknown => '状态未确认',
};

class ActivityTile extends StatelessWidget {
  const ActivityTile({super.key, required this.activity, this.onTap});

  final ActivityDto activity;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final a = activity;
    return ListTile(
      minTileHeight: VexoMetrics.tap,
      title: Text(
        a.title.isEmpty ? '活动' : a.title,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      ),
      subtitle: Text(
        [
          activityStateLabel(a.state),
          if (a.startsAt != null) formatChatTime(a.startsAt),
          a.online ? '线上' : (a.place.isNotEmpty ? a.place : ''),
          trf('{0}人报名{1}', [a.count, a.cap != null ? ' / ${a.cap}' : '']),
          if (a.joined) '已报名',
          if (a.full && !a.joined) '已满员',
        ].where((s) => s.isNotEmpty).join(' · '),
      ),
      trailing: const Icon(Icons.chevron_right),
      onTap: onTap,
    );
  }
}

/// 活动详情：报名/取消报名（乐观单条 patch，失败回滚在 controller）。
class ActivityDetailPage extends ConsumerStatefulWidget {
  const ActivityDetailPage({super.key, required this.activityId});

  final String activityId;

  @override
  ConsumerState<ActivityDetailPage> createState() => _ActivityDetailPageState();
}

class _ActivityDetailPageState extends ConsumerState<ActivityDetailPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(activitiesControllerProvider).loadActivity(widget.activityId);
    });
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(activitiesControllerProvider);
    final a = controller.activity(widget.activityId);
    final signups = controller.signups(widget.activityId);
    return Scaffold(
      appBar: AppBar(title: Text(tr('活动详情'))),
      body: PreviewGuard(
        child: WideContent(
          child: a == null
              ? StateMessage(
                  text: controller.error == null ? '活动未加载' : '加载失败',
                  onRetry: () => controller.loadActivity(widget.activityId),
                )
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (a.coverMediaId != null && ref.watch(cdBindingProvider) != null) ...[
                      ClipRRect(borderRadius: BorderRadius.circular(12), child: AspectRatio(aspectRatio: 16 / 9, child: MediaImage(repository: ref.watch(cdBindingProvider)!.media, media: MediaRef(id: a.coverMediaId!, kind: 'image')))),
                      const SizedBox(height: 14),
                    ],
                    Text(
                      a.title.isEmpty ? '活动' : a.title,
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      [
                        activityStateLabel(a.state),
                        if (a.startsAt != null)
                          trf('开始 {0}', [formatChatTime(a.startsAt)]),
                        if (a.endsAt != null) trf('结束 {0}', [formatChatTime(a.endsAt)]),
                        a.online ? '线上' : (a.place.isNotEmpty ? a.place : ''),
                      ].where((s) => s.isNotEmpty).join(' · '),
                      style: const TextStyle(color: VexoColors.secondary),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      trf('{0}人报名{1}', [a.count, a.cap != null ? trf(' / 上限 {0}', [a.cap]) : '']) +
                          (a.full ? ' · ${tr('已满员')}' : ''),
                      style: const TextStyle(color: VexoColors.secondary),
                    ),
                    if (a.description.isNotEmpty) ...[
                      const SizedBox(height: 14),
                      Text(a.description, style: const TextStyle(height: 1.5)),
                    ],
                    if (controller.error != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          controller.error!,
                          style: const TextStyle(color: VexoColors.danger),
                        ),
                      ),
                    const SizedBox(height: 20),
                    if (a.mine)
                      Text(tr('我发起的活动'),
                        style: TextStyle(color: VexoColors.secondary),
                      )
                    else if (a.joined)
                      OutlinedButton(
                        onPressed: controller.busy || !a.canCancel
                            ? null
                            : () => controller.cancelSignup(a.id),
                        child: Text(tr('取消报名')),
                      )
                    else
                      FilledButton(
                        onPressed: controller.busy || !a.canJoin
                            ? null
                            : () => controller.signup(a.id),
                        child: Text(
                          a.state == ActivityState.ended
                              ? '活动已结束'
                              : a.full
                              ? '已满员'
                              : '报名',
                        ),
                      ),
                    if (a.mine && signups != null) ...[
                      const SizedBox(height: 20),
                      Text(
                        trf('报名名单 {0}', [signups.length]),
                        style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      for (final s in signups)
                        ListTile(
                          contentPadding: EdgeInsets.zero,
                          title: Text(s.userId),
                          subtitle: s.at == null
                              ? null
                              : Text(formatChatTime(s.at)),
                          onTap: () => context.push('/user/${s.userId}'),
                        ),
                    ],
                  ],
                ),
        ),
      ),
    );
  }
}

/// 投票：单选点选即投，多选勾选后提交；已投/过期只呈现结果事实。
/// 投票挂在帖子上（套壳版无投票详情接口），poll 由帖子卡 upsert 注入。
class PollPage extends ConsumerWidget {
  const PollPage({super.key, required this.pollId});

  final String pollId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final controller = ref.watch(activitiesControllerProvider);
    final poll = controller.poll(pollId);
    final nowMs = DateTime.now().millisecondsSinceEpoch;
    return Scaffold(
      appBar: AppBar(title: Text(tr('投票'))),
      body: PreviewGuard(
        child: WideContent(
          child: poll == null
              ? const StateMessage(text: '投票未加载')
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Text(
                      poll.question,
                      style: const TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      [
                        poll.allowMultiple ? '多选' : '单选',
                        trf('{0}票', [poll.totalVotes]),
                        if (poll.voted) '已投票',
                        if (poll.isExpiredAt(nowMs)) '已截止',
                        if (poll.closesAt != null)
                          trf('截止 {0}', [formatChatTime(poll.closesAt)]),
                      ].join(' · '),
                      style: const TextStyle(color: VexoColors.secondary),
                    ),
                    if (controller.error != null)
                      Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          controller.error!,
                          style: const TextStyle(color: VexoColors.danger),
                        ),
                      ),
                    const SizedBox(height: 16),
                    for (final option in poll.options)
                      _PollOptionTile(
                        option: option,
                        poll: poll,
                        picked: controller.picks(poll.id).contains(option.id),
                        busy: controller.busy,
                        onTap: () {
                          if (!poll.canVoteAt(nowMs) || controller.busy) {
                            return;
                          }
                          if (poll.allowMultiple) {
                            controller.togglePick(poll.id, option.id);
                          } else {
                            controller.vote(poll.id, [option.id]);
                          }
                        },
                      ),
                    if (poll.allowMultiple && poll.canVoteAt(nowMs))
                      Padding(
                        padding: const EdgeInsets.only(top: 16),
                        child: FilledButton(
                          onPressed:
                              controller.busy ||
                                  controller.picks(poll.id).isEmpty
                              ? null
                              : () => controller.vote(poll.id),
                          child: Text(tr('投票')),
                        ),
                      ),
                  ],
                ),
        ),
      ),
    );
  }
}

class _PollOptionTile extends StatelessWidget {
  const _PollOptionTile({
    required this.option,
    required this.poll,
    required this.picked,
    required this.busy,
    required this.onTap,
  });

  final PollOption option;
  final PollDto poll;
  final bool picked;
  final bool busy;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final showResult =
        poll.voted || poll.isExpiredAt(DateTime.now().millisecondsSinceEpoch);
    final votes = option.votes;
    final ratio = votes != null && poll.totalVotes > 0
        ? (votes / poll.totalVotes).clamp(0, 1).toDouble()
        : 0.0;
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      decoration: BoxDecoration(
        color: VexoColors.surface,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: picked || option.voted ? VexoColors.accent : VexoColors.line,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(12),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  if (poll.allowMultiple && !showResult)
                    Icon(
                      picked ? Icons.check_box : Icons.check_box_outline_blank,
                      size: 20,
                      color: picked ? VexoColors.accent : VexoColors.secondary,
                    ),
                  if (poll.allowMultiple && !showResult)
                    const SizedBox(width: 8),
                  Expanded(child: Text(option.text)),
                  if (option.voted)
                    const Icon(Icons.check, size: 18, color: VexoColors.accent),
                  if (showResult && votes != null)
                    Text(
                      trf('{0}票', [votes]),
                      style: const TextStyle(color: VexoColors.secondary),
                    ),
                ],
              ),
              if (showResult && votes != null) ...[
                const SizedBox(height: 8),
                LinearProgressIndicator(
                  value: ratio,
                  backgroundColor: VexoColors.surface3,
                  color: VexoColors.accent,
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
