import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../community/community_widgets.dart';
import '../profile/profile_widgets.dart';
import 'cocreation_widgets.dart';
import 'data/cocreation_dto.dart';
import 'state/cocreation_controller.dart';

/// 共创项目详情：状态、申请/审核、成员、任务、公告/链接/文件/成果。
/// 操作按 DTO 权限判定显隐（canApply/canReviewRequests/canAddTask 等），
/// 宽屏双栏（左项目与任务，右成员与记录）。
class ProjectDetailPage extends ConsumerStatefulWidget {
  const ProjectDetailPage({super.key, required this.projectId});

  final String projectId;

  @override
  ConsumerState<ProjectDetailPage> createState() => _ProjectDetailPageState();
}

class _ProjectDetailPageState extends ConsumerState<ProjectDetailPage> {
  bool _loading = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    setState(() => _loading = true);
    await ref.read(cocreationControllerProvider).loadProject(widget.projectId);
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _run(Future<bool> future, String failText) async {
    final ok = await future;
    if (!mounted || ok) return;
    showFactSnack(context, failText);
  }

  Future<void> _apply(ProjectDto p) async {
    final message = await showDialog<String>(
      context: context,
      builder: (_) => const _ApplyDialog(),
    );
    if (message == null || !mounted) return;
    await _run(
      ref.read(cocreationControllerProvider).applyProject(p.id, message),
      '申请失败',
    );
  }

  Future<void> _complete(ProjectDto p) async {
    final input = await showDialog<CompleteProjectInput>(
      context: context,
      builder: (_) => const _CompleteDialog(),
    );
    if (input == null || !mounted) return;
    await _run(
      ref.read(cocreationControllerProvider).completeProject(p.id, input),
      '完成项目失败',
    );
  }

  Future<void> _confirmLeaveOrCancel(ProjectDto p) async {
    final isCancel = p.canCancel;
    final yes = await confirmAction(
      context,
      title: isCancel ? '取消项目' : '退出项目',
      body: isCancel ? '取消后项目状态变为已取消。' : '退出后不再是项目成员。',
      confirmLabel: isCancel ? '取消项目' : '退出',
    );
    if (!yes || !mounted) return;
    final controller = ref.read(cocreationControllerProvider);
    await _run(
      isCancel ? controller.cancelProject(p.id) : controller.leaveProject(p.id),
      isCancel ? '取消失败' : '退出失败',
    );
  }

  Future<void> _addTask(ProjectDto p) async {
    final title = await showDialog<String>(
      context: context,
      builder: (_) => const _SingleTextDialog(title: '添加任务', label: '任务'),
    );
    if (title == null || title.trim().isEmpty || !mounted) return;
    await _run(
      ref.read(cocreationControllerProvider).addProjectTask(p.id, title.trim()),
      '添加任务失败',
    );
  }

  Future<void> _addNotice(ProjectDto p) async {
    final body = await showDialog<String>(
      context: context,
      builder: (_) => const _SingleTextDialog(title: '发布公告', label: '公告内容'),
    );
    if (body == null || body.trim().isEmpty || !mounted) return;
    await _run(
      ref
          .read(cocreationControllerProvider)
          .addProjectPost(p.id, ProjectPostInput.notice(body.trim())),
      '发布公告失败',
    );
  }

