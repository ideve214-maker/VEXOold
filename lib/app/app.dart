import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../core/theme/vexo_theme.dart';
import '../features/auth/session.dart';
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
      if (mounted) ref.read(sessionProvider.notifier).restore();
    });
  }

  @override
  Widget build(BuildContext context) => MaterialApp.router(
        title: 'VEXO',
        debugShowCheckedModeBanner: false,
        theme: VexoTheme.dark(),
        darkTheme: VexoTheme.dark(),
        themeMode: ThemeMode.dark,
        locale: const Locale('zh', 'CN'),
        supportedLocales: const [Locale('zh', 'CN'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        routerConfig: ref.watch(routerProvider),
      );
}
