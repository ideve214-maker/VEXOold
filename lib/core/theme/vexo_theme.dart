import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

abstract final class VexoColors {
  static const bg = Color(0xFF0B0C0F);
  static const surface = Color(0xFF14161A);
  static const surface2 = Color(0xFF1B1E23);
  static const surface3 = Color(0xFF23262C);
  static const text = Color(0xFFF5F6F7);
  static const secondary = Color(0xFFA4A9B2);
  // Accessible annotation color, lifted slightly from legacy #737985.
  static const tertiary = Color(0xFF8E949F);
  static const line = Color(0xFF292D34);
  static const accent = Color(0xFF2D88FF);
  static const onAccent = Color(0xFF0B0C0F);
  static const danger = Color(0xFFD4655A);
  static const success = Color(0xFF3DB8A8);
  static const warning = Color(0xFFE0A03C);
  static const vip = Color(0xFFC8A96A);
}

abstract final class VexoMetrics {
  static const padding = 16.0;
  static const gap = 10.0;
  static const cardGap = 8.0;
  static const tap = 48.0;
  static const body = 16.0;
  static const title = 17.0;
  static const avatar = 40.0;
  static const radiusInput = 12.0;
  static const radiusMedia = 16.0;
  static const radiusSheet = 20.0;
}

class SkinDef {
  const SkinDef(this.id, this.name, this.bg, this.surface, this.accent);
  final String id;
  final String name;
  final Color bg;
  final Color surface;
  final Color accent;
}

/// 皮肤清单照旧版 assets/skins/index.json + 各 tokens.css 色板。
const skinCatalog = <SkinDef>[
  SkinDef('starlight', 'Starlight', Color(0xFF05070E), Color(0xFF0C1018), Color(0xFF2F7BFF)),
  SkinDef('nova', '初代', Color(0xFF0B0C0F), Color(0xFF14161A), Color(0xFF2D88FF)),
  SkinDef('xinglan', '星澜', Color(0xFF0A0C14), Color(0xFF131622), Color(0xFF6E8BFF)),
  SkinDef('default', '经典', Color(0xFF0B0C0F), Color(0xFF14161A), Color(0xFF2D88FF)),
  SkinDef('glass', '液态玻璃', Color(0xFF0B0C0F), Color(0xFF1B1E23), Color(0xFF2D88FF)),
  SkinDef('social-blue', '社交蓝', Color(0xFF17212B), Color(0xFF1F2C38), Color(0xFF4B8BF5)),
  SkinDef('pulse', '脉冲', Color(0xFF0B0B0D), Color(0xFF151519), Color(0xFF25F4EE)),
  SkinDef('novel', 'Novel', Color(0xFF12100E), Color(0xFF1E1B17), Color(0xFFC8A96A)),
  SkinDef('circle', 'Circle', Color(0xFF0C1210), Color(0xFF14201B), Color(0xFF3DB8A8)),
  SkinDef('blue', 'Blue', Color(0xFF0A1220), Color(0xFF12203A), Color(0xFF3B82F6)),
  SkinDef('flow', 'Flow', Color(0xFF100C18), Color(0xFF1B1428), Color(0xFF8B5CF6)),
];

SkinDef skinById(String id) => skinCatalog.firstWhere(
      (s) => s.id == id,
      orElse: () => skinCatalog[1],
    );

abstract final class VexoTheme {
  static ThemeData dark() => darkFor('nova');

  static ThemeData darkFor(String skinId) {
    final skin = skinById(skinId);
    final colors = ColorScheme.dark(
      primary: skin.accent,
      onPrimary: VexoColors.onAccent,
      secondary: skin.accent,
      onSecondary: VexoColors.onAccent,
      surface: skin.surface,
      onSurface: VexoColors.text,
      error: VexoColors.danger,
      outline: VexoColors.tertiary,
    );
    final base = ThemeData(
      useMaterial3: true,
      brightness: Brightness.dark,
      colorScheme: colors,
      scaffoldBackgroundColor: skin.bg,
      splashFactory: InkRipple.splashFactory,
      visualDensity: VisualDensity.standard,
      materialTapTargetSize: MaterialTapTargetSize.padded,
    );
    return base.copyWith(
      textTheme: base.textTheme.copyWith(
        bodyLarge: const TextStyle(fontSize: 16, height: 1.5),
        bodyMedium: const TextStyle(fontSize: 14, height: 1.45),
        bodySmall: const TextStyle(fontSize: 13, color: VexoColors.secondary),
        titleLarge: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700),
        titleMedium: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
        labelSmall: const TextStyle(fontSize: 12),
      ),
      appBarTheme: AppBarThemeData(
        backgroundColor: skin.surface,
        foregroundColor: VexoColors.text,
        elevation: 0,
        scrolledUnderElevation: 0,
        toolbarHeight: VexoMetrics.tap,
        systemOverlayStyle: SystemUiOverlayStyle.light,
        titleTextStyle: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: VexoColors.text),
      ),
      dividerTheme: const DividerThemeData(color: VexoColors.line, thickness: 1),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: skin.accent,
          foregroundColor: VexoColors.onAccent,
          minimumSize: const Size(0, VexoMetrics.tap),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
      ),
      inputDecorationTheme: InputDecorationThemeData(
        filled: true,
        fillColor: VexoColors.surface2,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: VexoColors.tertiary),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: VexoColors.accent, width: 2),
        ),
      ),
    );
  }
}