  Future<void> _addLink(ProjectDto p) async {
    final input = await showDialog<ProjectPostInput>(
      context: context,
      builder: (_) => const _AddLinkDialog(),
    );
    if (input == null || !mounted) return;
    await _run(
      ref.read(cocreationControllerProvider).addProjectPost(p.id, input),
      '添加链接失败',
    );
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(cocreationControllerProvider);
    final project = controller.projectOf(widget.projectId);
    return Scaffold(
      appBar: AppBar(title: Text(project?.title ?? '共创项目')),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : project == null
            ? _loading
                  ? const Center(child: CircularProgressIndicator())
                  : StateMessage(text: '项目不存在或未加载', onRetry: _load)
            : LayoutBuilder(
                builder: (context, constraints) => constraints.maxWidth >= 960
                    ? _wide(controller, project)
                    : _narrow(controller, project),
              ),
      ),
    );
  }

  Widget _narrow(CocreationController controller, ProjectDto p) => WideContent(
    child: ListView(
      key: PageStorageKey('project-detail-${p.id}'),
      padding: const EdgeInsets.only(bottom: 24),
      children: [
        _head(p),
        _actions(p),
        ..._requests(controller, p),
        _title(trf('任务 {0}/{1}', [p.progress.done, p.progress.total])),
        ..._tasks(controller, p),
        _title(trf('成员 {0}/{1}', [p.memberCount, p.capacity])),
        ..._members(controller, p),
        ..._records(controller, p),
      ],
    ),
  );

  Widget _wide(CocreationController controller, ProjectDto p) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Expanded(
        flex: 55,
        child: ListView(
          key: PageStorageKey('project-detail-wide-${p.id}'),
          padding: const EdgeInsets.only(bottom: 24),
          children: [
            _head(p),
            _actions(p),
            ..._requests(controller, p),
            _title(trf('任务 {0}/{1}', [p.progress.done, p.progress.total])),
            ..._tasks(controller, p),
          ],
        ),
      ),
      const VerticalDivider(width: 1),
      Expanded(
        flex: 45,
        child: ListView(
          key: PageStorageKey('project-side-${p.id}'),
          padding: const EdgeInsets.only(bottom: 24),
          children: [
            _title(trf('成员 {0}/{1}', [p.memberCount, p.capacity])),
            ..._members(controller, p),
            ..._records(controller, p),
          ],
        ),
      ),
    ],
  );

  Widget _head(ProjectDto p) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                p.title,
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            FactChip(label: p.status.label, accent: p.isOpen),
          ],
        ),
        if (p.goal.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(p.goal, style: const TextStyle(fontSize: 15, height: 1.5)),
        ],
        if (p.description != null && p.description!.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            p.description!,
            style: const TextStyle(
              fontSize: 14,
              color: VexoColors.secondary,
              height: 1.5,
            ),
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
            for (final skill in p.skills) FactChip(label: skill),
          ],
        ),
        if (p.owner != null) ...[
          const SizedBox(height: 12),
          AuthorLine(author: p.owner),
        ],
        if (p.progress.total > 0) ...[
          const SizedBox(height: 12),
          LinearProgressIndicator(
            value: p.progress.percent.clamp(0, 100) / 100,
            minHeight: 6,
            backgroundColor: VexoColors.surface3,
            color: VexoColors.accent,
          ),
        ],
        if (p.showcase?.summary != null && p.showcase!.summary!.isNotEmpty) ...[
          const SizedBox(height: 16),
          Text(tr('成果'),
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          Text(
            p.showcase!.summary!,
            style: const TextStyle(fontSize: 14, height: 1.5),
          ),
          for (final link in p.showcase!.links)
            Text(
              link.title ?? link.url,
              style: const TextStyle(fontSize: 13, color: VexoColors.accent),
            ),
        ],
      ],
    ),
  );

  Widget _actions(ProjectDto p) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
    child: Wrap(
      spacing: 12,
      runSpacing: 8,
      children: [
        if (p.canApply)
          FilledButton(onPressed: () => _apply(p), child: Text(tr('申请加入'))),
        if (p.canEdit)
          OutlinedButton(
            onPressed: () => context.push('/co/project/edit?id=${p.id}'),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(0, VexoMetrics.tap),
            ),
            child: Text(tr('编辑项目')),
          ),
        if (p.canComplete)
          OutlinedButton(
            onPressed: () => _complete(p),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(0, VexoMetrics.tap),
            ),
            child: Text(tr('完成项目')),
          ),
        if (p.canCancel || p.canLeave)
          OutlinedButton(
            onPressed: () => _confirmLeaveOrCancel(p),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(0, VexoMetrics.tap),
              foregroundColor: VexoColors.danger,
            ),
            child: Text(p.canCancel ? '取消项目' : '退出项目'),
          ),
      ],
    ),
  );

  List<Widget> _requests(CocreationController controller, ProjectDto p) {
    if (!p.canReviewRequests || p.requests.isEmpty) return const [];
    return [
      _title(trf('待审核申请 {0}', [p.requests.length])),
      for (final request in p.requests)
        UserRow(
          key: ValueKey('project-request-${request.userId}'),
          author: request.user,
          subtitle: request.message,
          onTap: () => context.push('/user/${request.userId}'),
          trailing: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextButton(
                onPressed: () => _run(
                  controller.reviewProjectRequest(
                    p.id,
                    request.userId,
                    approve: false,
                  ),
                  '审核失败',
                ),
                child: Text(tr('拒绝')),
              ),
              FilledButton(
                onPressed: () => _run(
                  controller.reviewProjectRequest(
                    p.id,
                    request.userId,
                    approve: true,
                  ),
                  '审核失败',
                ),
                child: Text(tr('通过')),
              ),
            ],
          ),
        ),
    ];
  }

  List<Widget> _tasks(CocreationController controller, ProjectDto p) {
    return [
      if (p.canAddTask)
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: OutlinedButton.icon(
            onPressed: () => _addTask(p),
            icon: const Icon(Icons.add, size: 18),
            label: Text(tr('添加任务')),
            style: OutlinedButton.styleFrom(
              minimumSize: const Size(0, VexoMetrics.tap),
            ),
          ),
        ),
      if (p.tasks.isEmpty)
        Padding(
          padding: EdgeInsets.fromLTRB(16, 8, 16, 8),
          child: Text(tr('暂无任务'),
            style: TextStyle(fontSize: 13, color: VexoColors.secondary),
          ),
        ),
      for (final task in p.tasks)
        ListTile(
          key: ValueKey('project-task-${task.id}'),
          minTileHeight: 56,
          leading: IconButton(
            tooltip: task.isDone ? '标记未完成' : '标记完成',
            icon: Icon(
              task.isDone ? Icons.check_circle : Icons.radio_button_unchecked,
              color: task.isDone ? VexoColors.success : VexoColors.secondary,
            ),
            onPressed: p.canToggleTask
                ? () =>
                      _run(controller.toggleProjectTask(p.id, task.id), '操作失败')
                : null,
          ),
          title: Text(
            task.title,
            style: TextStyle(
              decoration: task.isDone ? TextDecoration.lineThrough : null,
              color: task.isDone ? VexoColors.secondary : VexoColors.text,
            ),
          ),
          subtitle: task.assignee == null
              ? null
              : Text(trf('负责人 {0}', [task.assignee!.displayLabel])),
          trailing: p.canDeleteTask(task, controller.accountId)
              ? IconButton(
                  tooltip: tr('删除任务'),
                  icon: const Icon(Icons.delete_outline),
                  onPressed: () => _run(
                    controller.deleteProjectTask(p.id, task.id),
                    '删除任务失败',
                  ),
                )
              : null,
        ),
    ];
  }

  List<Widget> _members(CocreationController controller, ProjectDto p) {
    if (p.members.isEmpty) {
      return [
        Padding(
          padding: EdgeInsets.fromLTRB(16, 4, 16, 8),
          child: Text(tr('成员列表未加载'),
            style: TextStyle(fontSize: 13, color: VexoColors.secondary),
          ),
        ),
      ];
    }
    return [
      for (final member in p.members)
        UserRow(
          key: ValueKey('project-member-${member.userId}'),
          author: member.user,
          subtitle: member.role.label,
          onTap: () => context.push('/user/${member.userId}'),
          trailing: p.canSetLead(member)
              ? TextButton(
                  onPressed: () => _run(
                    controller.setProjectLead(
                      p.id,
                      member.userId,
                      member.role != ProjectMemberRole.lead,
                    ),
                    '操作失败',
                  ),
                  child: Text(
                    member.role == ProjectMemberRole.lead ? '取消负责人' : '设为负责人',
                  ),
                )
              : FactChip(label: member.role.label),
        ),
    ];
  }

  List<Widget> _records(CocreationController controller, ProjectDto p) {
    final widgets = <Widget>[];
    if (p.notices.isNotEmpty || p.canAddNotice) {
      widgets.add(_title('公告'));
      if (p.canAddNotice) {
        widgets.add(
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: OutlinedButton.icon(
              onPressed: () => _addNotice(p),
              icon: const Icon(Icons.add, size: 18),
              label: Text(tr('发布公告')),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, VexoMetrics.tap),
              ),
            ),
          ),
        );
      }
      for (final notice in p.notices) {
        widgets.add(
          ListTile(
            key: ValueKey('project-notice-${notice.id}'),
            minTileHeight: 56,
            title: Text(notice.body),
            subtitle: notice.author == null
                ? null
                : Text(notice.author!.displayLabel),
            trailing: p.isOwner && p.isOpen
                ? IconButton(
                    tooltip: tr('删除公告'),
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () => _run(
                      controller.deleteProjectPost(p.id, notice.id),
                      '删除失败',
                    ),
                  )
                : null,
          ),
        );
      }
    }
    if (p.links.isNotEmpty || p.canAddResource) {
      widgets.add(_title('链接'));
      if (p.canAddResource) {
        widgets.add(
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: OutlinedButton.icon(
              onPressed: () => _addLink(p),
              icon: const Icon(Icons.add, size: 18),
              label: Text(tr('添加链接')),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, VexoMetrics.tap),
              ),
            ),
          ),
        );
      }
      for (final link in p.links) {
        widgets.add(
          ListTile(
            key: ValueKey('project-link-${link.id}'),
            minTileHeight: 56,
            leading: const Icon(Icons.link, color: VexoColors.secondary),
            title: Text(link.title ?? link.url),
            subtitle: Text(link.host ?? link.url),
            trailing: p.isOwner && p.isOpen
                ? IconButton(
                    tooltip: tr('删除链接'),
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () => _run(
                      controller.deleteProjectPost(p.id, link.id),
                      '删除失败',
                    ),
                  )
                : null,
          ),
        );
      }
    }
    if (p.files.isNotEmpty) {
      widgets.add(_title('文件'));
      for (final file in p.files) {
        widgets.add(
          ListTile(
            key: ValueKey('project-file-${file.id}'),
            minTileHeight: 56,
            leading: const Icon(
              Icons.insert_drive_file_outlined,
              color: VexoColors.secondary,
            ),
            title: Text(file.displayName),
            subtitle: file.author == null
                ? null
                : Text(file.author!.displayLabel),
            trailing: p.isOwner && p.isOpen
                ? IconButton(
                    tooltip: tr('删除文件'),
                    icon: const Icon(Icons.delete_outline),
                    onPressed: () => _run(
                      controller.deleteProjectPost(p.id, file.id),
                      '删除失败',
                    ),
                  )
                : null,
          ),
        );
      }
    }
    return widgets;
  }

  Widget _title(String text) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 20, 16, 8),
    child: Text(
      text,
      style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
    ),
  );
}

