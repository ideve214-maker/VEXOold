import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/theme/vexo_theme.dart';
import '../features/auth/session.dart';
import '../features/settings/state/settings_controller.dart';
import 'router.dart';

class VexoApp extends ConsumerStatefulWidget {
  const VexoApp({super.key});
  @override
  ConsumerState<VexoApp> createState() => _VexoAppState();
}

class _VexoAppState extends ConsumerState<VexoApp> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        ref.read(sessionProvider.notifier).restore();
        ref.read(settingsControllerProvider).load();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final skin = ref.watch(settingsControllerProvider).prefs.skin;
    return MaterialApp.router(
        key: ValueKey('skin-$skin'),
        title: 'VEXO',
        debugShowCheckedModeBanner: false,
        theme: VexoTheme.darkFor(skin),
        darkTheme: VexoTheme.darkFor(skin),
        themeMode: ThemeMode.dark,
        locale: const Locale('zh', 'CN'),
        supportedLocales: const [Locale('zh', 'CN'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        routerConfig: ref.watch(routerProvider),
      );
  }
}
