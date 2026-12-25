import 'dart:async';
import '../../../core/i18n/i18n.dart';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_real_binding.dart';
import '../../../core/theme/vexo_theme.dart';
import '../data/weather_repository.dart';

/// 天气详情（照旧版 pWeather）：搜索城市、用我的位置、多日预报。
/// 定位只在点「用我的位置」时申请权限；坐标取整到 2 位小数再发服务器。
class WeatherPage extends ConsumerStatefulWidget {
  const WeatherPage({super.key});
  @override
  ConsumerState<WeatherPage> createState() => _WeatherPageState();
}

class _WeatherPageState extends ConsumerState<WeatherPage> {
  WeatherRepository? _repo;
  List<Json> _cities = const [];
  String _query = '';
  bool _searching = false;
  bool _locating = false;
  String? _geoMsg;
  Timer? _debounce;

  WeatherRepository? get _repository {
    if (_repo != null) return _repo;
    final binding = ref.read(cdProductionBindingProvider);
    if (binding == null) return null;
    return _repo = WeatherRepository(binding.api);
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      await _repository?.load(force: true);
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _debounce?.cancel();
    super.dispose();
  }

  void _onQuery(String value) {
    _query = value;
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 280), () async {
      final repo = _repository;
      if (repo == null) return;
      setState(() => _searching = true);
      try {
        final cities = await repo.search(value);
        if (mounted && _query == value) setState(() => _cities = cities);
      } catch (_) {
        if (mounted) setState(() => _cities = const []);
      } finally {
        if (mounted) setState(() => _searching = false);
      }
    });
  }

  Future<void> _pickCity(Json city) async {
    setState(() {
      _cities = const [];
      _query = '';
      _geoMsg = null;
    });
    await _repository?.load(place: city, force: true);
    if (mounted) setState(() {});
  }

  Future<void> _useMyLocation() async {
    if (_locating) return;
    setState(() {
      _locating = true;
      _geoMsg = null;
    });
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        throw const _GeoError('定位服务未开启，可以搜索城市。');
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        throw const _GeoError('没有定位权限，可以搜索城市，或者在系统设置里开启。');
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.low,
          timeLimit: Duration(seconds: 15),
        ),
      );
      final place = <String, dynamic>{
        'lat': (pos.latitude * 100).round() / 100,
        'lon': (pos.longitude * 100).round() / 100,
        'name': '',
        'source': 'geo',
      };
      await _repository?.load(place: place, force: true);
    } on _GeoError catch (e) {
      _geoMsg = e.message;
    } catch (_) {
      _geoMsg = '暂时获取不到位置，可以搜索城市，或者再试一次。';
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final repo = _repository;
    final d = repo?.data;
    final now = d?['now'] is Map
        ? object(d!['now'], 'now')
        : <String, dynamic>{};
    final place = d?['place'] is Map
        ? object(d!['place'], 'place')
        : <String, dynamic>{};
    final days = d?['daily'] is List ? d!['daily'] as List : const [];
    return Scaffold(
      appBar: AppBar(title: Text(tr('天气'))),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          TextField(
            decoration: InputDecoration(
              hintText: tr('搜索城市'),
              prefixIcon: Icon(Icons.search),
            ),
            onChanged: _onQuery,
          ),
          const SizedBox(height: 12),
          FilledButton.tonal(
            onPressed: _locating ? null : _useMyLocation,
            child: Text(_locating ? '正在定位…' : '用我的位置'),
          ),
          if (_geoMsg != null) ...[
            const SizedBox(height: 8),
            Text(_geoMsg!, style: const TextStyle(color: VexoColors.secondary)),
          ],
          if (_searching) const LinearProgressIndicator(),
          for (final city in _cities)
            ListTile(
              title: Text(str(city['name'])),
              subtitle: Text(
                [str(city['adm1']), str(city['adm2'])]
                    .where((s) => s.isNotEmpty)
                    .join(' · '),
              ),
              onTap: () => _pickCity(city),
            ),
          const SizedBox(height: 16),
          if (repo != null && !repo.configured)
            Text(tr('天气服务尚未配置。'))
          else if (repo?.loading == true && d == null)
            Text(tr('正在获取天气…'))
          else if (repo?.error != null && d == null)
            Text(repo!.error!)
          else if (d != null) ...[
            Text(
              [str(place['name']), str(place['adm1'])]
                  .where((s) => s.isNotEmpty)
                  .join(' · '),
              style: const TextStyle(fontSize: 16),
            ),
            Text(
              now['temp'] is num ? '${now['temp']}°' : '',
              style: const TextStyle(fontSize: 48),
            ),
            Text(
              [
                str(now['text']),
                if (now['feelsLike'] is num) trf('体感 {0}°', [now['feelsLike']]),
                if (now['humidity'] != null) trf('湿度 {0}%', [now['humidity']]),
                if (str(now['windDir']).isNotEmpty)
                  trf('风 {0}{1}级', [now['windDir'], now['windScale'] ?? '']),
              ].where((s) => s.isNotEmpty).join(' · '),
              style: const TextStyle(color: VexoColors.secondary),
            ),
            const SizedBox(height: 16),
            for (final day in days)
              if (day is Map)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(_dayLabel(str(day['date']))),
                  subtitle: Text(str(day['text'])),
                  trailing: Text(
                    '${day['tempMin'] ?? ''}° / ${day['tempMax'] ?? ''}°',
                  ),
                ),
          ],
          const SizedBox(height: 16),
          Text(tr('天气服务由和风天气提供'),
            style: TextStyle(color: VexoColors.secondary, fontSize: 12),
          ),
        ],
      ),
    );
  }

  String _dayLabel(String s) {
    final dt = DateTime.tryParse(s);
    if (dt == null) return s;
    final today = DateTime.now();
    final diff = DateTime(dt.year, dt.month, dt.day)
        .difference(DateTime(today.year, today.month, today.day))
        .inDays;
    return switch (diff) {
      0 => '今天',
      1 => '明天',
      2 => '后天',
      _ => '${dt.month}/${dt.day}',
    };
  }
}

class _GeoError implements Exception {
  const _GeoError(this.message);
  final String message;
}