class _ApplyDialog extends StatefulWidget {
  const _ApplyDialog();

  @override
  State<_ApplyDialog> createState() => _ApplyDialogState();
}

class _ApplyDialogState extends State<_ApplyDialog> {
  final _message = TextEditingController();

  @override
  void dispose() {
    _message.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(tr('申请加入')),
    content: TextField(
      controller: _message,
      maxLines: 3,
      decoration: InputDecoration(labelText: tr('申请说明')),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(
        onPressed: () => Navigator.of(context).pop(_message.text.trim()),
        child: Text(tr('提交申请')),
      ),
    ],
  );
}

class _CompleteDialog extends StatefulWidget {
  const _CompleteDialog();

  @override
  State<_CompleteDialog> createState() => _CompleteDialogState();
}

class _CompleteDialogState extends State<_CompleteDialog> {
  final _summary = TextEditingController();
  final _links = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _summary.dispose();
    _links.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(tr('完成项目')),
    content: SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: _summary,
            maxLength: 1000,
            maxLines: 4,
            decoration: InputDecoration(labelText: tr('成果介绍')),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _links,
            maxLines: 3,
            decoration: InputDecoration(
              labelText: tr('成果链接'),
              hintText: tr('每行一个，最多 6 个'),
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: const TextStyle(color: VexoColors.danger)),
          ],
        ],
      ),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(
        onPressed: () {
          final input = CompleteProjectInput(
            summary: _summary.text,
            links: CompleteProjectInput.parseLinks(_links.text),
          );
          final error = input.validate();
          if (error != null) {
            setState(() => _error = error);
            return;
          }
          Navigator.of(context).pop(input);
        },
        child: Text(tr('完成项目')),
      ),
    ],
  );
}

