import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/theme/vexo_theme.dart';
import '../features/assistant/data/assistant_dto.dart';
import '../features/assistant/state/assistant_controller.dart';
import '../features/safety/data/safety_dto.dart';
import '../features/safety/state/safety_controller.dart';

/// 根导航 key：CdBinding 回调（onUser/onSearch 等）在 provider 里构建、
/// 没有 BuildContext，统一经此 key 拿到根 context 做 go_router 跳转与
/// 对话框。详情/发帖/故事仍走 root Navigator push（feed 层既有做法），
/// 与 /post/:id、/compose、/story/:id 路由渲染同一页面，保持一致。
final rootNavigatorKey = GlobalKey<NavigatorState>();

BuildContext? get _rootContext => rootNavigatorKey.currentContext;

/// 经根导航 push 一个 go_router 路径；导航未就绪时静默（不假成功）。
void pushAppRoute(String location) {
  final context = _rootContext;
  if (context == null) return;
  GoRouter.of(context).push(location);
}

void _factSnack(BuildContext context, String text) {
  ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
}

/// 举报帖子：原因单选 + 补充说明（上限照 ReportInput），提交走
/// SafetyController（防重复提交、不带私聊明文）。
void showReportSheet(String postId) {
  final context = _rootContext;
  if (context == null || postId.isEmpty) return;
  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => _ReportSheet(postId: postId),
  );
}

class _ReportSheet extends ConsumerStatefulWidget {
  const _ReportSheet({required this.postId});
  final String postId;

  @override
  ConsumerState<_ReportSheet> createState() => _ReportSheetState();
}

class _ReportSheetState extends ConsumerState<_ReportSheet> {
  ReportReason _reason = ReportReason.spam;
  final _detail = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _detail.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    setState(() => _busy = true);
    final ok = await ref
        .read(safetyControllerProvider)
        .submitReport(
          ReportInput(
            targetType: 'post',
            targetId: widget.postId,
            reason: _reason,
            detail: _detail.text.trim(),
          ),
        );
    if (!mounted) return;
    Navigator.pop(context);
    _factSnack(context, ok ? '举报已提交' : '举报提交失败');
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: Padding(
      padding: EdgeInsets.only(
        left: 16,
        right: 16,
        top: 16,
        bottom: 16 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            '举报帖子',
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 8),
          RadioGroup<ReportReason>(
            groupValue: _reason,
            onChanged: (v) {
              if (!_busy && v != null) setState(() => _reason = v);
            },
            child: Column(
              children: [
                for (final reason in ReportReason.values)
                  RadioListTile<ReportReason>(
                    title: Text(reason.label),
                    value: reason,
                    contentPadding: EdgeInsets.zero,
                    dense: true,
                  ),
              ],
            ),
          ),
          TextField(
            controller: _detail,
            maxLength: ReportInput.maxDetailLength,
            minLines: 1,
            maxLines: 3,
            decoration: const InputDecoration(labelText: '补充说明'),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: OutlinedButton(
                  onPressed: _busy ? null : () => Navigator.pop(context),
                  style: OutlinedButton.styleFrom(
                    minimumSize: const Size(0, VexoMetrics.tap),
                  ),
                  child: const Text('取消'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FilledButton(
                  onPressed: _busy ? null : _submit,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(0, VexoMetrics.tap),
                  ),
                  child: Text(_busy ? '提交中' : '提交举报'),
                ),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}

/// 翻译公开内容（帖子/评论）：走 AssistantController.translate，
/// 结果按 kind:id 缓存。私聊场景不在此入口（controller 层拒绝）。
/// text 为空时只显示事实，不发请求。
void showTranslateSheet(String kind, String id, String text) {
  final context = _rootContext;
  if (context == null) return;
  showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => _TranslateSheet(kind: kind, id: id, text: text),
  );
}

class _TranslateSheet extends ConsumerStatefulWidget {
  const _TranslateSheet({
    required this.kind,
    required this.id,
    required this.text,
  });
  final String kind;
  final String id;
  final String text;

  @override
  ConsumerState<_TranslateSheet> createState() => _TranslateSheetState();
}

class _TranslateSheetState extends ConsumerState<_TranslateSheet> {
  bool _loading = true;
  TranslateResult? _result;
  bool _failed = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (widget.text.trim().isEmpty) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    final result = await ref
        .read(assistantControllerProvider)
        .translate(
          '${widget.kind}:${widget.id}',
          widget.text,
          scene: widget.kind == 'post'
              ? TranslateScene.post
              : TranslateScene.other,
        );
    if (!mounted) return;
    setState(() {
      _loading = false;
      _result = result;
      _failed = result == null;
    });
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            '翻译',
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
          ),
          const SizedBox(height: 12),
          if (_loading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 24),
              child: Center(child: CircularProgressIndicator()),
            )
          else if (widget.text.trim().isEmpty)
            const Text(
              '没有可以翻译的文字',
              style: TextStyle(color: VexoColors.secondary),
            )
          else if (_failed)
            const Text(
              '翻译失败，请稍后再试',
              style: TextStyle(color: VexoColors.secondary),
            )
          else ...[
            Text(
              _result!.text,
              style: const TextStyle(fontSize: 16, height: 1.5),
            ),
            const SizedBox(height: 8),
            const Text(
              'AI 翻译',
              style: TextStyle(fontSize: 12, color: VexoColors.tertiary),
            ),
          ],
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: OutlinedButton(
              onPressed: () => Navigator.pop(context),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(0, VexoMetrics.tap),
              ),
              child: const Text('关闭'),
            ),
          ),
        ],
      ),
    ),
  );
}
