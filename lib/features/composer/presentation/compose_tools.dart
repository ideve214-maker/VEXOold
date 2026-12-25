import 'dart:io';
import 'dart:typed_data';
import '../../../core/i18n/i18n.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth/session.dart';
import '../state/compose_controller.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/media/crop_page.dart';
import '../../../core/media/image_pick.dart';
import '../../../core/media/media_grid.dart';
import '../../../core/media/media_repository.dart';

class ComposeTools extends ConsumerWidget {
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


  bool _official(WidgetRef ref) {
    try {
      final user = ref.watch(sessionProvider).user;
      if (user == null) return false;
      final g = user['g'];
      final badge = user['badge'];
      return (g != null && g.toString().isNotEmpty) ||
          (badge != null && badge.toString().isNotEmpty);
    } on StateError {
      return false;
    }
  }

  Future<DateTime?> _pickDateTime(BuildContext context, DateTime? initial) async {
    final now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: initial ?? now.add(const Duration(days: 1)),
      firstDate: now,
      lastDate: now.add(const Duration(days: 365)),
    );
    if (date == null || !context.mounted) return null;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(initial ?? now.add(const Duration(days: 1))),
    );
    if (time == null) return null;
    return DateTime(date.year, date.month, date.day, time.hour, time.minute);
  }

  void _toast(BuildContext context, String text) =>
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr(text))));

  Future<void> _poll(BuildContext context) async {
    final existing = controller.draft.poll;
    final question = TextEditingController(text: existing?['question']?.toString() ?? '');
    final options = <TextEditingController>[
      for (final o in (existing?['options'] as List? ?? const ['', '']))
        TextEditingController(text: o.toString()),
    ];
    var multiple = existing?['allowMultiple'] == true;
    DateTime? closesAt = existing?['closesAt'] is num
        ? DateTime.fromMillisecondsSinceEpoch((existing!['closesAt'] as num).toInt())
        : null;
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: Text(tr('发起投票')),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextField(controller: question, maxLength: 200, decoration: InputDecoration(labelText: tr('投票问题'))),
              for (var i = 0; i < options.length; i++)
                Row(children: [
                  Expanded(child: TextField(controller: options[i], maxLength: 80, decoration: InputDecoration(labelText: trf('选项 {0}', [i + 1])))),
                  if (options.length > 2)
                    IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() => options.removeAt(i).dispose())),
                ]),
              if (options.length < 10)
                TextButton(onPressed: () => setState(() => options.add(TextEditingController())), child: Text(tr('+ 添加选项'))),
              SwitchListTile(title: Text(tr('多选')), value: multiple, onChanged: (v) => setState(() => multiple = v)),
              ListTile(
                title: Text(tr('截止时间（可选）')),
                subtitle: Text(closesAt == null ? '不设' : '$closesAt'),
                trailing: const Icon(Icons.schedule),
                onTap: () async {
                  final picked = await _pickDateTime(context, closesAt);
                  if (picked != null) setState(() => closesAt = picked);
                },
              ),
              Text(tr('每人只能投一次，投票后可以看到实时结果。')),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: Text(tr('取消'))),
            FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(tr('完成'))),
          ],
        ),
      ),
    );
    if (ok == true && context.mounted) {
      final q = question.text.trim();
      final opts = [for (final o in options) o.text.trim()].where((o) => o.isNotEmpty).toList();
      if (q.isEmpty) {
        _toast(context, '请填写投票问题');
      } else if (opts.length < 2) {
        _toast(context, '至少需要 2 个选项');
      } else if (opts.toSet().length != opts.length) {
        _toast(context, '选项不能重复');
      } else if (closesAt != null && !closesAt!.isAfter(DateTime.now())) {
        _toast(context, '截止时间必须是未来的时间');
      } else {
        controller.setPoll({
          'question': q,
          'options': opts,
          'allowMultiple': multiple,
          'closesAt': closesAt?.millisecondsSinceEpoch,
        });
      }
    }
    question.dispose();
    for (final o in options) {
      o.dispose();
    }
  }

  Future<void> _activity(BuildContext context, WidgetRef ref) async {
    final existing = controller.draft.activity;
    final title = TextEditingController(text: existing?['title']?.toString() ?? '');
    final place = TextEditingController(text: existing?['place']?.toString() ?? '');
    final url = TextEditingController(text: existing?['onlineUrl']?.toString() ?? '');
    final cap = TextEditingController(text: existing?['cap']?.toString() ?? '');
    final desc = TextEditingController(text: existing?['description']?.toString() ?? '');
    var online = existing?['online'] == true;
    Object? coverId = existing?['coverMediaId'];
    Uint8List? coverBytes;
    var coverUploading = false;
    DateTime? startsAt = existing?['startsAt'] is num
        ? DateTime.fromMillisecondsSinceEpoch((existing!['startsAt'] as num).toInt())
        : null;
    DateTime? endsAt = existing?['endsAt'] is num
        ? DateTime.fromMillisecondsSinceEpoch((existing!['endsAt'] as num).toInt())
        : null;
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: Text(tr('发起活动')),
          content: SingleChildScrollView(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              TextField(controller: title, maxLength: 60, decoration: InputDecoration(labelText: tr('活动标题'))),
              InkWell(
                onTap: coverUploading ? null : () async {
                  final binding = ref.read(cdBindingProvider);
                  if (binding == null) { _toast(context, '未登录，无法上传'); return; }
                  PickedImage? picked;
                  try { picked = await pickImage(maxDimension: 1920); } catch (_) {
                    if (context.mounted) _toast(context, '无法读取所选图片');
                    return;
                  }
                  if (picked == null || !context.mounted) return;
                  final cropped = await cropImage(context, picked.bytes, avatar: false);
                  if (cropped == null || !context.mounted) return;
                  setState(() { coverBytes = cropped; coverUploading = true; });
                  _toast(context, '正在上传封面…');
                  try {
                    final uploaded = await binding.media.uploadBytes(cropped, 'activity-cover.jpg', mime: 'image/jpeg');
                    setState(() { coverId = uploaded.id; coverUploading = false; });
                  } catch (_) {
                    setState(() { coverBytes = null; coverUploading = false; });
                    if (context.mounted) _toast(context, '上传失败');
                  }
                },
                child: Container(
                  height: 120, width: double.infinity,
                  decoration: BoxDecoration(borderRadius: BorderRadius.circular(12), border: Border.all(color: Theme.of(context).dividerColor)),
                  clipBehavior: Clip.antiAlias,
                  child: coverBytes != null
                      ? Image.memory(coverBytes!, fit: BoxFit.cover)
                      : coverId != null && ref.read(cdBindingProvider) != null
                          ? MediaImage(repository: ref.read(cdBindingProvider)!.media, media: MediaRef(id: coverId.toString(), kind: 'image'))
                          : Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                              const Icon(Icons.photo_camera_outlined),
                              Text(tr('添加封面（可选）')),
                            ]),
                ),
              ),
              if (coverId != null || coverBytes != null)
                Align(alignment: Alignment.centerLeft, child: TextButton(
                  onPressed: coverUploading ? null : () => setState(() { coverId = null; coverBytes = null; }),
                  child: Text(tr('移除封面')),
                )),
              ListTile(
                title: Text(tr('开始时间')),
                subtitle: Text(startsAt == null ? '请选择' : '$startsAt'),
                trailing: const Icon(Icons.schedule),
                onTap: () async {
                  final picked = await _pickDateTime(context, startsAt);
                  if (picked != null) setState(() => startsAt = picked);
                },
              ),
              ListTile(
                title: Text(tr('结束时间（可选）')),
                subtitle: Text(endsAt == null ? '不设' : '$endsAt'),
                trailing: const Icon(Icons.schedule),
                onTap: () async {
                  final picked = await _pickDateTime(context, endsAt ?? startsAt);
                  if (picked != null) setState(() => endsAt = picked);
                },
              ),
              SwitchListTile(title: Text(tr('线上活动')), value: online, onChanged: (v) => setState(() => online = v)),
              if (online)
                TextField(controller: url, decoration: InputDecoration(labelText: tr('线上链接（可选）')))
              else
                TextField(controller: place, maxLength: 100, decoration: InputDecoration(labelText: tr('地点'))),
              TextField(controller: cap, keyboardType: TextInputType.number, decoration: InputDecoration(labelText: tr('人数上限（可选）'))),
              TextField(controller: desc, maxLength: 2000, maxLines: 4, decoration: InputDecoration(labelText: tr('活动介绍'))),
            ]),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: Text(tr('取消'))),
            FilledButton(onPressed: coverUploading ? null : () => Navigator.pop(context, true), child: Text(tr('完成'))),
          ],
        ),
      ),
    );
    if (ok == true && context.mounted) {
      final capValue = cap.text.trim().isEmpty ? null : int.tryParse(cap.text.trim());
      if (title.text.trim().isEmpty) {
        _toast(context, '请填写活动标题');
      } else if (startsAt == null) {
        _toast(context, '请选择开始时间');
      } else if (!startsAt!.isAfter(DateTime.now())) {
        _toast(context, '开始时间必须是未来的时间');
      } else if (endsAt != null && !endsAt!.isAfter(startsAt!)) {
        _toast(context, '结束时间要晚于开始时间');
      } else if (!online && place.text.trim().isEmpty) {
        _toast(context, '请填写活动地点');
      } else if (online && url.text.trim().isNotEmpty && !RegExp(r'^https?://', caseSensitive: false).hasMatch(url.text.trim())) {
        _toast(context, '链接需以 http:// 或 https:// 开头');
      } else if (cap.text.trim().isNotEmpty && (capValue == null || capValue < 1)) {
        _toast(context, '人数上限至少为 1');
      } else {
        controller.setActivity({
          'title': title.text.trim(),
          'startsAt': startsAt!.millisecondsSinceEpoch,
          'endsAt': endsAt?.millisecondsSinceEpoch,
          'online': online,
          'place': online ? '' : place.text.trim(),
          'onlineUrl': online ? url.text.trim() : '',
          'description': desc.text.trim(),
          'cap': capValue,
          'coverMediaId': coverId,
        });
      }
    }
    for (final c in [title, place, url, cap, desc]) {
      c.dispose();
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) => ListenableBuilder(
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
                label: Text(trf('标记好友 {0}', [controller.draft.tags.length])),
                onPressed:
                    controller.busy || controller.binding.tagPeople == null
                    ? null
                    : () => _tags(context),
              ),
            ],
          ),
        if (controller.ordinary && _official(ref)) ...[
          Wrap(spacing: 8, children: [
            ActionChip(
              avatar: const Icon(Icons.poll_outlined, size: 18),
              label: Text(tr('投票')),
              onPressed: controller.busy ? null : () => _poll(context),
            ),
            ActionChip(
              avatar: const Icon(Icons.event_outlined, size: 18),
              label: Text(tr('活动')),
              onPressed: controller.busy ? null : () => _activity(context, ref),
            ),
          ]),
          if (controller.draft.poll != null)
            ListTile(
              leading: const Icon(Icons.poll_outlined),
              title: Text('${controller.draft.poll!['question']}'),
              subtitle: Text(
                  trf('{0} 个选项 · {1}', [(controller.draft.poll!['options'] as List).length, controller.draft.poll!['allowMultiple'] == true ? tr('多选') : tr('单选')])),
              trailing: IconButton(
                tooltip: tr('移除'),
                icon: const Icon(Icons.close),
                onPressed: () => controller.setPoll(null),
              ),
              onTap: () => _poll(context),
            ),
          if (controller.draft.activity != null)
            ListTile(
              leading: const Icon(Icons.event_outlined),
              title: Text('${controller.draft.activity!['title']}'),
              trailing: IconButton(
                tooltip: tr('移除'),
                icon: const Icon(Icons.close),
                onPressed: () => controller.setActivity(null),
              ),
              onTap: () => _activity(context, ref),
            ),
        ],
        if (controller.quoteOf == null)
          TextButton.icon(
            onPressed: controller.busy ? null : () => _pick(context),
            icon: const Icon(Icons.photo_library_outlined),
            label: Text(
              trf('照片 / 视频 {0}/{1}', [controller.draft.attachments.length, controller.maxAttachments]),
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
