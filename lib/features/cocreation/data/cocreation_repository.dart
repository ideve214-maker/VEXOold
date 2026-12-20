import 'package:dio/dio.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'cocreation_dto.dart';

/// CocreationController 依赖的最小接口（测试可注入假实现）。
abstract interface class CocreationRepository {
  Future<List<ExchangePostDto>> fetchExchange({
    ExchangeCategory? category,
    String? query,
    bool mine = false,
    CancelToken? cancel,
  });

  /// 发布/编辑。旧版 exsave 不读回包、重拉列表；回包带 post 才解析，
  /// 否则 null，TODO 待样本确认回包形态。
  Future<ExchangePostDto?> createExchange(ExchangeInput input);
  Future<ExchangePostDto?> editExchange(String id, ExchangeInput input);
  Future<void> closeExchange(String id);
  Future<void> reopenExchange(String id);

  /// 咨询：只建会话，不发送任何消息内容（密文兼容 TODO 阶段5）。
  Future<ConsultResult> consultExchange(String id);
  Future<ExchangeMatchResult> fetchExchangeMatch({CancelToken? cancel});

  Future<List<ProjectDto>> fetchProjects({
    bool mine = false,
    ProjectStatus? status,
    String? query,
    CancelToken? cancel,
  });
  Future<ProjectDto> fetchProject(String id, {CancelToken? cancel});
  Future<ProjectDto> createProject(ProjectInput input);
  Future<void> editProject(String id, ProjectInput input);
  Future<void> applyProject(String id, String message);
  Future<void> approveProjectRequest(String id, String userId);
  Future<void> rejectProjectRequest(String id, String userId);
  Future<void> leaveProject(String id);
  Future<void> cancelProject(String id);
  Future<void> completeProject(String id, CompleteProjectInput input);
  Future<void> setProjectLead(String id, String userId, bool on);
  Future<void> addProjectTask(String id, String title, {String? assigneeId});
  Future<void> setProjectTaskStatus(
    String id,
    String taskId,
    ProjectTaskStatus status,
  );
  Future<void> deleteProjectTask(String id, String taskId);
  Future<void> addProjectPost(String id, ProjectPostInput input);
  Future<void> deleteProjectPost(String id, String postId);
}

/// 共创接口仓储。路径照 API清单.md 与 79_v2.js：
/// GET/POST /api/exchange、POST /api/exchange/:id[/close|reopen|consult]、
/// GET /api/exchange/match、GET/POST /api/projects、
/// GET/POST /api/projects/:id、POST .../apply|leave|cancel|complete、
/// POST .../requests/:uid/{approve,reject}、POST .../members/:uid/lead、
/// POST .../tasks[/:tid[/delete]]、POST .../posts[/:pid/delete]。
class HttpCocreationRepository implements CocreationRepository {
  HttpCocreationRepository(this._client);

  final AuthenticatedClient _client;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  ExchangePostDto? _postOf(Map<String, dynamic> json) => json['post'] is Map
      ? ExchangePostDto.fromJson(Map<String, dynamic>.from(json['post'] as Map))
      : null;

  ProjectDto _projectOf(Map<String, dynamic> json) {
    final p = json['project'];
    if (p is! Map) throw const ApiFailure(200, 'BAD_RESPONSE');
    return ProjectDto.fromJson(Map<String, dynamic>.from(p));
  }

  String _pid(String id) => checkedCocreationId(id);

  @override
  Future<List<ExchangePostDto>> fetchExchange({
    ExchangeCategory? category,
    String? query,
    bool mine = false,
    CancelToken? cancel,
  }) async {
    final q = query?.trim();
    final reply = await _client.get(
      '/api/exchange',
      query: {
        if (category != null && category != ExchangeCategory.unknown)
          'category': category.queryValue,
        if (q != null && q.isNotEmpty) 'q': q,
        if (mine) 'mine': 1,
      },
      cancel: cancel,
    );
    final json = _okJson(reply);
    final list = json['posts'];
    return list is List
        ? List<ExchangePostDto>.unmodifiable([
            for (final e in list)
              if (e is Map)
                ExchangePostDto.fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
  }

  @override
  Future<ExchangePostDto?> createExchange(ExchangeInput input) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    final reply = await _client.post('/api/exchange', body: input.toJson());
    return _postOf(_okJson(reply));
  }

  @override
  Future<ExchangePostDto?> editExchange(String id, ExchangeInput input) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    final reply = await _client.post(
      '/api/exchange/${_pid(id)}',
      body: input.toJson(),
    );
    return _postOf(_okJson(reply));
  }

  @override
  Future<void> closeExchange(String id) async {
    _okJson(await _client.post('/api/exchange/${_pid(id)}/close'));
  }

