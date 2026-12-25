import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../relations/data/relations_dto.dart';
import '../relations/state/relations_controller.dart';
import '../safety/data/safety_dto.dart';
import '../safety/state/safety_controller.dart';
import 'author_posts.dart';
import 'data/profile_dto.dart';
import 'profile_widgets.dart';
import 'state/profile_controller.dart';

/// 他人主页。关注/取关、好友申请、拉黑、举报入口；
/// 自己/AI/VIP/拉黑/hidden 状态真实呈现。
/// 铁律：AI 内部账号不能发好友请求（旧行为），头像不加 AI 角标，
/// 资料页保留「官方内部账号」标签；举报不带私聊明文。
class UserPage extends ConsumerStatefulWidget {
  const UserPage({super.key, required this.userId});

  final String userId;

  @override
  ConsumerState<UserPage> createState() => _UserPageState();
}

class _UserPageState extends ConsumerState<UserPage> {
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    final profile = ref.read(profileControllerProvider);
    final relations = ref.read(relationsControllerProvider);
    await Future.wait([
      profile.loadUser(widget.userId),
      relations.loadMyFollowing(),
      relations.loadFriends(),
      relations.loadBlocks(),
    ]);
    if (!mounted) return;
    await profile.loadCounts(widget.userId);
  }

  Future<bool> _run(Future<bool> Function() action, String failText) async {
    if (_busy) return false;
    setState(() => _busy = true);
    final ok = await action();
    if (!mounted) return ok;
    setState(() => _busy = false);
    if (!ok) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(failText)));
    }
    return ok;
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(profileControllerProvider);
    final relations = ref.watch(relationsControllerProvider);
    final profile = controller.profileOf(widget.userId);
    final isSelf = controller.isSelf(widget.userId);
    return Scaffold(
      appBar: AppBar(
        title: Text(profile?.displayLabel ?? '用户'),
        actions: [
          if (!isSelf && profile != null && !profile.hidden)
            PopupMenuButton<String>(
              tooltip: tr('更多'),
              onSelected: (value) {
                if (value == 'report') _showReport(profile);
                if (value == 'block') _confirmBlock(profile);
                if (value == 'unblock') {
                  _run(() => relations.unblock(widget.userId), '解除拉黑失败');
                }
              },
              itemBuilder: (_) => [
                PopupMenuItem(value: 'report', child: Text(tr('举报'))),
                if (relations.isBlocked(widget.userId))
                  PopupMenuItem(value: 'unblock', child: Text(tr('解除拉黑')))
                else
                  PopupMenuItem(value: 'block', child: Text(tr('拉黑'))),
              ],
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : profile == null
            ? controller.isLoading(widget.userId)
                  ? const Center(child: CircularProgressIndicator())
                  : StateMessage(text: '资料加载失败', onRetry: _load)
            : profile.hidden
            ? StateMessage(text: profile.hiddenMessage ?? '该用户资料不可见')
            : WideContent(
                child: ListView(
                  key: PageStorageKey('user.${widget.userId}'),
                  children: [
                    ProfileHeader(
                      profile: profile,
                      isSelf: isSelf,
                      actions: isSelf
                          ? OutlinedButton(
                              onPressed: () => context.push('/me/edit'),
                              child: Text(tr('编辑资料')),
                            )
                          : null,
                    ),
                    if (profile.riskLabel != null)
                      Container(
                        margin: const EdgeInsets.fromLTRB(16, 0, 16, 12),
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: VexoColors.surface2,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: VexoColors.warning),
                        ),
                        child: Text(
                          profile.riskLabel!,
                          style: const TextStyle(
                            fontSize: 13,
                            color: VexoColors.warning,
                          ),
                        ),
                      ),
                    if (!isSelf) _actions(profile, relations),
                    const SizedBox(height: VexoMetrics.cardGap),
                    AuthorPostsSection(userId: widget.userId),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _actions(ProfileDto profile, RelationsController relations) {
    final blocked = relations.isBlocked(widget.userId) || profile.blockedByMe;
    final following =
        profile.followedByMe ?? relations.isFollowing(widget.userId);
    final friendStatus = relations.friendStatusOf(widget.userId);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16),
      child: Row(
        children: [
          Expanded(
            child: blocked
                ? OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () => relations.unblock(widget.userId),
                            '解除拉黑失败',
                          ),
                    child: Text(tr('已拉黑 · 解除')),
                  )
                : following
                ? OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () => relations.toggleFollow(widget.userId),
                            '取消关注失败',
                          ),
                    child: Text(tr('已关注')),
                  )
                : FilledButton(
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () => relations.toggleFollow(widget.userId),
                            '关注失败',
                          ),
                    child: Text(tr('关注')),
                  ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: _friendButton(profile, relations, friendStatus, blocked),
          ),
        ],
      ),
    );
  }

  Widget _friendButton(
    ProfileDto profile,
    RelationsController relations,
    FriendStatus status,
    bool blocked,
  ) {
    // AI 内部账号不能发好友请求（旧行为，2.5 规格）。
    if (profile.isInternal) {
      return OutlinedButton(onPressed: null, child: Text(tr('官方内部账号')));
    }
    if (blocked) {
      return OutlinedButton(onPressed: null, child: Text(tr('加好友')));
    }
    return switch (status) {
      FriendStatus.none => OutlinedButton(
        onPressed: _busy
            ? null
            : () => _run(
                () => relations.friendAction(
                  FriendAction.request,
                  widget.userId,
                  entry: FriendEntry(
                    userId: widget.userId,
                    user: profile.toAuthor(),
                  ),
                ),
                '好友申请发送失败',
              ),
        child: Text(tr('加好友')),
      ),
      FriendStatus.outgoing => OutlinedButton(
        onPressed: _busy
            ? null
            : () => _run(
                () =>
                    relations.friendAction(FriendAction.cancel, widget.userId),
                '撤销申请失败',
              ),
        child: Text(tr('已申请 · 撤销')),
      ),
      FriendStatus.incoming => FilledButton(
        onPressed: _busy
            ? null
            : () => _run(
                () =>
                    relations.friendAction(FriendAction.accept, widget.userId),
                '接受申请失败',
              ),
        child: Text(tr('接受好友申请')),
      ),
      FriendStatus.accepted => OutlinedButton(
        onPressed: _busy ? null : () => _confirmRemoveFriend(relations),
        child: Text(tr('已是好友')),
      ),
    };
  }

  Future<void> _confirmBlock(ProfileDto profile) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(trf('拉黑 {0}？', [profile.displayLabel])),
        content: Text(tr('拉黑后解除好友与关注关系。')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('取消')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('拉黑')),
          ),
        ],
      ),
    );
    if (yes == true && mounted) {
      await _run(
        () => ref
            .read(relationsControllerProvider)
            .block(
              widget.userId,
              entry: BlockEntry(
                userId: widget.userId,
                user: profile.toAuthor(),
              ),
            ),
        '拉黑失败',
      );
    }
  }

  Future<void> _confirmRemoveFriend(RelationsController relations) async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('删除好友？')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('取消')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('删除')),
          ),
        ],
      ),
    );
    if (yes == true && mounted) {
      await _run(
        () => relations.friendAction(FriendAction.remove, widget.userId),
        '删除好友失败',
      );
    }
  }

  Future<void> _showReport(ProfileDto profile) async {
    var reason = ReportReason.spam;
    final detailController = TextEditingController();
    final submit = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: Text(trf('举报 {0}', [profile.displayLabel])),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                RadioGroup<ReportReason>(
                  groupValue: reason,
                  onChanged: (v) => setLocal(() => reason = v ?? reason),
                  child: Column(
                    children: [
                      for (final r in ReportReason.values)
                        RadioListTile<ReportReason>(
                          value: r,
                          dense: true,
                          contentPadding: EdgeInsets.zero,
                          title: Text(r.label),
                        ),
                    ],
                  ),
                ),
                TextField(
                  controller: detailController,
                  maxLength: ReportInput.maxDetailLength,
                  maxLines: 3,
                  decoration: InputDecoration(labelText: tr('补充说明')),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(tr('取消')),
            ),
            TextButton(
              onPressed: () => Navigator.pop(context, true),
              child: Text(tr('提交举报')),
            ),
          ],
        ),
      ),
    );
    if (submit != true || !mounted) {
      detailController.dispose();
      return;
    }
    // 举报只带目标与原因，不带任何私聊明文（safety_dto 铁律）。
    final ok = await _run(
      () => ref
          .read(safetyControllerProvider)
          .submitReport(
            ReportInput(
              targetType: 'user',
              targetId: widget.userId,
              targetUserId: widget.userId,
              reason: reason,
              detail: detailController.text.trim(),
            ),
          ),
      '举报提交失败',
    );
    detailController.dispose();
    if (mounted && ok) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(tr('举报已提交'))));
    }
  }
}
