import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../profile/data/profile_dto.dart';

/// 公告（阶段6）。字段照 75_r7.js annShow 实读：
/// announcement{version,title,body,publishedAt}，无公告时 announcement 为空。
/// 请求 credentials:omit —— 不带 token，走 ApiClient。
@immutable
class Announcement {
  const Announcement({
    required this.version,
    this.title = '',
    this.body = '',
    this.publishedAt,
  });
  final String version;
  final String title;
  final String body;
  final int? publishedAt;
  factory Announcement.fromJson(Map<String, dynamic> json) => Announcement(
        version: profileIdString(json['version']),
        title: profileStrOrNull(json['title']) ?? '',
        body: profileStrOrNull(json['body']) ?? '',
        publishedAt: profileIntOrNull(json['publishedAt']),
      );
}

abstract interface class AnnouncementRepository {
  Future<Announcement?> fetchCurrent();
}

class HttpAnnouncementRepository implements AnnouncementRepository {
  HttpAnnouncementRepository(this._api);
  final ApiClient _api;

  @override
  Future<Announcement?> fetchCurrent() async {
    try {
      final reply = await _api.request('GET', '/api/announcements/current');
      if (!reply.ok) return null;
      final announcement = reply.json['announcement'];
      if (announcement is! Map) return null;
      final parsed =
          Announcement.fromJson(Map<String, dynamic>.from(announcement));
      return parsed.version.isEmpty ? null : parsed;
    } on ApiFailure {
      return null;
    }
  }
}

final announcementRepositoryProvider = Provider<AnnouncementRepository>(
  (ref) => HttpAnnouncementRepository(ref.watch(apiClientProvider)),
);