  @override
  Future<void> reopenExchange(String id) async {
    _okJson(await _client.post('/api/exchange/${_pid(id)}/reopen'));
  }

  @override
  Future<ConsultResult> consultExchange(String id) async {
    final reply = await _client.post('/api/exchange/${_pid(id)}/consult');
    return ConsultResult.fromJson(_okJson(reply));
  }

  @override
  Future<ExchangeMatchResult> fetchExchangeMatch({CancelToken? cancel}) async {
    final reply = await _client.get('/api/exchange/match', cancel: cancel);
    return ExchangeMatchResult.fromJson(_okJson(reply));
  }

  @override
  Future<List<ProjectDto>> fetchProjects({
    bool mine = false,
    ProjectStatus? status,
    String? query,
    CancelToken? cancel,
  }) async {
    final q = query?.trim();
    final reply = await _client.get(
      '/api/projects',
      query: {
        // 旧版 coLoad：mine 与 status 二选一（pf==='mine' 时只发 mine）。
        if (mine)
          'mine': 1
        else if (status != null && status != ProjectStatus.unknown)
          'status': status.queryValue,
        if (q != null && q.isNotEmpty) 'q': q,
      },
      cancel: cancel,
    );
    final json = _okJson(reply);
    final list = json['projects'];
    return list is List
        ? List<ProjectDto>.unmodifiable([
            for (final e in list)
              if (e is Map) ProjectDto.fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
  }

  @override
  Future<ProjectDto> fetchProject(String id, {CancelToken? cancel}) async {
    final reply = await _client.get(
      '/api/projects/${_pid(id)}',
      cancel: cancel,
    );
    return _projectOf(_okJson(reply));
  }

  @override
  Future<ProjectDto> createProject(ProjectInput input) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    final reply = await _client.post('/api/projects', body: input.toJson());
    return _projectOf(_okJson(reply));
  }

  @override
  Future<void> editProject(String id, ProjectInput input) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    _okJson(
      await _client.post('/api/projects/${_pid(id)}', body: input.toJson()),
    );
  }

  @override
  Future<void> applyProject(String id, String message) async {
    final m = message.trim();
    if (m.runes.length > 200) throw ArgumentError('申请附言最多 200 字');
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/apply',
        body: {'message': m},
      ),
    );
  }

  @override
  Future<void> approveProjectRequest(String id, String userId) async {
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/requests/${checkedCocreationId(userId)}/approve',
      ),
    );
  }

  @override
  Future<void> rejectProjectRequest(String id, String userId) async {
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/requests/${checkedCocreationId(userId)}/reject',
      ),
    );
  }

  @override
  Future<void> leaveProject(String id) async {
    _okJson(await _client.post('/api/projects/${_pid(id)}/leave'));
  }

  @override
  Future<void> cancelProject(String id) async {
    _okJson(await _client.post('/api/projects/${_pid(id)}/cancel'));
  }

  @override
  Future<void> completeProject(String id, CompleteProjectInput input) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/complete',
        body: input.toJson(),
      ),
    );
  }

  @override
  Future<void> setProjectLead(String id, String userId, bool on) async {
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/members/${checkedCocreationId(userId)}/lead',
        body: {'on': on},
      ),
    );
  }

  @override
  Future<void> addProjectTask(
    String id,
    String title, {
    String? assigneeId,
  }) async {
    final t = title.trim();
    if (t.isEmpty) throw ArgumentError('请填写任务');
    if (t.runes.length > 60) throw ArgumentError('任务最多 60 字');
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/tasks',
        body: {
          'title': t,
          // 旧版 assigneeId=Number(S.d.pjta)，成员 id 数字形态。
          if (assigneeId != null && assigneeId.isNotEmpty)
            'assigneeId': userIdBody(assigneeId),
        },
      ),
    );
  }

  @override
  Future<void> setProjectTaskStatus(
    String id,
    String taskId,
    ProjectTaskStatus status,
  ) async {
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/tasks/${checkedCocreationId(taskId)}',
        body: {'status': status.queryValue},
      ),
    );
  }

  @override
  Future<void> deleteProjectTask(String id, String taskId) async {
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/tasks/${checkedCocreationId(taskId)}/delete',
      ),
    );
  }

  @override
  Future<void> addProjectPost(String id, ProjectPostInput input) async {
    final err = input.validate();
    if (err != null) throw ArgumentError(err);
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/posts',
        body: input.toJson(),
      ),
    );
  }

  @override
  Future<void> deleteProjectPost(String id, String postId) async {
    _okJson(
      await _client.post(
        '/api/projects/${_pid(id)}/posts/${checkedCocreationId(postId)}/delete',
      ),
    );
  }
}

final cocreationRepositoryProvider = Provider<CocreationRepository>(
  (ref) => HttpCocreationRepository(ref.watch(authenticatedClientProvider)),
);
