import 'package:flutter/foundation.dart';

import '../profile/data/profile_dto.dart';

/// 天气 DTO（阶段6，放 settings/weather_* 避开 ChatGPT 线 weather_repository）。
/// 照 35_weather.js 实读：GET /api/weather[?q= | ?loc=&name=&id=&adm1=&adm2=&country=]，
/// 回包含 configured（false=未配置不显示）、place{name,id,adm1,adm2,country,lat,lon}。
/// TODO 当前天气/预报细字段未逐项核实，保留 raw 不编造字段名。

@immutable
class WeatherPlace {
  const WeatherPlace({
    this.name = '',
    this.id,
    this.adm1 = '',
    this.adm2 = '',
    this.country = '',
    this.lat,
    this.lon,
  });
  final String name;
  final String? id;
  final String adm1;
  final String adm2;
  final String country;
  final double? lat;
  final double? lon;

  bool get hasLocation => (lat != null && lon != null) || id != null;

  Map<String, Object?> toQuery() => {
        'loc': (lat != null && lon != null) ? '$lat,$lon' : (id ?? ''),
        'name': name,
        'id': id ?? '',
        'adm1': adm1,
        'adm2': adm2,
        'country': country,
      };

  factory WeatherPlace.fromJson(Map<String, dynamic> json) => WeatherPlace(
        name: profileStrOrNull(json['name']) ?? '',
        id: json['id'] == null ? null : profileIdString(json['id']),
        adm1: profileStrOrNull(json['adm1']) ?? '',
        adm2: profileStrOrNull(json['adm2']) ?? '',
        country: profileStrOrNull(json['country']) ?? '',
        lat: json['lat'] is num ? (json['lat'] as num).toDouble() : null,
        lon: json['lon'] is num ? (json['lon'] as num).toDouble() : null,
      );
}

@immutable
class WeatherSnapshot {
  const WeatherSnapshot({
    required this.configured,
    this.place,
    this.raw = const {},
  });
  final bool configured;
  final WeatherPlace? place;
  final Map<String, dynamic> raw;

  factory WeatherSnapshot.fromJson(Map<String, dynamic> json) =>
      WeatherSnapshot(
        configured: json['configured'] != false,
        place: json['place'] is Map
            ? WeatherPlace.fromJson(
                Map<String, dynamic>.from(json['place'] as Map))
            : null,
        raw: Map.unmodifiable(json),
      );
}

/// 本地日期键（35_weather.js wxToday：yyyy-MM-dd）。
String weatherDateKey(DateTime now) {
  String z(int n) => n.toString().padLeft(2, '0');
  return '${now.year}-${z(now.month)}-${z(now.day)}';
}
