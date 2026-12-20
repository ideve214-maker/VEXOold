import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../feed/data/post_dto.dart';
import '../../feed/state/post_entities.dart';
import '../data/cocreation_dto.dart';
import '../data/cocreation_repository.dart';

/// 技能交换筛选（coS 的 cat/q/mine）。
@immutable
class ExchangeFilter {
  const ExchangeFilter({this.category, this.query = '', this.mine = false});

  final ExchangeCategory? category;
  final String query;
  final bool mine;

  ExchangeFilter copyWith({
    ExchangeCategory? category,
    bool clearCategory = false,
    String? query,
    bool? mine,
  }) => ExchangeFilter(
    category: clearCategory ? null : (category ?? this.category),
    query: query ?? this.query,
    mine: mine ?? this.mine,
  );
}

/// 项目筛选（coS 的 pf/q：pf 为 ''/recruiting/active/completed/mine）。
@immutable
class ProjectFilter {
  const ProjectFilter({this.mine = false, this.status, this.query = ''});

  final bool mine;
  final ProjectStatus? status;
  final String query;

  ProjectFilter copyWith({
    bool? mine,
    ProjectStatus? status,
    bool clearStatus = false,
    String? query,
  }) => ProjectFilter(
    mine: mine ?? this.mine,
    status: clearStatus ? null : (status ?? this.status),
    query: query ?? this.query,
  );
}

/// 共创状态（阶段4）：技能交换、AI 匹配、项目与工作区。
///
/// - 按账号隔离：一个实例只服务一个 accountId，provider 随当前账号
///   切换重建（在途响应另有 AuthenticatedClient 代次守卫）；
/// - 单条 patch：关闭/编辑/申请/审核/任务只改目标一条，列表顺序不动
///   （点击不回顶部）；乐观更新失败回滚快照原位置；
/// - 并发审批：同项目同申请人操作串行排队，本地状态迁移一致
///   （通过=申请移除+成员数+1，拒绝=申请移除，重复操作直接拒绝）；
/// - 项目写操作照旧版 pjDo：服务器确认后重拉详情校准，乐观值先行；
/// - 咨询只建会话返回 id + 本地草稿预填，不发送消息明文
///   （密文兼容 TODO 阶段5）。
class CocreationController extends ChangeNotifier {
  CocreationController({
    required this.accountId,
    required CocreationRepository repository,
  }) : _repository = repository;

  final String accountId;
  final CocreationRepository _repository;

  List<ExchangePostDto> _exchange = const [];
  ExchangeFilter _exchangeFilter = const ExchangeFilter();
  ExchangeMatchResult? _match;
  bool _matchBusy = false;
  String? _matchError;
  List<ProjectDto> _projects = const [];
  ProjectFilter _projectFilter = const ProjectFilter();
  final Map<String, ProjectDto> _projectDetails = {};
  final Map<String, Future<bool>> _queues = {};
  bool _loading = false;
  String? _error;
  bool _disposed = false;
  int _tmpSeq = 0;

  List<ExchangePostDto> get exchangePosts => _exchange;
  ExchangeFilter get exchangeFilter => _exchangeFilter;
  ExchangeMatchResult? get match => _match;
  bool get matchBusy => _matchBusy;
  String? get matchError => _matchError;
  List<ProjectDto> get projects => _projects;
  ProjectFilter get projectFilter => _projectFilter;
  bool get loading => _loading;
  String? get error => _error;

  ExchangePostDto? exchangeOf(String id) {
    for (final x in _exchange) {
      if (x.id == id) return x;
    }
    for (final item in _match?.items ?? const <ExchangeMatchItem>[]) {
      if (item.post.id == id) return item.post;
    }
    return null;
  }

