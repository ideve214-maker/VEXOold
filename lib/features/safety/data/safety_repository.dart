import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import 'safety_dto.dart';

/// SafetyController 依赖的最小接口（测试可注入假实现）。
abstract interface class SafetyRepository {
  Future<void> submitReport(ReportInput input);
  Future<void> submitAppeal(AppealInput input);
  Future<PrivacySettings> fetchPrivacy({CancelToken? cancel});
  Future<PrivacySettings> updatePrivacy(PrivacySettings settings);
  Future<List<SessionDto>> fetchSessions({CancelToken? cancel});
  Future<void> revokeSession(String sessionId);
  Future<int?> revokeOtherSessions();
  Future<void> changePassword(String oldPassword, String newPassword);
  Future<void> deleteAccount(String password);
  Future<Map<String, dynamic>> exportData();
  Future<Map<String, dynamic>> fetchLegal(String kind);
}

/// 安全接口仓储。路径照 API清单.md：
/// POST /api/reports、POST /api/appeals、GET/POST /api/me/privacy、
/// GET /api/me/sessions、POST /api/me/sessions/revoke(-others)、
/// POST /api/me/password、POST /api/me/delete、POST /api/me/export、
/// GET /api/legal/{privacy,terms}。
/// 密码只进请求体，永不进 URL/日志。
class HttpSafetyRepository implements SafetyRepository {
  HttpSafetyRepository(this._client);

  final AuthenticatedClient _client;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  @override
  Future<void> submitReport(ReportInput input) async {
    final reply = await _client.post('/api/reports', body: input.toJson());
    _okJson(reply);
  }

  @override
  Future<void> submitAppeal(AppealInput input) async {
    if (!input.bodyValid) {
      throw const ApiFailure(400, 'APPEAL_BODY_INVALID');
    }
    final reply = await _client.post('/api/appeals', body: input.toJson());
    _okJson(reply);
  }

  @override
  Future<PrivacySettings> fetchPrivacy({CancelToken? cancel}) async {
    final reply = await _client.get('/api/me/privacy', cancel: cancel);
    final json = _okJson(reply);
    final privacy = json['privacy'];
    return privacy is Map
        ? PrivacySettings.fromJson(Map<String, dynamic>.from(privacy))
        : const PrivacySettings();
  }

  @override
  Future<PrivacySettings> updatePrivacy(PrivacySettings settings) async {
    final reply = await _client.post(
      '/api/me/privacy',
      body: settings.toJson(),
    );
    final json = _okJson(reply);
    final privacy = json['privacy'];
    // 回包带 privacy 以服务器为准；缺失保留提交值（旧版 savePriv 语义）。
    return privacy is Map
        ? PrivacySettings.fromJson(Map<String, dynamic>.from(privacy))
        : settings;
  }

  @override
  Future<List<SessionDto>> fetchSessions({CancelToken? cancel}) async {
    final reply = await _client.get('/api/me/sessions', cancel: cancel);
    final json = _okJson(reply);
    final sessions = json['sessions'];
    return sessions is List
        ? List<SessionDto>.unmodifiable([
            for (final s in sessions)
              if (s is Map) SessionDto.fromJson(Map<String, dynamic>.from(s)),
          ])
        : const [];
  }

  @override
  Future<void> revokeSession(String sessionId) async {
    final reply = await _client.post(
      '/api/me/sessions/revoke',
      body: {'id': sessionId},
    );
    _okJson(reply);
  }

  /// 返回撤销台数（旧版 r.j.revoked）；缺失为 null。
  @override
  Future<int?> revokeOtherSessions() async {
    final reply = await _client.post('/api/me/sessions/revoke-others');
    final json = _okJson(reply);
    final revoked = json['revoked'];
    return revoked is num ? revoked.toInt() : null;
  }

  @override
  Future<void> changePassword(String oldPassword, String newPassword) async {
    if (!isValidPassword(newPassword)) {
      throw const ApiFailure(400, 'PASSWORD_INVALID');
    }
    final reply = await _client.post(
      '/api/me/password',
      body: {'oldPassword': oldPassword, 'newPassword': newPassword},
    );
    _okJson(reply);
  }

  /// 注销：password + confirm:true（17_acct delacct）。
  /// 成功后上层负责清本地凭据/密钥并退出登录，本层不碰会话状态。
  @override
  Future<void> deleteAccount(String password) async {
    final reply = await _client.post(
      '/api/me/delete',
      body: {'password': password, 'confirm': true},
    );
    _okJson(reply);
  }

  /// 数据导出：回包 {export:{...}} 原样返回。
  /// TODO 导出格式与 E2EE 本机解密（旧版 e2eeDecryptExport）阶段5 定型；
  /// 服务端只应提供密文，本层不解密不落盘。
  @override
  Future<Map<String, dynamic>> exportData() async {
    final reply = await _client.post('/api/me/export');
    final json = _okJson(reply);
    final data = json['export'];
    return data is Map
        ? Map<String, dynamic>.from(data)
        : Map<String, dynamic>.from(json);
  }

  @override
  Future<Map<String, dynamic>> fetchLegal(String kind) async {
    final k = kind == 'terms' ? 'terms' : 'privacy';
    final reply = await _client.get('/api/legal/$k');
    return _okJson(reply);
  }
}

final safetyRepositoryProvider = Provider<SafetyRepository>(
  (ref) => HttpSafetyRepository(ref.watch(authenticatedClientProvider)),
);
