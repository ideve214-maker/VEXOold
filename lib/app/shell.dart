import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../core/i18n/i18n.dart';
import '../core/theme/vexo_theme.dart';

const branchLabels = ['首页', '社区', '共创', '聊天', '我的'];
const branchIcons = [Icons.home, Icons.groups, Icons.auto_awesome, Icons.chat_bubble, Icons.person];

class VexoShell extends StatelessWidget {
  const VexoShell({super.key, required this.shell});
  final StatefulNavigationShell shell;

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, constraints) {
        final windows = Theme.of(context).platform == TargetPlatform.windows;
        final side = windows && constraints.maxWidth >= 600;
        final extended = side && constraints.maxWidth >= 1280;
        final navWidth = extended
            ? (constraints.maxWidth * .15).clamp(208.0, 288.0).toDouble()
            : 76.0;
        // Keep the branch Navigator in the same element position across breakpoints.
        return Scaffold(
          body: Row(children: [
            SizedBox(
              width: side ? navWidth : 0,
              child: side ? SafeArea(
                child: Material(
                  color: VexoColors.surface,
                  child: ListView(
                    children: List.generate(branchLabels.length, (i) =>
                      _NavItem(
                        index: i, selected: shell.currentIndex == i, extended: extended,
                        onPressed: () => shell.goBranch(i, initialLocation: false),
                      ),
                    ),
                  ),
                ),
              ) : const SizedBox.shrink(),
            ),
            Expanded(child: shell),
          ]),
          bottomNavigationBar: side ? null : SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 4, 12, 12),
              child: Material(
                color: VexoColors.surface,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(28),
                  side: const BorderSide(color: VexoColors.line),
                ),
                child: Row(children: List.generate(branchLabels.length, (i) =>
                  Expanded(child: _NavItem(
                    index: i, selected: shell.currentIndex == i, extended: false,
                    onPressed: () => shell.goBranch(i, initialLocation: false),
                  )),
                )),
              ),
            ),
          ),
        );
      });
}

class _NavItem extends StatelessWidget {
  const _NavItem({required this.index, required this.selected,
    required this.extended, required this.onPressed});
  final int index;
  final bool selected;
  final bool extended;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final color = selected ? VexoColors.accent : VexoColors.secondary;
    final icon = Icon(branchIcons[index], color: color, size: 24);
    final label = Text(tr(branchLabels[index]), textAlign: TextAlign.center,
      style: TextStyle(color: color, fontSize: 12,
        fontWeight: selected ? FontWeight.w600 : FontWeight.w400));
    return Semantics(
      selected: selected, button: true,
      child: InkWell(
        onTap: onPressed,
        borderRadius: BorderRadius.circular(28),
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 56),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 6),
            child: extended
                ? Row(mainAxisAlignment: MainAxisAlignment.center,
                    children: [icon, const SizedBox(width: 10), label])
                : Column(mainAxisAlignment: MainAxisAlignment.center,
                    mainAxisSize: MainAxisSize.min, children: [icon, label]),
          ),
        ),
      ),
    );
  }
}