class _SingleTextDialog extends StatefulWidget {
  const _SingleTextDialog({required this.title, required this.label});

  final String title;
  final String label;

  @override
  State<_SingleTextDialog> createState() => _SingleTextDialogState();
}

class _SingleTextDialogState extends State<_SingleTextDialog> {
  final _text = TextEditingController();

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _text,
      autofocus: true,
      maxLines: 3,
      decoration: InputDecoration(labelText: widget.label),
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(
        onPressed: () => Navigator.of(context).pop(_text.text),
        child: Text(tr('确定')),
      ),
    ],
  );
}

class _AddLinkDialog extends StatefulWidget {
  const _AddLinkDialog();

  @override
  State<_AddLinkDialog> createState() => _AddLinkDialogState();
}

class _AddLinkDialogState extends State<_AddLinkDialog> {
  final _url = TextEditingController();
  final _title = TextEditingController();
  String? _error;

  @override
  void dispose() {
    _url.dispose();
    _title.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(tr('添加链接')),
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextField(
          controller: _url,
          decoration: InputDecoration(labelText: tr('链接')),
        ),
        const SizedBox(height: 12),
        TextField(
          controller: _title,
          maxLength: 60,
          decoration: InputDecoration(labelText: tr('标题')),
        ),
        if (_error != null) ...[
          const SizedBox(height: 8),
          Text(_error!, style: const TextStyle(color: VexoColors.danger)),
        ],
      ],
    ),
    actions: [
      TextButton(
        onPressed: () => Navigator.of(context).pop(),
        child: Text(tr('取消')),
      ),
      FilledButton(
        onPressed: () {
          final input = ProjectPostInput.link(
            url: _url.text.trim(),
            title: _title.text.trim(),
          );
          final error = input.validate();
          if (error != null) {
            setState(() => _error = error);
            return;
          }
          Navigator.of(context).pop(input);
        },
        child: Text(tr('添加')),
      ),
    ],
  );
}
