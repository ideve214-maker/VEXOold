import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_client.dart';
import '../../core/network/authenticated_client.dart';
import 'weather_dto.dart';

abstract interface class SettingsWeatherRepository {
  Future<WeatherSnapshot> fetch({WeatherPlace? place, CancelToken? cancel});
  Future<WeatherSnapshot> searchCity(String query, {CancelToken? cancel});
}

class HttpSettingsWeatherRepository implements SettingsWeatherRepository {
  HttpSettingsWeatherRepository(this._client);
  final AuthenticatedClient _client;

  Future<WeatherSnapshot> _get(
    Map<String, Object?> query,
    CancelToken? cancel,
  ) async {
    final reply = await _client.get(
      '/api/weather',
      query: {
        for (final e in query.entries)
          if (e.value != null && e.value.toString().isNotEmpty)
            e.key: e.value,
      },
      cancel: cancel,
    );
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return WeatherSnapshot.fromJson(reply.json);
  }

  @override
  Future<WeatherSnapshot> fetch({WeatherPlace? place, CancelToken? cancel}) =>
      _get(place?.toQuery() ?? const {}, cancel);

  @override
  Future<WeatherSnapshot> searchCity(String query, {CancelToken? cancel}) =>
      _get({'q': query.trim()}, cancel);
}

final settingsWeatherRepositoryProvider =
    Provider<SettingsWeatherRepository>(
  (ref) => HttpSettingsWeatherRepository(ref.watch(authenticatedClientProvider)),
);
