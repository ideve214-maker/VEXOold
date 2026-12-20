import 'package:flutter/foundation.dart';

/// 设置偏好 DTO（阶段6）。键照旧源码实读：
/// - skin：27_skins.js，账号键 nova_skin_u_id，服务器同步 POST /api/me/prefs {skin}，
///   旧名 facebook→social-blue、tiktok→pulse，回退 nova；
/// - lang：11_i18n.js nova_lang，zh/en；
/// - uiSize：27_skins.js nova_ui_size，sm/md/lg；
/// - theme/rm/sound/haptic：10_data.js D.st{theme:'dark',rm:0,sound:1,haptic:1}，
///   theme 可 system（27_skins.js）；
/// - vt：13_vip.js D.st.vt 香槟金主题本机开关（只能关不能开权益）。
/// TODO 除 skin 外其余键服务器同步契约未证实，只存本机不编造上报字段。

const skinFallback = 'nova';
const _skinRenames = {'facebook': 'social-blue', 'tiktok': 'pulse'};

String canonSkin(String? raw) {
  final id = (raw ?? '').trim();
  if (id.isEmpty) return skinFallback;
  return _skinRenames[id.toLowerCase()] ?? id;
}

enum AppLanguage { zh, en }

enum UiSize { sm, md, lg }

enum ThemePreference { dark, light, system }

@immutable
class SettingsPrefs {
  const SettingsPrefs({
    this.skin = skinFallback,
    this.language = AppLanguage.zh,
    this.uiSize = UiSize.md,
    this.theme = ThemePreference.dark,
    this.sound = true,
    this.haptic = true,
    this.reducedMotion = false,
    this.vipThemeEnabled = true,
  });
  final String skin;
  final AppLanguage language;
  final UiSize uiSize;
  final ThemePreference theme;
  final bool sound;
  final bool haptic;
  final bool reducedMotion;
  final bool vipThemeEnabled;

  SettingsPrefs copyWith({
    String? skin,
    AppLanguage? language,
    UiSize? uiSize,
    ThemePreference? theme,
    bool? sound,
    bool? haptic,
    bool? reducedMotion,
    bool? vipThemeEnabled,
  }) =>
      SettingsPrefs(
        skin: skin ?? this.skin,
        language: language ?? this.language,
        uiSize: uiSize ?? this.uiSize,
        theme: theme ?? this.theme,
        sound: sound ?? this.sound,
        haptic: haptic ?? this.haptic,
        reducedMotion: reducedMotion ?? this.reducedMotion,
        vipThemeEnabled: vipThemeEnabled ?? this.vipThemeEnabled,
      );

  Map<String, dynamic> toLocalJson() => {
        'skin': skin,
        'lang': language.name,
        'uiSize': uiSize.name,
        'theme': theme.name,
        'sound': sound ? 1 : 0,
        'haptic': haptic ? 1 : 0,
        'rm': reducedMotion ? 1 : 0,
        'vt': vipThemeEnabled ? 1 : 0,
      };

  factory SettingsPrefs.fromLocalJson(Map<String, dynamic> json) {
    bool flag(String key, bool fallback) {
      final v = json[key];
      if (v == null) return fallback;
      return v == 1 || v == true || v == '1';
    }

    return SettingsPrefs(
      skin: canonSkin(json['skin']?.toString()),
      language: json['lang'] == 'en' ? AppLanguage.en : AppLanguage.zh,
      uiSize: switch (json['uiSize']) {
        'sm' => UiSize.sm,
        'lg' => UiSize.lg,
        _ => UiSize.md,
      },
      theme: switch (json['theme']) {
        'light' => ThemePreference.light,
        'system' => ThemePreference.system,
        _ => ThemePreference.dark,
      },
      sound: flag('sound', true),
      haptic: flag('haptic', true),
      reducedMotion: flag('rm', false),
      vipThemeEnabled: flag('vt', true),
    );
  }

  @override
  bool operator ==(Object other) =>
      other is SettingsPrefs &&
      other.skin == skin &&
      other.language == language &&
      other.uiSize == uiSize &&
      other.theme == theme &&
      other.sound == sound &&
      other.haptic == haptic &&
      other.reducedMotion == reducedMotion &&
      other.vipThemeEnabled == vipThemeEnabled;

  @override
  int get hashCode => Object.hash(
        skin,
        language,
        uiSize,
        theme,
        sound,
        haptic,
        reducedMotion,
        vipThemeEnabled,
      );
}
