import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../community/community_widgets.dart';
import '../profile/profile_widgets.dart';
import 'data/cocreation_dto.dart';
import 'state/cocreation_controller.dart';

/// 发起/编辑共创项目。校验照 ProjectInput（名称 ≤40、目标 ≤200、
/// 技能最多 8 个、人数 2–50、介绍 ≤2000），编辑可切招募中/进行中。
class ProjectEditPage extends ConsumerStatefulWidget {
  const ProjectEditPage({super.key, this.projectId});

  /// null = 发起；非 null = 编辑已有项目。
  final String? projectId;

  @override
  ConsumerState<ProjectEditPage> createState() => _ProjectEditPageState();
}

class _ProjectEditPageState extends ConsumerState<ProjectEditPage> {
  final _title = TextEditingController();
  final _goal = TextEditingController();
  final _skills = TextEditingController();
  final _capacity = TextEditingController(text: '5');
  final _description = TextEditingController();
  ProjectStatus _status = ProjectStatus.recruiting;
  String? _error;
  bool _busy = false;
  bool _seeded = false;

  bool get _isEdit => widget.projectId != null;

  @override
  void dispose() {
    _title.dispose();
    _goal.dispose();
    _skills.dispose();
    _capacity.dispose();
    _description.dispose();
    super.dispose();
  }

  void _seed(CocreationController controller) {
    if (_seeded || !_isEdit) return;
    final project = controller.projectOf(widget.projectId!);
    if (project == null) return;
    _seeded = true;
    _title.text = project.title;
    _goal.text = project.goal;
    _skills.text = project.skills.join('，');
    _capacity.text = '${project.capacity}';
    _description.text = project.description ?? '';
    _status = project.status == ProjectStatus.active
        ? ProjectStatus.active
        : ProjectStatus.recruiting;
  }

  Future<void> _submit() async {
    final capacity = int.tryParse(_capacity.text.trim());
    if (capacity == null) {
      setState(() => _error = '人数上限需要 2 到 50');
      return;
    }
    final input = ProjectInput(
      title: _title.text,
      goal: _goal.text,
      skills: ProjectInput.parseSkills(_skills.text),
      capacity: capacity,
      description: _description.text,
      status: _isEdit ? _status : null,
    );
    final error = input.validate();
    if (error != null) {
      setState(() => _error = error);
      return;
    }
    setState(() {
      _error = null;
      _busy = true;
    });
    final controller = ref.read(cocreationControllerProvider);
    bool ok;
    if (_isEdit) {
      ok = await controller.editProject(widget.projectId!, input);
    } else {
      ok = await controller.createProject(input) != null;
    }
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      if (context.canPop()) {
        context.pop();
      } else {
        context.go('/co');
      }
    } else {
      showFactSnack(context, _isEdit ? '保存失败' : '发起失败');
    }
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(cocreationControllerProvider);
    _seed(controller);
    final missing = _isEdit && controller.projectOf(widget.projectId!) == null;
    return Scaffold(
      appBar: AppBar(title: Text(_isEdit ? '编辑项目' : '发起项目')),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : missing
            ? const StateMessage(text: '项目不存在或未加载')
            : WideContent(
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    TextField(
                      controller: _title,
                      maxLength: 40,
                      decoration: InputDecoration(labelText: tr('项目名称')),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _goal,
                      maxLength: 200,
                      maxLines: 3,
                      decoration: InputDecoration(labelText: tr('目标')),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _skills,
                      decoration: InputDecoration(
                        labelText: tr('需要的技能'),
                        hintText: tr('逗号分隔，最多 8 个'),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _capacity,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(
                        labelText: tr('人数上限'),
                        hintText: tr('2 到 50'),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _description,
                      maxLength: 2000,
                      maxLines: 5,
                      decoration: InputDecoration(labelText: tr('详细介绍')),
                    ),
                    if (_isEdit) ...[
                      const SizedBox(height: 16),
                      Text(tr('项目状态'),
                        style: TextStyle(
                          fontSize: 13,
                          color: VexoColors.tertiary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      SizedBox(height: 8),
                      SegmentedButton<ProjectStatus>(
                        segments: [
                          ButtonSegment(
                            value: ProjectStatus.recruiting,
                            label: Text(tr('招募中')),
                          ),
                          ButtonSegment(
                            value: ProjectStatus.active,
                            label: Text(tr('进行中')),
                          ),
                        ],
                        selected: {_status},
                        onSelectionChanged: (v) =>
                            setState(() => _status = v.first),
                      ),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        _error!,
                        style: const TextStyle(color: VexoColors.danger),
                      ),
                    ],
                    const SizedBox(height: 20),
                    FilledButton(
                      onPressed: _busy ? null : _submit,
                      child: Text(_busy ? '提交中' : (_isEdit ? '保存' : '发起项目')),
                    ),
                  ],
                ),
              ),
      ),
    );
  }
}
