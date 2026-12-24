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

/// 发布/编辑技能交换。校验照 ExchangeInput（分类必选、我会/我想要
/// 各 ≤200 字、补充说明 ≤500 字），校验失败事实文案不发请求。
class ExchangeEditPage extends ConsumerStatefulWidget {
  const ExchangeEditPage({super.key, this.exchangeId});

  /// null = 发布；非 null = 编辑已有帖。
  final String? exchangeId;

  @override
  ConsumerState<ExchangeEditPage> createState() => _ExchangeEditPageState();
}

class _ExchangeEditPageState extends ConsumerState<ExchangeEditPage> {
  final _offers = TextEditingController();
  final _wants = TextEditingController();
  final _note = TextEditingController();
  ExchangeCategory? _category;
  String? _error;
  bool _busy = false;
  bool _seeded = false;

  bool get _isEdit => widget.exchangeId != null;

  @override
  void dispose() {
    _offers.dispose();
    _wants.dispose();
    _note.dispose();
    super.dispose();
  }

  void _seed(CocreationController controller) {
    if (_seeded || !_isEdit) return;
    final post = controller.exchangeOf(widget.exchangeId!);
    if (post == null) return;
    _seeded = true;
    _category = post.category == ExchangeCategory.unknown
        ? null
        : post.category;
    _offers.text = post.offers;
    _wants.text = post.wants;
    _note.text = post.note ?? '';
  }

  Future<void> _submit() async {
    final input = ExchangeInput(
      category: _category ?? ExchangeCategory.unknown,
      offers: _offers.text,
      wants: _wants.text,
      note: _note.text,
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
    final ok = _isEdit
        ? await controller.editExchange(widget.exchangeId!, input)
        : await controller.publishExchange(input);
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      if (context.canPop()) {
        context.pop();
      } else {
        context.go('/co');
      }
    } else {
      showFactSnack(context, _isEdit ? '保存失败' : '发布失败');
    }
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final controller = ref.watch(cocreationControllerProvider);
    _seed(controller);
    final missing =
        _isEdit && controller.exchangeOf(widget.exchangeId!) == null;
    return Scaffold(
      appBar: AppBar(title: Text(_isEdit ? '编辑技能交换' : '发布技能交换')),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : missing
            ? const StateMessage(text: '技能交换不存在或未加载')
            : WideContent(
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Text(tr('分类'),
                      style: TextStyle(
                        fontSize: 13,
                        color: VexoColors.tertiary,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        for (final c in ExchangeCategory.values)
                          if (c != ExchangeCategory.unknown)
                            ChoiceChip(
                              label: Text(c.label),
                              selected: _category == c,
                              showCheckmark: false,
                              onSelected: (_) => setState(() => _category = c),
                              labelStyle: TextStyle(
                                fontSize: 13,
                                color: _category == c
                                    ? VexoColors.onAccent
                                    : VexoColors.secondary,
                              ),
                              selectedColor: VexoColors.accent,
                              backgroundColor: VexoColors.surface2,
                              side: const BorderSide(color: VexoColors.line),
                              materialTapTargetSize:
                                  MaterialTapTargetSize.padded,
                            ),
                      ],
                    ),
                    const SizedBox(height: 20),
                    TextField(
                      controller: _offers,
                      maxLength: 200,
                      maxLines: 3,
                      decoration: InputDecoration(labelText: tr('我会什么')),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _wants,
                      maxLength: 200,
                      maxLines: 3,
                      decoration: InputDecoration(labelText: tr('我想要什么')),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _note,
                      maxLength: 500,
                      maxLines: 4,
                      decoration: InputDecoration(labelText: tr('补充说明')),
                    ),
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
                      child: Text(_busy ? '提交中' : (_isEdit ? '保存' : '发布')),
                    ),
                  ],
                ),
              ),
      ),
    );
  }
}
