import 'dart:convert';
import 'dart:io';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../../../core/cd/cd_api.dart';

class WeatherRepository {
  WeatherRepository(
    this.api, {
    Future<Directory> Function()? directory,
    DateTime Function()? now,
  }) : _directory = directory ?? getApplicationSupportDirectory,
       _now = now ?? DateTime.now;
  final CdApi api;
  final Future<Directory> Function() _directory;
  final DateTime Function() _now;
  Json? data;
  bool configured = true, shown = false, dismissed = false, loading = false;
  String? error;
  Future<File> _file() async => File(
    p.join(
      (await _directory()).path,
      'vexo_weather_${base64Url.encode(utf8.encode(api.accountId))}.json',
    ),
  );
  String get day {
    final d = _now();
    return '${d.year}-${d.month.toString().padLeft(2, "0")}-${d.day.toString().padLeft(2, "0")}';
  }

  Future<Json> _read() async {
    try {
      return object(
        jsonDecode(await (await _file()).readAsString()),
        'weather prefs',
      );
    } catch (_) {
      return {};
    }
  }

  Future<void> _write(Json value) async {
    await (await _file()).writeAsString(jsonEncode(value));
  }

  Future<Json?> load({Json? place, bool force = false}) async {
    if (loading) return data;
    final old = await _read();
    if (!force && (shown || old['shown'] == day)) return data;
    loading = true;
    error = null;
    try {
      final loc =
          place ?? (old['place'] is Map ? object(old['place'], 'place') : null);
      final q = <String, Object?>{};
      if (loc != null) {
        final value = loc['lat'] != null && loc['lon'] != null
            ? '${loc["lat"]},${loc["lon"]}'
            : loc['id'];
        if (value != null) q['loc'] = value;
        for (final k in ['name', 'id', 'adm1', 'adm2', 'country']) {
          if (loc[k] != null && loc[k].toString().isNotEmpty) q[k] = loc[k];
        }
      }
      final j = (await api.json('GET', '/api/weather', query: q)).requireOk();
      if (!api.active) return null;
      configured = j['configured'] != false;
      data = configured ? j : null;
      if (configured) {
        shown = true;
        await _write({...old, 'shown': day, if (place != null) 'place': place});
      }
      return data;
    } catch (_) {
      error = '天气获取失败';
      return data;
    } finally {
      loading = false;
    }
  }

  Future<List<Json>> search(String q) async {
    if (q.trim().isEmpty) return [];
    final j = (await api.json(
      'GET',
      '/api/weather',
      query: {'q': q.trim()},
    )).requireOk();
    return j['cities'] is List
        ? (j['cities'] as List).map((c) => object(c, 'city')).toList()
        : [];
  }
}