  ProjectDto? projectOf(String id) {
    final detail = _projectDetails[id];
    if (detail != null) return detail;
    for (final p in _projects) {
      if (p.id == id) return p;
    }
    return null;
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  Future<bool> _enqueue(String key, Future<bool> Function() run) {
    // 队列空时立即执行，乐观更新同步生效；忙时排队串行。
    final prev = _queues[key];
    final Future<bool> next = (prev == null ? run() : prev.then((_) => run()))
        .catchError((Object e) {
          _error = e.toString();
          _notify();
          return false;
        });
    _queues[key] = next;
    next.whenComplete(() {
      if (_queues[key] == next) _queues.remove(key);
    });
    return next;
  }

  void _patchExchange(String id, ExchangePostDto Function(ExchangePostDto) f) {
    _exchange = List.unmodifiable([
      for (final x in _exchange) x.id == id ? f(x) : x,
    ]);
  }

  void _patchProject(String id, ProjectDto Function(ProjectDto) f) {
    _projects = List.unmodifiable([
      for (final p in _projects) p.id == id ? f(p) : p,
    ]);
    final detail = _projectDetails[id];
    if (detail != null) _projectDetails[id] = f(detail);
  }

  // ---- 技能交换 ----

  Future<bool> loadExchange({ExchangeFilter? filter}) async {
    if (filter != null) _exchangeFilter = filter;
    _loading = true;
    _notify();
    try {
      _exchange = await _repository.fetchExchange(
        category: _exchangeFilter.category,
        query: _exchangeFilter.query,
        mine: _exchangeFilter.mine,
      );
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  /// 发布：乐观临时条目插头部，服务器回 post 原位替换；
  /// 回包无 post 时重拉列表校准（照 exsave 的 coLoad）。
  Future<bool> publishExchange(ExchangeInput input) async {
    if (input.validate() != null) return false;
    final tmpId = 'tmp-${++_tmpSeq}';
    final tmp = ExchangePostDto(
      id: tmpId,
      author: AuthorDto(id: accountId),
      category: input.category,
      offers: input.offers.trim(),
      wants: input.wants.trim(),
      note: input.note.trim().isEmpty ? null : input.note.trim(),
      status: ExchangeStatus.open,
      mine: true,
      createdAtMs: DateTime.now().millisecondsSinceEpoch,
      pending: true,
    );
    _exchange = List.unmodifiable([tmp, ..._exchange]);
    _notify();
    try {
      final created = await _repository.createExchange(input);
      if (created != null) {
        _exchange = List.unmodifiable([
          for (final x in _exchange) x.id == tmpId ? created : x,
        ]);
        _error = null;
        _notify();
      } else {
        _exchange = List.unmodifiable(_exchange.where((x) => x.id != tmpId));
        await loadExchange();
      }
      return true;
    } catch (e) {
      _exchange = List.unmodifiable(_exchange.where((x) => x.id != tmpId));
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<bool> editExchange(String id, ExchangeInput input) {
    final x = exchangeOf(id);
    if (x == null || !x.mine || input.validate() != null) {
      return Future.value(false);
    }
    return _enqueue('ex:$id', () async {
      final snapshot = exchangeOf(id)!;
      _patchExchange(
        id,
        (e) => e.copyWith(
          category: input.category,
          offers: input.offers.trim(),
          wants: input.wants.trim(),
          note: input.note.trim(),
        ),
      );
      _notify();
      try {
        final updated = await _repository.editExchange(id, input);
        if (updated != null) _patchExchange(id, (_) => updated);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchExchange(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> _setExchangeOpen(String id, bool open) {
    final x = exchangeOf(id);
    if (x == null || !x.mine) return Future.value(false);
    if (open == x.isOpen) return Future.value(false);
    return _enqueue('ex:$id', () async {
      final snapshot = exchangeOf(id)!;
      _patchExchange(
        id,
        (e) => e.copyWith(
          status: open ? ExchangeStatus.open : ExchangeStatus.closed,
        ),
      );
      _notify();
      try {
        if (open) {
          await _repository.reopenExchange(id);
        } else {
          await _repository.closeExchange(id);
        }
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchExchange(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> closeExchange(String id) => _setExchangeOpen(id, false);
  Future<bool> reopenExchange(String id) => _setExchangeOpen(id, true);

  /// 咨询：只建会话。返回会话 id + 本地草稿预填，消息发送归阶段5
  /// 加密层，本层不把预填文案发给服务器。
  Future<({String? conversationId, String draft})?> consultExchange(
    String id,
  ) async {
    final x = exchangeOf(id);
    if (x == null || !x.canConsult) return null;
    try {
      final result = await _repository.consultExchange(id);
      _error = null;
      _notify();
      return (
        conversationId: result.conversationId,
        draft: result.draftPrefill(x),
      );
    } catch (e) {
      _error = e.toString();
      _notify();
      return null;
    }
  }

  Future<bool> loadMatch() async {
    if (_matchBusy) return false;
    _matchBusy = true;
    _matchError = null;
    _notify();
    try {
      _match = await _repository.fetchExchangeMatch();
      return true;
    } catch (e) {
      // 429 与普通失败区分文案在 UI 层，状态层保留状态码与错误码。
      _matchError = e is ApiFailure ? '${e.status} ${e.code}' : e.toString();
      return false;
    } finally {
      _matchBusy = false;
      _notify();
    }
  }

  void clearMatch() {
    _match = null;
    _matchError = null;
    _notify();
  }

  // ---- 共创项目 ----

  Future<bool> loadProjects({ProjectFilter? filter}) async {
    if (filter != null) _projectFilter = filter;
    _loading = true;
    _notify();
    try {
      _projects = await _repository.fetchProjects(
        mine: _projectFilter.mine,
        status: _projectFilter.status,
        query: _projectFilter.query,
      );
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  /// 详情加载并同步列表条目（单条 patch，顺序不动）。
  Future<bool> loadProject(String id) async {
    try {
      final detail = await _repository.fetchProject(id);
      _projectDetails[id] = detail;
      if (_projects.any((p) => p.id == id)) {
        _projects = List.unmodifiable([
          for (final p in _projects) p.id == id ? detail : p,
        ]);
      }
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<ProjectDto?> createProject(ProjectInput input) async {
    if (input.validate() != null) return null;
    try {
      final created = await _repository.createProject(input);
      _projectDetails[created.id] = created;
      _projects = List.unmodifiable([
        created,
        ..._projects.where((p) => p.id != created.id),
      ]);
      _error = null;
      _notify();
      return created;
    } catch (e) {
      _error = e.toString();
      _notify();
      return null;
    }
  }

  Future<bool> editProject(String id, ProjectInput input) {
    final p = projectOf(id);
    if (p == null || !p.canEdit || input.validate() != null) {
      return Future.value(false);
    }
    return _enqueue('pj:$id', () async {
      final snapshot = projectOf(id)!;
      _patchProject(
        id,
        (x) => x.copyWith(
          title: input.title.trim(),
          goal: input.goal.trim(),
          skills: input.skills,
          capacity: input.capacity,
          description: input.description.trim(),
          status: input.status,
        ),
      );
      _notify();
      try {
        await _repository.editProject(id, input);
        _error = null;
        _notify();
        await loadProject(id);
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 申请加入：乐观 myStatus=requested，失败回滚。
  Future<bool> applyProject(String id, String message) {
    final p = projectOf(id);
    if (p == null || !p.canApply) return Future.value(false);
    if (message.trim().runes.length > 200) return Future.value(false);
    return _enqueue('pj:$id', () async {
      final snapshot = projectOf(id)!;
      _patchProject(id, (x) => x.copyWith(myStatus: ProjectMyStatus.requested));
      _notify();
      try {
        await _repository.applyProject(id, message);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 审核申请：同项目同申请人串行；通过后申请移除、成员数+1、
  /// 成员列表追加（若详情已加载）；拒绝只移除申请。失败回滚。
  Future<bool> reviewProjectRequest(
    String id,
    String userId, {
    required bool approve,
  }) {
    final p = projectOf(id);
    if (p == null || !p.canReviewRequests) return Future.value(false);
    if (!p.requests.any((r) => r.userId == userId)) {
      return Future.value(false);
    }
    return _enqueue('pjreq:$id:$userId', () async {
      final current = projectOf(id)!;
      // 队列里前一个操作可能已处理掉这条申请，重复审核直接拒绝。
      ProjectRequestDto? request;
      for (final r in current.requests) {
        if (r.userId == userId) request = r;
      }
      if (request == null) return false;
      final snapshot = current;
      _patchProject(
        id,
        (x) => x.copyWith(
          requests: List.unmodifiable(
            x.requests.where((r) => r.userId != userId),
          ),
          memberCount: approve ? x.memberCount + 1 : x.memberCount,
          members: approve && !x.members.any((m) => m.userId == userId)
              ? List.unmodifiable([
                  ...x.members,
                  ProjectMemberDto(
                    user: request!.user,
                    role: ProjectMemberRole.member,
                  ),
                ])
              : x.members,
        ),
      );
      _notify();
      try {
        if (approve) {
          await _repository.approveProjectRequest(id, userId);
        } else {
          await _repository.rejectProjectRequest(id, userId);
        }
        _error = null;
        _notify();
        await loadProject(id);
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> leaveProject(String id) {
    final p = projectOf(id);
    if (p == null || !p.canLeave) return Future.value(false);
    return _enqueue('pj:$id', () async {
      final snapshot = projectOf(id)!;
      _patchProject(
        id,
        (x) => x.copyWith(
          myStatus: ProjectMyStatus.none,
          memberCount: x.memberCount > 0 ? x.memberCount - 1 : 0,
          members: List.unmodifiable(
            x.members.where((m) => m.userId != accountId),
          ),
        ),
      );
      _notify();
      try {
        await _repository.leaveProject(id);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 取消项目：服务器确认后从列表移除（照 pjcxl 后 coLoad 的语义，
  /// 详情保留 cancelled 状态供已打开页面显示）。
  Future<bool> cancelProject(String id) {
    final p = projectOf(id);
    if (p == null || !p.canCancel) return Future.value(false);
    return _enqueue('pj:$id', () async {
      try {
        await _repository.cancelProject(id);
      } catch (e) {
        _error = e.toString();
        _notify();
        return false;
      }
      _projects = List.unmodifiable(_projects.where((x) => x.id != id));
      final detail = _projectDetails[id];
      if (detail != null) {
        _projectDetails[id] = detail.copyWith(status: ProjectStatus.cancelled);
      }
      _error = null;
      _notify();
      return true;
    });
  }

  Future<bool> completeProject(String id, CompleteProjectInput input) {
    final p = projectOf(id);
    if (p == null || !p.canComplete || input.validate() != null) {
      return Future.value(false);
    }
    return _enqueue('pj:$id', () async {
      final snapshot = projectOf(id)!;
      _patchProject(
        id,
        (x) => x.copyWith(
          status: ProjectStatus.completed,
          showcase: ProjectShowcase(
            summary: input.summary.trim(),
            links: [
              for (final url in input.links) ProjectLinkDto(id: '', url: url),
            ],
          ),
        ),
      );
      _notify();
      try {
        await _repository.completeProject(id, input);
        _error = null;
        _notify();
        await loadProject(id);
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> setProjectLead(String id, String userId, bool on) {
    final p = projectOf(id);
    final target = p?.memberOf(userId);
    if (p == null || target == null || !p.canSetLead(target)) {
      return Future.value(false);
    }
    return _enqueue('pjmember:$id:$userId', () async {
      final snapshot = projectOf(id)!;
      _patchProject(
        id,
        (x) => x.copyWith(
          members: List.unmodifiable([
            for (final m in x.members)
              m.userId == userId
                  ? m.copyWith(
                      role: on
                          ? ProjectMemberRole.lead
                          : ProjectMemberRole.member,
                    )
                  : m,
          ]),
        ),
      );
      _notify();
      try {
        await _repository.setProjectLead(id, userId, on);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  // ---- 工作区：任务 / 公告 / 资料 ----

  void _patchTasks(String id, List<ProjectTaskDto> tasks) {
    _patchProject(
      id,
      (x) => x.copyWith(
        tasks: List.unmodifiable(tasks),
        progress: ProjectProgress.fromTasks(tasks),
      ),
    );
  }

  Future<bool> addProjectTask(String id, String title, {String? assigneeId}) {
    final p = projectOf(id);
    if (p == null || !p.canAddTask) return Future.value(false);
    final t = title.trim();
    if (t.isEmpty || t.runes.length > 60) return Future.value(false);
    return _enqueue('pjtasks:$id', () async {
      final snapshot = projectOf(id)!;
      final tmpId = 'tmp-${++_tmpSeq}';
      final assignee = assigneeId == null
          ? null
          : snapshot.memberOf(assigneeId)?.user;
      _patchTasks(id, [
        ...snapshot.tasks,
        ProjectTaskDto(
          id: tmpId,
          title: t,
          assignee: assignee,
          createdBy: accountId,
          pending: true,
        ),
      ]);
      _notify();
      try {
        await _repository.addProjectTask(id, t, assigneeId: assigneeId);
        _error = null;
        _notify();
        await loadProject(id);
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> toggleProjectTask(String id, String taskId) {
    final p = projectOf(id);
    if (p == null || !p.canToggleTask) return Future.value(false);
    ProjectTaskDto? task;
    for (final t in p.tasks) {
      if (t.id == taskId) task = t;
    }
    if (task == null || task.pending) return Future.value(false);
    final next = task.isDone ? ProjectTaskStatus.todo : ProjectTaskStatus.done;
    return _enqueue('pjtasks:$id', () async {
      final snapshot = projectOf(id)!;
      _patchTasks(id, [
        for (final t in snapshot.tasks)
          t.id == taskId ? t.copyWith(status: next) : t,
      ]);
      _notify();
      try {
        await _repository.setProjectTaskStatus(id, taskId, next);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> deleteProjectTask(String id, String taskId) {
    final p = projectOf(id);
    if (p == null) return Future.value(false);
    ProjectTaskDto? task;
    for (final t in p.tasks) {
      if (t.id == taskId) task = t;
    }
    if (task == null || !p.canDeleteTask(task, accountId)) {
      return Future.value(false);
    }
    return _enqueue('pjtasks:$id', () async {
      final snapshot = projectOf(id)!;
      _patchTasks(id, snapshot.tasks.where((t) => t.id != taskId).toList());
      _notify();
      try {
        await _repository.deleteProjectTask(id, taskId);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  /// 公告/链接/文件统一走 posts 接口，乐观临时条目后重拉详情校准。
  Future<bool> addProjectPost(String id, ProjectPostInput input) {
    final p = projectOf(id);
    if (p == null || input.validate() != null) return Future.value(false);
    final allowed = input.kind == ProjectPostKind.notice
        ? p.canAddNotice
        : p.canAddResource;
    if (!allowed) return Future.value(false);
    return _enqueue('pjposts:$id', () async {
      final snapshot = projectOf(id)!;
      final tmpId = 'tmp-${++_tmpSeq}';
      final me = AuthorDto(id: accountId);
      _patchProject(id, (x) {
        return switch (input.kind) {
          ProjectPostKind.notice => x.copyWith(
            notices: List.unmodifiable([
              ProjectNoticeDto(
                id: tmpId,
                author: me,
                body: input.body!.trim(),
                createdAtMs: DateTime.now().millisecondsSinceEpoch,
                pending: true,
              ),
              ...x.notices,
            ]),
          ),
          ProjectPostKind.link => x.copyWith(
            links: List.unmodifiable([
              ProjectLinkDto(
                id: tmpId,
                author: me,
                url: input.url!.trim(),
                title: input.title,
                pending: true,
              ),
              ...x.links,
            ]),
          ),
          ProjectPostKind.file => x.copyWith(
            files: List.unmodifiable([
              ProjectFileDto(
                id: tmpId,
                author: me,
                title: input.title,
                mediaId: input.mediaId,
                pending: true,
              ),
              ...x.files,
            ]),
          ),
        };
      });
      _notify();
      try {
        await _repository.addProjectPost(id, input);
        _error = null;
        _notify();
        await loadProject(id);
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }

  Future<bool> deleteProjectPost(String id, String postId) {
    final p = projectOf(id);
    if (p == null || !p.isOpen) return Future.value(false);
    ProjectLinkDto? link;
    ProjectFileDto? file;
    for (final l in p.links) {
      if (l.id == postId) link = l;
    }
    for (final f in p.files) {
      if (f.id == postId) file = f;
    }
    final allowed =
        (link != null && p.canDeleteLink(link, accountId)) ||
        (file != null && p.canDeleteFile(file, accountId));
    if (!allowed) return Future.value(false);
    return _enqueue('pjposts:$id', () async {
      final snapshot = projectOf(id)!;
      _patchProject(
        id,
        (x) => x.copyWith(
          links: List.unmodifiable(x.links.where((l) => l.id != postId)),
          files: List.unmodifiable(x.files.where((f) => f.id != postId)),
        ),
      );
      _notify();
      try {
        await _repository.deleteProjectPost(id, postId);
        _error = null;
        _notify();
        return true;
      } catch (e) {
        _patchProject(id, (_) => snapshot);
        _error = e.toString();
        _notify();
        return false;
      }
    });
  }
}

final cocreationControllerProvider =
    ChangeNotifierProvider<CocreationController>((ref) {
      final accountId = ref.watch(currentAccountIdProvider);
      return CocreationController(
        accountId: accountId,
        repository: ref.watch(cocreationRepositoryProvider),
      );
    });
