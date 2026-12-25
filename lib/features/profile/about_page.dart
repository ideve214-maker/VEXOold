import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../chat/chat_widgets.dart';
import '../safety/data/safety_repository.dart';
import 'profile_widgets.dart';

/// 关于。文案照旧源码 40_pages.js INF.about / INF.help 实读；
/// 隐私政策/用户协议走 GET /api/legal/{privacy,terms}（旧版 pLegal）。
class AboutPage extends StatelessWidget {
  const AboutPage({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(tr('关于'))),
    body: SafeArea(
      top: false,
      bottom: false,
      child: WideContent(
        child: ListView(
          key: const PageStorageKey('settings-about'),
          children: [
            const ListTile(title: Text('VEXO')),
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: Text(
                '支持账号、动态、社区、聊天、好友和图片视频。\n'
                '一对一聊天会加密后发送，群聊暂时还没有加密。请核对好友的安全号码。',
                style: TextStyle(
                  fontSize: 15,
                  height: 1.5,
                  color: VexoColors.secondary,
                ),
              ),
            ),
            const Divider(height: 1),
            ListTile(title: Text(tr('帮助'))),
            const Padding(
              padding: EdgeInsets.fromLTRB(16, 0, 16, 16),
              child: Text(
                '这是给你和朋友用的版本。登录后刷新页面仍会保持登录。'
                '演示内容和真实账号的内容分开存放，互不影响。',
                style: TextStyle(
                  fontSize: 15,
                  height: 1.5,
                  color: VexoColors.secondary,
                ),
              ),
            ),
            Divider(height: 1),
            ListTile(
              title: Text(tr('隐私政策')),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/settings/legal/privacy'),
            ),
            ListTile(
              title: Text(tr('用户协议')),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => context.push('/settings/legal/terms'),
            ),
            const Divider(height: 1),
            ListTile(
              title: Text(tr('版本')),
              // TODO 版本号待打包批次接 package_info，现与 pubspec 一致。
              trailing: Text(
                '2.1.8+1',
                style: TextStyle(color: VexoColors.secondary),
              ),
            ),
          ],
        ),
      ),
    ),
  );
}

/// 法务文本页：字段照旧版 pLegal（title/body/effectiveDate/version）。
class LegalPage extends ConsumerStatefulWidget {
  const LegalPage({super.key, required this.kind});
  final String kind;

  @override
  ConsumerState<LegalPage> createState() => _LegalPageState();
}

class _LegalPageState extends ConsumerState<LegalPage> {
  Map<String, dynamic>? _doc;
  bool _loading = true;
  bool _failed = false;

  String get _fallbackTitle => widget.kind == 'terms' ? '用户协议' : '隐私政策';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    setState(() {
      _loading = true;
      _failed = false;
    });
    try {
      final doc = await ref
          .read(safetyRepositoryProvider)
          .fetchLegal(widget.kind);
      if (!mounted) return;
      setState(() {
        _loading = false;
        _doc = doc;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _failed = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final doc = _doc;
    final meta = [
      if ((doc?['effectiveDate']?.toString() ?? '').isNotEmpty)
        trf('生效日期：{0}', [doc!['effectiveDate']]),
      if ((doc?['version']?.toString() ?? '').isNotEmpty)
        trf('版本 {0}', [doc!['version']]),
    ].join(' · ');
    return Scaffold(
      appBar: AppBar(title: Text(doc?['title']?.toString() ?? _fallbackTitle)),
      body: PreviewGuard(
        child: WideContent(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _failed
              ? StateMessage(text: '加载失败', onRetry: _load)
              : ListView(
                  key: PageStorageKey('legal-${widget.kind}'),
                  padding: const EdgeInsets.all(16),
                  children: [
                    if (meta.isNotEmpty) ...[
                      Text(
                        meta,
                        style: const TextStyle(
                          fontSize: 13,
                          color: VexoColors.secondary,
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    Text(
                      doc?['body']?.toString() ?? '',
                      style: const TextStyle(fontSize: 14, height: 1.65),
                    ),
                  ],
                ),
        ),
      ),
    );
  }
}
