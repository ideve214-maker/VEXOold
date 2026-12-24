import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/i18n/i18n.dart';
import '../core/theme/vexo_theme.dart';
import '../features/settings/data/settings_dto.dart';
import '../features/auth/session.dart';
import '../features/announcements/state/announcement_controller.dart';
import '../features/settings/state/settings_controller.dart';
import 'router.dart';

class VexoApp extends ConsumerStatefulWidget {
  const VexoApp({super.key});
  @override
  ConsumerState<VexoApp> createState() => _VexoAppState();
}

class _VexoAppState extends ConsumerState<VexoApp>
    with WidgetsBindingObserver {
  DateTime? _hiddenAt;
  bool _announcementShowing = false;

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden) {
      _hiddenAt = DateTime.now();
    } else if (state == AppLifecycleState.resumed) {
      final hiddenAt = _hiddenAt;
      _hiddenAt = null;
      // 照套壳版：切后台超过 30 分钟回来再查公告。
      if (hiddenAt != null &&
          DateTime.now().difference(hiddenAt) >
              const Duration(minutes: 30)) {
        _checkAnnouncement();
      }
    }
  }

  Future<void> _checkAnnouncement() async {
    final controller = ref.read(announcementControllerProvider);
    await controller.check();
    final pending = controller.pending;
    if (!mounted || pending == null || _announcementShowing) return;
    final navigator = ref.read(routerProvider).routerDelegate.navigatorKey;
    final context = navigator.currentContext;
    if (context == null || !context.mounted) return;
    _announcementShowing = true;
    try {
      await showDialog<void>(
        context: context,
        barrierDismissible: false,
        builder: (context) => AlertDialog(
          title: Text(pending.title.isEmpty ? tr('公告') : pending.title),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (pending.publishedAt != null)
                  Text(
                    '${DateTime.fromMillisecondsSinceEpoch(pending.publishedAt!)}',
                    style: const TextStyle(
                      color: VexoColors.secondary,
                      fontSize: 12,
                    ),
                  ),
                if (pending.body.isNotEmpty) Text(pending.body),
              ],
            ),
          ),
          actions: [
            FilledButton(
              onPressed: () async {
                await controller.acknowledge();
                if (context.mounted) Navigator.pop(context);
              },
              child: Text(tr('知道了')),
            ),
          ],
        ),
      );
    } finally {
      _announcementShowing = false;
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        ref.read(sessionProvider.notifier).restore();
        ref.read(settingsControllerProvider).load();
        // 照套壳版启动后查公告（不带 token，未登录也查）。
        Future<void>.delayed(
          const Duration(milliseconds: 600),
          () {
            if (mounted) _checkAnnouncement();
          },
        );
      }
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final prefs = ref.watch(settingsControllerProvider).prefs;
    final skin = prefs.skin;
    i18nEnglish = prefs.language == AppLanguage.en;
    return MaterialApp.router(
        key: ValueKey('skin-$skin-lang-${prefs.language}'),
        title: 'VEXO',
        debugShowCheckedModeBanner: false,
        theme: VexoTheme.darkFor(skin),
        darkTheme: VexoTheme.darkFor(skin),
        themeMode: ThemeMode.dark,
        locale: i18nEnglish ? const Locale('en') : const Locale('zh', 'CN'),
        supportedLocales: const [Locale('zh', 'CN'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        routerConfig: ref.watch(routerProvider),
      );
  }
}
