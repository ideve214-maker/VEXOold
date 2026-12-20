import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/settings_dto.dart';
import '../data/settings_repository.dart';

/// 设置偏好状态层（阶段6），按账号隔离。
/// 单字段乐观 patch：先改本机状态并落本地存储，skin 服务器同步失败回滚；
/// 其余字段只存本机（服务器契约未证实，TODO）。
class SettingsController extends ChangeNotifier {
  SettingsController({
    required this.accountId,
    required SettingsRepository repository,
    required SettingsLocalStore localStore,
  })  : _repository = repository,
        _localStore = localStore;
  final String accountId;
  final SettingsRepository _repository;
  final SettingsLocalStore _localStore;

  SettingsPrefs _prefs = const SettingsPrefs();
  bool _loaded = false;
  String? _error;
  bool _disposed = false;

  SettingsPrefs get prefs => _prefs;
  bool get loaded => _loaded;
  String? get error => _error;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  Future<void> load({String? serverSkin}) async {
    final local = await _localStore.read(accountId);
    var prefs = local == null
        ? const SettingsPrefs()
        : SettingsPrefs.fromLocalJson(local);
    // 服务器 skin 优先（27_skins.js bootSkins：serverSkin > 本机记忆）。
    if (serverSkin != null && serverSkin.trim().isNotEmpty) {
      prefs = prefs.copyWith(skin: canonSkin(serverSkin));
    }
    _prefs = prefs;
    _loaded = true;
    _error = null;
    _notify();
  }

  Future<bool> _patch(SettingsPrefs next, {bool syncSkin = false}) async {
    final previous = _prefs;
    if (next == previous) return true;
    _prefs = next;
    _notify();
    try {
      await _localStore.write(accountId, next.toLocalJson());
      if (syncSkin) await _repository.syncSkin(next.skin);
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _prefs = previous;
      try {
        await _localStore.write(accountId, previous.toLocalJson());
      } catch (_) {
        // 本地回滚失败不掩盖原始错误。
      }
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<bool> setSkin(String skin) =>
      _patch(_prefs.copyWith(skin: canonSkin(skin)), syncSkin: true);
  Future<bool> setLanguage(AppLanguage language) =>
      _patch(_prefs.copyWith(language: language));
  Future<bool> setUiSize(UiSize uiSize) =>
      _patch(_prefs.copyWith(uiSize: uiSize));
  Future<bool> setTheme(ThemePreference theme) =>
      _patch(_prefs.copyWith(theme: theme));
  Future<bool> setSound(bool sound) => _patch(_prefs.copyWith(sound: sound));
  Future<bool> setHaptic(bool haptic) =>
      _patch(_prefs.copyWith(haptic: haptic));
  Future<bool> setReducedMotion(bool reduced) =>
      _patch(_prefs.copyWith(reducedMotion: reduced));
  Future<bool> setVipThemeEnabled(bool enabled) =>
      _patch(_prefs.copyWith(vipThemeEnabled: enabled));
}

final settingsControllerProvider =
    ChangeNotifierProvider<SettingsController>((ref) {
  return SettingsController(
    accountId: ref.watch(currentAccountIdProvider),
    repository: ref.watch(settingsRepositoryProvider),
    localStore: ref.watch(settingsLocalStoreProvider),
  );
});
