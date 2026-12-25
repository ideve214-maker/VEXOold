import 'dart:convert';
import '../../core/i18n/i18n.dart';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import '../relations/state/relations_controller.dart';
import '../chat/data/e2ee_engine.dart';
import '../safety/data/export_decrypt.dart';
import '../safety/data/safety_dto.dart';
import '../safety/state/safety_controller.dart';
import '../settings/data/settings_dto.dart';
import '../settings/state/settings_controller.dart';

/// 设置。皮肤/语言/字体/主题/音效/触觉/减少动效接 SettingsController；
/// 隐私、安全为子页。文案只写事实。预览模式不发请求、不显示假数据。
class SettingsPage extends ConsumerStatefulWidget {
  const SettingsPage({super.key});

  @override
  ConsumerState<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends ConsumerState<SettingsPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final settings = ref.read(settingsControllerProvider);
      if (!settings.loaded) settings.load();
    });
  }

  Future<void> _patch(Future<bool> Function() action) async {
    final ok = await action();
    if (!mounted || ok) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(tr('保存失败'))));
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final settings = ref.watch(settingsControllerProvider);
    final prefs = settings.prefs;
    final controller = ref.read(settingsControllerProvider);
    return Scaffold(
      appBar: AppBar(title: Text(tr('设置'))),
      body: SafeArea(
        top: false,
        bottom: false,
        child: WideContent(
          child: ListView(
            key: const PageStorageKey('settings'),
            children: [
              const _SectionTitle('外观'),
              _ChoiceTile(
                title: '皮肤',
                value: prefs.skin,
                onTap: () => _chooseSkin(prefs.skin),
              ),
              _ChoiceTile(
                title: '主题',
                value: switch (prefs.theme) {
                  ThemePreference.dark => '深色',
                  ThemePreference.light => '浅色',
                  ThemePreference.system => '跟随系统',
                },
                onTap: () => _choose<ThemePreference>(
                  title: '主题',
                  current: prefs.theme,
                  options: const [
                    (ThemePreference.dark, '深色'),
                    (ThemePreference.light, '浅色'),
                    (ThemePreference.system, '跟随系统'),
                  ],
                  onPick: (v) => _patch(() => controller.setTheme(v)),
                ),
              ),
              _ChoiceTile(
                title: '字体大小',
                value: switch (prefs.uiSize) {
                  UiSize.sm => '小',
                  UiSize.md => '中',
                  UiSize.lg => '大',
                },
                onTap: () => _choose<UiSize>(
                  title: '字体大小',
                  current: prefs.uiSize,
                  options: const [
                    (UiSize.sm, '小'),
                    (UiSize.md, '中'),
                    (UiSize.lg, '大'),
                  ],
                  onPick: (v) => _patch(() => controller.setUiSize(v)),
                ),
              ),
              _ChoiceTile(
                title: '语言',
                value: prefs.language == AppLanguage.zh ? '中文' : 'English',
                onTap: () => _choose<AppLanguage>(
                  title: '语言',
                  current: prefs.language,
                  options: const [
                    (AppLanguage.zh, '中文'),
                    (AppLanguage.en, 'English'),
                  ],
                  onPick: (v) => _patch(() => controller.setLanguage(v)),
                ),
              ),
              SwitchListTile(
                title: Text(tr('VIP 主题')),
                value: prefs.vipThemeEnabled,
                onChanged: (v) =>
                    _patch(() => controller.setVipThemeEnabled(v)),
              ),
              const _SectionTitle('反馈'),
              SwitchListTile(
                title: Text(tr('音效')),
                value: prefs.sound,
                onChanged: (v) => _patch(() => controller.setSound(v)),
              ),
              SwitchListTile(
                title: Text(tr('触觉反馈')),
                value: prefs.haptic,
                onChanged: (v) => _patch(() => controller.setHaptic(v)),
              ),
              SwitchListTile(
                title: Text(tr('减少动效')),
                value: prefs.reducedMotion,
                onChanged: (v) => _patch(() => controller.setReducedMotion(v)),
              ),
              const _SectionTitle('账号'),
              _NavTile(
                title: '隐私',
                onTap: () => context.push('/settings/privacy'),
              ),
              _NavTile(
                title: '安全',
                onTap: () => context.push('/settings/safety'),
              ),
              // 旧版与现 controller 均无通知偏好字段，不编造开关；
              // 入口直达通知中心，推送注册 TODO 阶段5。
              _NavTile(
                title: '通知',
                onTap: () => context.push('/notifications'),
              ),
              _NavTile(
                title: '关于',
                onTap: () => context.push('/settings/about'),
              ),
              ListTile(
                title: Text(tr('版本')),
                // TODO 版本号待打包批次接 package_info，现与 pubspec 一致。
                trailing: Text(
                  '2.1.8+1',
                  style: TextStyle(color: VexoColors.secondary),
                ),
              ),
              if (phase == SessionPhase.signedIn)
                ListTile(
                  title: Text(tr('退出登录'),
                    style: TextStyle(color: VexoColors.danger),
                  ),
                  onTap: _confirmLogout,
                ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _chooseSkin(String current) async {
    final picked = await showDialog<String>(
      context: context,
      builder: (context) => SimpleDialog(
        title: Text(tr('皮肤')),
        children: [
          for (final skin in skinCatalog)
            SimpleDialogOption(
              onPressed: () => Navigator.pop(context, skin.id),
              child: Row(
                children: [
                  Container(
                    width: 56,
                    height: 36,
                    decoration: BoxDecoration(
                      color: skin.bg,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: skin.accent),
                    ),
                    child: Align(
                      alignment: Alignment.bottomLeft,
                      child: Container(
                        width: 22,
                        height: 8,
                        margin: const EdgeInsets.all(4),
                        decoration: BoxDecoration(
                          color: skin.accent,
                          borderRadius: BorderRadius.circular(4),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(child: Text(skin.name)),
                  if (skin.id == current) const Icon(Icons.check, size: 20),
                ],
              ),
            ),
        ],
      ),
    );
    if (picked != null && mounted) {
      await _patch(() => ref.read(settingsControllerProvider).setSkin(picked));
    }
  }

  Future<void> _choose<T>({
    required String title,
    required T current,
    required List<(T, String)> options,
    required ValueChanged<T> onPick,
  }) async {
    final picked = await showDialog<T>(
      context: context,
      builder: (context) => SimpleDialog(
        title: Text(title),
        children: [
          for (final (value, label) in options)
            SimpleDialogOption(
              onPressed: () => Navigator.pop(context, value),
              child: Row(
                children: [
                  Expanded(child: Text(label)),
                  if (value == current) const Icon(Icons.check, size: 20),
                ],
              ),
            ),
        ],
      ),
    );
    if (picked != null) onPick(picked);
  }

  Future<void> _confirmLogout() async {
    final yes = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('退出登录？')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('取消')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('退出登录')),
          ),
        ],
      ),
    );
    if (yes == true && mounted) {
      await ref.read(sessionProvider.notifier).logout();
    }
  }
}

/// 隐私子页。乐观更新、失败回滚（SafetyController 语义）。
class PrivacySettingsPage extends ConsumerStatefulWidget {
  const PrivacySettingsPage({super.key});

  @override
  ConsumerState<PrivacySettingsPage> createState() =>
      _PrivacySettingsPageState();
}

class _PrivacySettingsPageState extends ConsumerState<PrivacySettingsPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
      ref.read(safetyControllerProvider).loadPrivacy();
    });
  }

  Future<void> _update(PrivacySettings next) async {
    final ok = await ref.read(safetyControllerProvider).updatePrivacy(next);
    if (!mounted || ok) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(tr('保存失败'))));
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final safety = ref.watch(safetyControllerProvider);
    final privacy = safety.privacy;
    return Scaffold(
      appBar: AppBar(title: Text(tr('隐私'))),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : privacy == null
            ? safety.loading
                  ? const Center(child: CircularProgressIndicator())
                  : StateMessage(
                      text: '隐私设置加载失败',
                      onRetry: () =>
                          ref.read(safetyControllerProvider).loadPrivacy(),
                    )
            : WideContent(
                child: ListView(
                  children: [
                    _ChoiceTile(
                      title: '主页可见范围',
                      value: switch (privacy.profileVisibility) {
                        'friends' => '好友',
                        'private' => '仅自己',
                        _ => '所有人',
                      },
                      onTap: () => _chooseVisibility(privacy),
                    ),
                    _ChoiceTile(
                      title: '好友申请',
                      value: privacy.friendRequests == 'nobody' ? '不接受' : '所有人',
                      onTap: () => _chooseFriendRequests(privacy),
                    ),
                    SwitchListTile(
                      title: Text(tr('显示生日')),
                      value: privacy.showBirthday,
                      onChanged: (v) =>
                          _update(privacy.copyWith(showBirthday: v)),
                    ),
                    SwitchListTile(
                      title: Text(tr('显示年龄')),
                      value: privacy.showAge,
                      onChanged: (v) => _update(privacy.copyWith(showAge: v)),
                    ),
                    SwitchListTile(
                      title: Text(tr('显示性别')),
                      value: privacy.showGender,
                      onChanged: (v) =>
                          _update(privacy.copyWith(showGender: v)),
                    ),
                    SwitchListTile(
                      title: Text(tr('可被搜索')),
                      value: privacy.searchable,
                      onChanged: (v) =>
                          _update(privacy.copyWith(searchable: v)),
                    ),
                  ],
                ),
              ),
      ),
    );
  }

  Future<void> _chooseVisibility(PrivacySettings privacy) async {
    final picked = await _pick<String>(
      title: '主页可见范围',
      current: privacy.profileVisibility,
      options: const [
        ('everyone', '所有人'),
        ('friends', '好友'),
        ('private', '仅自己'),
      ],
    );
    if (picked != null) {
      await _update(privacy.copyWith(profileVisibility: picked));
    }
  }

  Future<void> _chooseFriendRequests(PrivacySettings privacy) async {
    final picked = await _pick<String>(
      title: '好友申请',
      current: privacy.friendRequests,
      options: const [('everyone', '所有人'), ('nobody', '不接受')],
    );
    if (picked != null) {
      await _update(privacy.copyWith(friendRequests: picked));
    }
  }

  Future<String?> _pick<T>({
    required String title,
    required T current,
    required List<(T, String)> options,
  }) => showDialog<String>(
    context: context,
    builder: (context) => SimpleDialog(
      title: Text(title),
      children: [
        for (final (value, label) in options)
          SimpleDialogOption(
            onPressed: () => Navigator.pop(context, value as String),
            child: Row(
              children: [
                Expanded(child: Text(label)),
                if (value == current) const Icon(Icons.check, size: 20),
              ],
            ),
          ),
      ],
    ),
  );
}

