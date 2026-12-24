import 'package:flutter/material.dart';
import '../core/i18n/i18n.dart';
import '../core/theme/vexo_theme.dart';

/// IndexedStack preserves all segment subtrees. PageStorage keys preserve offsets.
/// Stage 2 replaces placeholders with independently keyed feed scroll views.
class SegmentedPage extends StatefulWidget {
  const SegmentedPage({
    super.key,
    required this.title,
    required this.labels,
    required this.storagePrefix,
    this.actions,
  });
  final String title;
  final List<String> labels;
  final String storagePrefix;
  final List<Widget>? actions;

  @override
  State<SegmentedPage> createState() => _SegmentedPageState();
}

class _SegmentedPageState extends State<SegmentedPage> {
  int _selected = 0;
  final _bucket = PageStorageBucket();

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(widget.title), actions: widget.actions),
        body: SafeArea(
          top: false, bottom: false,
          child: Column(
            children: [
              Material(
                color: VexoColors.surface,
                child: Row(
                  children: List.generate(widget.labels.length, (i) =>
                    Expanded(
                      child: InkWell(
                        onTap: () => setState(() => _selected = i),
                        child: Semantics(
                          selected: _selected == i,
                          button: true,
                          child: Container(
                            constraints: const BoxConstraints(minHeight: 48),
                            alignment: Alignment.center,
                            padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 10),
                            decoration: BoxDecoration(border: Border(bottom: BorderSide(
                              width: 3,
                              color: _selected == i ? VexoColors.accent : Colors.transparent,
                            ))),
                            child: Text(widget.labels[i], textAlign: TextAlign.center,
                                style: TextStyle(fontSize: 13, color: _selected == i
                                    ? VexoColors.accent : VexoColors.secondary)),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
              Expanded(child: PageStorage(
                bucket: _bucket,
                child: IndexedStack(
                  index: _selected,
                  children: List.generate(widget.labels.length, (i) =>
                    ListView(
                      key: PageStorageKey('${widget.storagePrefix}.$i'),
                      padding: const EdgeInsets.all(24),
                      children: [
                        SizedBox(height: 32),
                        Center(child: Text(tr('功能尚未接入'))),
                      ],
                    ),
                  ),
                ),
              )),
            ],
          ),
        ),
      );
}
