import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../feed/state/post_entities.dart';
import 'weather_dto.dart';
import 'weather_repository.dart';

/// 天气状态层（阶段6）：按账号+地点+本地日期缓存；
/// configured=false 时不显示且不虚构天气（规格 5.3 同原则）；
/// 首页卡每日首次展示语义保留 shownDateKey（旧版 nova_weather_shown_on）。
/// TODO 持久化待本地存储插件定版，本批内存缓存。
class SettingsWeatherController extends ChangeNotifier {
  SettingsWeatherController({
    required this.accountId,
    required SettingsWeatherRepository repository,
    DateTime Function()? now,
  })  : _repository = repository,
        _now = now ?? DateTime.now;
  final String accountId;
  final SettingsWeatherRepository _repository;
  final DateTime Function() _now;

  WeatherSnapshot? _snapshot;
  WeatherPlace? _place;
  String? _shownDateKey;
  final Map<String, WeatherSnapshot> _cache = {};
  bool _loading = false;
  String? _error;
  bool _disposed = false;

  WeatherSnapshot? get snapshot => _snapshot;
  WeatherPlace? get place => _place;
  bool get loading => _loading;
  String? get error => _error;
  bool get configured => _snapshot?.configured ?? true;
  bool get shouldShowFeedCard =>
      configured && _shownDateKey != weatherDateKey(_now());

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  String _cacheKey(WeatherPlace? place) =>
      '$accountId|${weatherDateKey(_now())}|${place?.id ?? ''}|'
      '${place?.lat ?? ''},${place?.lon ?? ''}|${place?.name ?? ''}';

  Future<bool> load({WeatherPlace? place, bool force = false}) async {
    final key = _cacheKey(place);
    if (!force && _cache.containsKey(key)) {
      _snapshot = _cache[key];
      _place = _snapshot?.place ?? place;
      _error = null;
      _notify();
      return true;
    }
    if (_loading) return false;
    _loading = true;
    _notify();
    try {
      final snapshot = await _repository.fetch(place: place);
      _cache[key] = snapshot;
      _snapshot = snapshot;
      _place = snapshot.place ?? place;
      _error = null;
      return true;
    } catch (e) {
      // 失败保留已有快照，不虚构天气。
      _error = e.toString();
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  void markShownToday() {
    _shownDateKey = weatherDateKey(_now());
    _notify();
  }
}

final settingsWeatherControllerProvider =
    ChangeNotifierProvider<SettingsWeatherController>((ref) {
  return SettingsWeatherController(
    accountId: ref.watch(currentAccountIdProvider),
    repository: ref.watch(settingsWeatherRepositoryProvider),
  );
});
