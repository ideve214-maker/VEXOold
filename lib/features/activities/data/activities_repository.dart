import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'activities_dto.dart';

abstract interface class ActivitiesRepository {
  Future<ActivityDto> fetchActivity(String id, {CancelToken? cancel});
  Future<List<ActivitySignup>> fetchSignups(String id, {CancelToken? cancel});
  Future<ActivityDto> signup(String id);
  Future<ActivityDto> cancelSignup(String id);

  /// 单选旧调用 {optionId}、多选 {optionIds}（API清单/79_v2 实读）。
  Future<PollDto> vote(String pollId, List<String> optionIds,
      {required bool allowMultiple});
}

class HttpActivitiesRepository implements ActivitiesRepository {
  HttpActivitiesRepository(this._client);
  final AuthenticatedClient _client;

  Map<String, dynamic> _ok(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  ActivityDto _activity(Map<String, dynamic> json) {
    final activity = json['activity'];
    if (activity is! Map) throw const ApiFailure(0, 'BAD_ACTIVITY');
    return ActivityDto.fromJson(Map<String, dynamic>.from(activity));
  }

  String _path(String id, [String suffix = '']) =>
      '/api/activities/${Uri.encodeComponent(id)}$suffix';

  @override
  Future<ActivityDto> fetchActivity(String id, {CancelToken? cancel}) async =>
      _activity(_ok(await _client.get(_path(id), cancel: cancel)));

  @override
  Future<List<ActivitySignup>> fetchSignups(
    String id, {
    CancelToken? cancel,
  }) async {
    final json = _ok(await _client.get(_path(id, '/signups'), cancel: cancel));
    final signups = json['signups'];
    return signups is List
        ? [
            for (final e in signups)
              if (e is Map)
                ActivitySignup.fromJson(Map<String, dynamic>.from(e)),
          ]
        : const [];
  }

  @override
  Future<ActivityDto> signup(String id) async =>
      _activity(_ok(await _client.post(_path(id, '/signup'), body: const {})));

  @override
  Future<ActivityDto> cancelSignup(String id) async =>
      _activity(_ok(await _client.post(_path(id, '/cancel'), body: const {})));

  @override
  Future<PollDto> vote(
    String pollId,
    List<String> optionIds, {
    required bool allowMultiple,
  }) async {
    final body = allowMultiple
        ? {'optionIds': [for (final id in optionIds) userIdBody(id)]}
        : {'optionId': userIdBody(optionIds.first)};
    final json = _ok(await _client.post(
      '/api/polls/${Uri.encodeComponent(pollId)}/vote',
      body: body,
    ));
    final poll = json['poll'];
    if (poll is! Map) throw const ApiFailure(0, 'BAD_POLL');
    return PollDto.fromJson(Map<String, dynamic>.from(poll));
  }
}

final activitiesRepositoryProvider = Provider<ActivitiesRepository>(
  (ref) => HttpActivitiesRepository(ref.watch(authenticatedClientProvider)),
);
