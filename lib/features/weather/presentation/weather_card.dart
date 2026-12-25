import 'package:flutter/material.dart';
import '../../../core/i18n/i18n.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/theme/vexo_theme.dart';
import '../data/weather_repository.dart';

class WeatherCard extends StatelessWidget {
  const WeatherCard({
    super.key,
    required this.repository,
    required this.binding,
    required this.onDismiss,
  });
  final WeatherRepository repository;
  final CdBinding binding;
  final VoidCallback onDismiss;
  static const double height = 148;
  @override
  Widget build(BuildContext context) {
    final d = repository.data;
    if (d == null || !repository.configured || repository.dismissed) {
      return const SizedBox.shrink();
    }
    final now = d['now'] is Map ? object(d['now'], 'now') : <String, dynamic>{};
    final place = d['place'] is Map
        ? object(d['place'], 'place')
        : <String, dynamic>{};
    final days = d['daily'];
    final today = days is List && days.isNotEmpty && days.first is Map
        ? object(days.first, 'daily')
        : <String, dynamic>{};
    final attr = d['attribution'] is Map
        ? object(d['attribution'], 'attribution')
        : <String, dynamic>{};
    final text = [
      str(place['name']),
      if (now['temp'] is num) '${now["temp"]}°',
      str(now['text']),
    ].where((s) => s.isNotEmpty).join('  ');
    final range = [
      if (today['tempMin'] is num) '${today["tempMin"]}°',
      if (today['tempMax'] is num) '${today["tempMax"]}°',
    ].join(' / ');
    final url = Uri.tryParse(
      str(attr['url']).isEmpty ? 'https://www.qweather.com' : str(attr['url']),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Material(
        color: VexoColors.surface,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(Icons.cloud_outlined),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      trf('今日天气 {0}', [timeLabel(now["obsTime"])]),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                  IconButton(
                    onPressed: onDismiss,
                    tooltip: tr('关闭'),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
              InkWell(
                onTap: binding.onWeather,
                child: Text(
                  text,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontSize: 18),
                ),
              ),
              if (range.isNotEmpty)
                Text(
                  '今天 $range ${str(today["text"])}',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              Spacer(),
              Row(
                children: [
                  Expanded(
                    child: TextButton(
                      onPressed: url?.scheme == 'https'
                          ? () => launchUrl(
                              url!,
                              mode: LaunchMode.externalApplication,
                            )
                          : null,
                      child: Text(
                        str(attr['text']).isEmpty
                            ? '天气服务由和风天气提供'
                            : str(attr['text']),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                  TextButton(
                    onPressed: binding.onLocation,
                    child: Text(tr('用我的位置')),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
