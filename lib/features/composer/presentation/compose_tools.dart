import 'dart:io';
import '../../../core/i18n/i18n.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../state/compose_controller.dart';
import '../../../core/cd/cd_api.dart';

class ComposeTools extends StatelessWidget {
  const ComposeTools({super.key, required this.controller});
  final ComposeController controller;
  Future<void> _pick(BuildContext context) async {
    try {
      final result = await FilePicker.platform.pickFiles(
        type: FileType.media,
        allowMultiple: controller.maxAttachments > 1,
      );
      if (result == null) return;
      for (final f in result.files.take(
        controller.maxAttachments - controller.draft.attachments.length,
      )) {
        if (f.path == null) continue;
        final kind =
            RegExp(
              r'\.(mp4|webm|mov|m4v)$',
              caseSensitive: false,
            ).hasMatch(f.name)
            ? 'video'
            : 'image';
        await controller.add(File(f.path!), f.name, kind);
      }
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(tr("附件选择失败"))));
      }
    }
  }

  Future<void> _location(BuildContext context) async {
    final input = TextEditingController(text: controller.draft.loc);
    final recent = await controller.store.recentLocations();
    if (!context.mounted) {
      input.dispose();
      return;
    }
    final result = await showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('位置')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: input,
              maxLength: 80,
              decoration: InputDecoration(hintText: tr('位置')),
            ),
            Wrap(
              children: recent
                  .map(
                    (s) => ActionChip(
                      label: Text(s),
                      onPressed: () => input.text = s,
                    ),
                  )
                  .toList(),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(tr('取消')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, input.text),
            child: Text(tr('确定')),
          ),
        ],
      ),
    );
    input.dispose();
    if (result != null) controller.setLocation(result);
  }

  Future<void> _tags(BuildContext context) async {
    final load = controller.binding.tagPeople;
    if (load == null) return;
    List<Json> items;
    try {
      items = await load();
    } catch (_) {
      return;
    }
    if (!context.mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) => SafeArea(
          child: ListView(
            children: [
              ListTile(title: Text(tr('标记好友'))),
              for (final item in items)
                if (idOf(item['id']) != null)
                  CheckboxListTile(
                    title: Text(
                      str(item['displayName']).isNotEmpty
                          ? str(item['displayName'])
                          : str(item['username']),
                    ),
                    value: controller.draft.tags.any(
                      (id) => id.toString() == item['id'].toString(),
                    ),
                    onChanged: (_) {
                      controller.toggleTag(item['id'] as Object);
                      setState(() {});
                    },
                  ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: controller,
    builder: (context, _) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (controller.ordinary)
          Wrap(
            spacing: 8,
            children: [
              DropdownButton<String>(
                value: audienceLabels.containsKey(controller.draft.aud)
                    ? controller.draft.aud
                    : 'public',
                items: audienceLabels.entries
                    .map(
                      (e) =>
                          DropdownMenuItem(value: e.key, child: Text(e.value)),
                    )
                    .toList(),
                onChanged: controller.busy
                    ? null
                    : (v) => controller.setAudience(v!),
              ),
              PopupMenuButton<String>(
                tooltip: tr('心情'),
                onSelected: controller.setMood,
                itemBuilder: (_) => [
                  PopupMenuItem(value: '', child: Text(tr('清除心情'))),
                  ...moods.map((m) => PopupMenuItem(value: m, child: Text(m))),
                ],
                child: Chip(
                  label: Text(
                    controller.draft.mood.isEmpty
                        ? '心情'
                        : controller.draft.mood,
                  ),
                ),
              ),
              ActionChip(
                label: Text(
                  controller.draft.loc.isEmpty ? '位置' : controller.draft.loc,
                ),
                onPressed: controller.busy ? null : () => _location(context),
              ),
              ActionChip(
                label: Text('标记好友 ${controller.draft.tags.length}'),
                onPressed:
                    controller.busy || controller.binding.tagPeople == null
                    ? null
                    : () => _tags(context),
              ),
            ],
          ),
        if (controller.quoteOf == null)
          TextButton.icon(
            onPressed: controller.busy ? null : () => _pick(context),
            icon: const Icon(Icons.photo_library_outlined),
            label: Text(
              '照片 / 视频 ${controller.draft.attachments.length}/${controller.maxAttachments}',
            ),
          ),
        for (var i = 0; i < controller.draft.attachments.length; i++)
          ListTile(
            key: ValueKey(controller.draft.attachments[i].path),
            leading: controller.draft.attachments[i].kind == 'image'
                ? Image.file(
                    File(controller.draft.attachments[i].path),
                    width: 48,
                    height: 48,
                    fit: BoxFit.cover,
                    errorBuilder: (_, __, ___) =>
                        const Icon(Icons.broken_image),
                  )
                : const Icon(Icons.video_file),
            title: Text(controller.draft.attachments[i].name),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                IconButton(
                  tooltip: tr('前移'),
                  onPressed: controller.busy || i == 0
                      ? null
                      : () => controller.move(i, -1),
                  icon: const Icon(Icons.arrow_upward),
                ),
                IconButton(
                  tooltip: tr('后移'),
                  onPressed:
                      controller.busy ||
                          i == controller.draft.attachments.length - 1
                      ? null
                      : () => controller.move(i, 1),
                  icon: const Icon(Icons.arrow_downward),
                ),
                IconButton(
                  tooltip: tr('移除'),
                  onPressed: controller.busy
                      ? null
                      : () => controller.removeAt(i),
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
          ),
      ],
    ),
  );
}