/// 安全子页：会话设备、黑名单、改密、导出、注销。
class SafetySettingsPage extends ConsumerStatefulWidget {
  const SafetySettingsPage({super.key});

  @override
  ConsumerState<SafetySettingsPage> createState() => _SafetySettingsPageState();
}

class _SafetySettingsPageState extends ConsumerState<SafetySettingsPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    await Future.wait([
      ref.read(safetyControllerProvider).loadSessions(),
      ref.read(relationsControllerProvider).loadBlocks(),
    ]);
  }

  Future<void> _run(Future<bool> Function() action, String failText) async {
    final ok = await action();
    if (!mounted || ok) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(failText)));
  }

  @override
  Widget build(BuildContext context) {
    final phase = ref.watch(sessionProvider).phase;
    final safety = ref.watch(safetyControllerProvider);
    final relations = ref.watch(relationsControllerProvider);
    return Scaffold(
      appBar: AppBar(title: Text(tr('安全'))),
      body: SafeArea(
        top: false,
        bottom: false,
        child: phase == SessionPhase.preview
            ? const StateMessage(text: '预览模式')
            : WideContent(
                child: ListView(
                  key: const PageStorageKey('settings.safety'),
                  children: [
                    const _SectionTitle('登录设备'),
                    if (safety.loading && safety.sessions.isEmpty)
                      const Padding(
                        padding: EdgeInsets.all(24),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    else if (safety.sessions.isEmpty)
                      ListTile(title: Text(tr('暂无会话记录')))
                    else
                      for (final session in safety.sessions)
                        ListTile(
                          title: Text(session.device ?? '未知设备'),
                          subtitle: Text(
                            [
                              if (session.ip != null) session.ip!,
                              if (session.current) '当前设备',
                            ].join(' · '),
                          ),
                          trailing: session.current
                              ? null
                              : TextButton(
                                  onPressed: () => _run(
                                    () => ref
                                        .read(safetyControllerProvider)
                                        .revokeSession(session.id),
                                    '撤销会话失败',
                                  ),
                                  child: Text(tr('撤销')),
                                ),
                        ),
                    if (safety.otherSessionCount > 0)
                      ListTile(
                        title: Text(tr('撤销其他设备')),
                        onTap: () => _run(
                          () => ref
                              .read(safetyControllerProvider)
                              .revokeOtherSessions(),
                          '撤销失败',
                        ),
                      ),
                    const _SectionTitle('黑名单'),
                    if (relations.blocks.isEmpty)
                      ListTile(title: Text(tr('暂无拉黑用户')))
                    else
                      for (final block in relations.blocks)
                        ListTile(
                          title: Text(block.displayLabel),
                          trailing: TextButton(
                            onPressed: () => _run(
                              () => ref
                                  .read(relationsControllerProvider)
                                  .unblock(block.userId),
                              '解除拉黑失败',
                            ),
                            child: Text(tr('解除拉黑')),
                          ),
                          onTap: () => context.push('/user/${block.userId}'),
                        ),
                    const _SectionTitle('账号'),
                    _NavTile(title: '修改密码', onTap: _changePassword),
                    _NavTile(title: '导出数据', onTap: _exportData),
                    ListTile(
                      title: Text(tr('注销账号'),
                        style: TextStyle(color: VexoColors.danger),
                      ),
                      onTap: _deleteAccount,
                    ),
                  ],
                ),
              ),
      ),
    );
  }

  Future<void> _changePassword() async {
    final oldController = TextEditingController();
    final newController = TextEditingController();
    final submit = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(tr('修改密码')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: oldController,
              obscureText: true,
              decoration: InputDecoration(labelText: tr('当前密码')),
            ),
            const SizedBox(height: 12),
            TextField(
              controller: newController,
              obscureText: true,
              decoration: InputDecoration(
                labelText: tr('新密码'),
                helperText: tr('8–128 位，含字母和数字'),
              ),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(tr('取消')),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(tr('保存')),
          ),
        ],
      ),
    );
    if (submit != true || !mounted) {
      oldController.dispose();
      newController.dispose();
      return;
    }
    if (!isValidPassword(newController.text)) {
      oldController.dispose();
      newController.dispose();
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(tr('新密码需 8–128 位，含字母和数字'))));
      return;
    }
    final ok = await ref
        .read(safetyControllerProvider)
        .changePassword(oldController.text, newController.text);
    oldController.dispose();
    newController.dispose();
    if (!mounted) return;
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(SnackBar(content: Text(ok ? '密码已修改' : '修改密码失败')));
  }

  Future<void> _exportData() async {
    final data = await ref.read(safetyControllerProvider).exportData();
    if (!mounted) return;
    if (data == null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(tr('导出失败'))));
      return;
    }
    // 私聊密文本机解密后写入导出文件（照套壳版 e2eeDecryptExport）；
    // 解不了的保留密文并标注，不阻断导出。
    try {
      await decryptExportOnClient(data, ref.read(e2eeEngineProvider));
    } catch (_) {}
    if (!mounted) return;
    final bytes = Uint8List.fromList(
      utf8.encode(const JsonEncoder.withIndent('  ').convert(data)),
    );
    final name =
        'vexo-export-${DateTime.now().toIso8601String().substring(0, 10)}.json';
    await SharePlus.instance.share(
      ShareParams(
        files: [
          XFile.fromData(bytes, name: name, mimeType: 'application/json'),
        ],
        subject: name,
      ),
    );
  }

  Future<void> _deleteAccount() async {
    final passwordController = TextEditingController();
    var understood = false;
    final submit = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: Text(tr('注销账号？')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(tr('注销后不能自行恢复。用户名和邮箱会匿名，密码作废，所有设备退出，VIP 取消；动态和评论不再对外展示；关注、好友、草稿、收藏和加密设备密钥会被清除。与他人的聊天密文、已上传媒体、支付和举报记录可能保留。请先导出需要保留的数据。'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: passwordController,
                obscureText: true,
                decoration: InputDecoration(labelText: tr('密码')),
              ),
              CheckboxListTile(
                value: understood,
                onChanged: (v) => setLocal(() => understood = v ?? false),
                title: Text(tr('我了解上述后果，确认要注销')),
                controlAffinity: ListTileControlAffinity.leading,
                contentPadding: EdgeInsets.zero,
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(tr('取消')),
            ),
            TextButton(
              onPressed: understood && passwordController.text.isNotEmpty
                  ? () => Navigator.pop(context, true)
                  : null,
              child: Text(tr('注销账号'),
                style: TextStyle(color: VexoColors.danger),
              ),
            ),
          ],
        ),
      ),
    );
    if (submit != true || !mounted) {
      passwordController.dispose();
      return;
    }
    final ok = await ref
        .read(safetyControllerProvider)
        .deleteAccount(passwordController.text);
    passwordController.dispose();
    if (!mounted) return;
    if (ok) {
      // 注销成功：logout 清本机凭据并触发 beforeLogout 清理。
      await ref.read(sessionProvider.notifier).logout();
    } else {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(tr('注销失败'))));
    }
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text);

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.fromLTRB(16, 20, 16, 4),
    child: Text(
      text,
      style: const TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w600,
        color: VexoColors.secondary,
      ),
    ),
  );
}

class _ChoiceTile extends StatelessWidget {
  const _ChoiceTile({
    required this.title,
    required this.value,
    required this.onTap,
  });

  final String title;
  final String value;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => ListTile(
    title: Text(title),
    trailing: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Text(value, style: const TextStyle(color: VexoColors.secondary)),
        const Icon(Icons.chevron_right, color: VexoColors.tertiary),
      ],
    ),
    onTap: onTap,
  );
}

class _NavTile extends StatelessWidget {
  const _NavTile({required this.title, required this.onTap});

  final String title;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => ListTile(
    title: Text(title),
    trailing: const Icon(Icons.chevron_right, color: VexoColors.tertiary),
    onTap: onTap,
  );
}
