import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import 'data/profile_dto.dart';
import 'profile_widgets.dart';
import 'state/profile_controller.dart';

/// 编辑资料。昵称/简介/性别/生日/头像颜色走 POST /api/me/profile；
/// 头像图/封面恢复默认走 POST /api/me/look。
/// TODO 媒体选择未接入：需 media 上传接口（POST /api/media +
/// ticket）与系统相册/裁剪插件，接入后把 media id 传给
/// ProfileController.updateLook(LookInput(avatarImage:/cover:))。
/// 在此之前选择按钮只显示事实状态，不伪装可用。
class EditProfilePage extends ConsumerStatefulWidget {
  const EditProfilePage({super.key});

  @override
  ConsumerState<EditProfilePage> createState() => _EditProfilePageState();
}

class _EditProfilePageState extends ConsumerState<EditProfilePage> {
  final _name = TextEditingController();
  final _bio = TextEditingController();
  final _birthday = TextEditingController();
  String _gender = '';
  String? _avatarColor;
  bool _seeded = false;
  bool _busy = false;

  static const _colors = [
    '#2D88FF',
    '#3DB8A8',
    '#C8A96A',
    '#D4655A',
    '#7A5AF8',
    '#3A3F46',
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _seed());
  }

  Future<void> _seed() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    final controller = ref.read(profileControllerProvider);
    if (controller.myProfile == null) await controller.loadMe();
    if (!mounted) return;
    final profile = controller.myProfile;
    if (profile != null && !_seeded) {
      _seeded = true;
      _name.text = profile.displayName ?? '';
      _bio.text = profile.bio ?? '';
      _birthday.text = profile.birthday ?? '';
      _gender = profile.gender ?? '';
      _avatarColor = profile.avatarColor;
      setState(() {});
    }
  }

  @override
  void dispose() {
    _name.dispose();
    _bio.dispose();
    _birthday.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    final name = _name.text.trim();
    if (name.isEmpty) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('昵称不能为空')));
      return;
    }
    setState(() => _busy = true);
    final ok = await ref
        .read(profileControllerProvider)
        .editProfile(
          EditProfileInput(
            displayName: name,
            bio: _bio.text.trim(),
            gender: _gender,
            birthday: _birthday.text.trim(),
            avatarColor: _avatarColor,
          ),
        );
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) {
      Navigator.of(context).pop();
    } else {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('保存失败')));
    }
  }

  Future<void> _resetLook({required bool avatar}) async {
    setState(() => _busy = true);
    final ok = await ref
        .read(profileControllerProvider)
        .updateLook(
          avatar
              ? const LookInput(avatarImage: '')
              : const LookInput(cover: ''),
        );
    if (!mounted) return;
    setState(() => _busy = false);
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(ok ? '已恢复默认' : '恢复默认失败')));
  }

  void _mediaNotReady() {
    // TODO 媒体选择接入点：相册选择 → POST /api/media 上传 →
    // updateLook(mediaId)。未接入前只报事实。
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('媒体选择未接入')));
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final profile = ref.watch(profileControllerProvider).myProfile;
    return Scaffold(
      appBar: AppBar(
        title: const Text('编辑资料'),
        actions: [
          TextButton(
            onPressed: _busy || phase != SessionPhase.signedIn ? null : _save,
            child: Text(_busy ? '保存中' : '保存'),
          ),
        ],
      ),
      body: SafeArea(
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : WideContent(
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    _lookSection(profile),
                    const SizedBox(height: 24),
                    TextField(
                      controller: _name,
                      maxLength: 30,
                      decoration: const InputDecoration(labelText: '昵称'),
                    ),
                    const SizedBox(height: 12),
                    TextField(
                      controller: _bio,
                      maxLength: 200,
                      maxLines: 3,
                      decoration: const InputDecoration(labelText: '简介'),
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      '性别',
                      style: TextStyle(
                        fontSize: 13,
                        color: VexoColors.secondary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    SegmentedButton<String>(
                      segments: const [
                        ButtonSegment(value: '', label: Text('未设置')),
                        ButtonSegment(value: 'female', label: Text('女')),
                        ButtonSegment(value: 'male', label: Text('男')),
                      ],
                      selected: {_gender},
                      onSelectionChanged: (v) =>
                          setState(() => _gender = v.first),
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      controller: _birthday,
                      keyboardType: TextInputType.datetime,
                      decoration: const InputDecoration(
                        labelText: '生日',
                        hintText: '2000-01-01',
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Text(
                      '头像颜色',
                      style: TextStyle(
                        fontSize: 13,
                        color: VexoColors.secondary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 12,
                      children: [
                        for (final color in _colors)
                          InkWell(
                            onTap: () => setState(() => _avatarColor = color),
                            borderRadius: BorderRadius.circular(24),
                            child: Container(
                              width: 48,
                              height: 48,
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: parseAvatarColor(color),
                                border: Border.all(
                                  color: _avatarColor == color
                                      ? VexoColors.accent
                                      : VexoColors.line,
                                  width: _avatarColor == color ? 3 : 1,
                                ),
                              ),
                              child: _avatarColor == color
                                  ? const Icon(Icons.check, size: 20)
                                  : null,
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _lookSection(ProfileDto? profile) {
    final coverUrl = resolveMediaUrl(profile?.cover);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SizedBox(
          height: 140,
          child: Stack(
            fit: StackFit.expand,
            children: [
              coverUrl == null
                  ? const ColoredBox(color: VexoColors.surface2)
                  : Image.network(
                      coverUrl,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) =>
                          const ColoredBox(color: VexoColors.surface2),
                    ),
              Positioned(
                right: 12,
                bottom: 12,
                child: OutlinedButton(
                  onPressed: _mediaNotReady,
                  child: const Text('更换封面'),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            if (profile != null) VexoAvatar.profile(profile, size: 64),
            const SizedBox(width: 16),
            OutlinedButton(
              onPressed: _mediaNotReady,
              child: const Text('更换头像'),
            ),
          ],
        ),
        const SizedBox(height: 8),
        Row(
          children: [
            TextButton(
              onPressed: _busy || profile?.avatarImage == null
                  ? null
                  : () => _resetLook(avatar: true),
              child: const Text('恢复默认头像'),
            ),
            TextButton(
              onPressed: _busy || profile?.cover == null
                  ? null
                  : () => _resetLook(avatar: false),
              child: const Text('恢复默认封面'),
            ),
          ],
        ),
      ],
    );
  }
}
