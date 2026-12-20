import 'package:flutter/foundation.dart';

import '../../community/data/community_dto.dart';
import '../../feed/data/post_dto.dart';
import '../../profile/data/profile_dto.dart';

/// 共创 DTO：技能交换 + 共创项目（阶段4）。
///
/// 字段依据旧源码 79_v2.js / 79b_ai.js 实际读取的键：
/// - 技能交换 EXC 分类表、exCard：id/category/offers/wants/note/
///   status(open/关闭)/mine/author/createdAt/updatedAt；
/// - 匹配 exMatchBox：items[{post,mutual,reason}] + source + need；
/// - 项目 PJST 状态表、pjCard/pProject/pjWork：id/title/goal/skills/
///   capacity/description/status/memberCount/myStatus/isOwner/owner/
///   full/conversationId/progress{total,done,percent}/members[{...author,
///   role:owner|lead|member}]/requests[{user,message}]/
///   tasks[{id,title,status:todo|done,assignee,createdBy}]/
///   notices[{id,author,body,createdAt}]/
///   links[{id,author,url,title,link{provider,label,host}}]/
///   files[{id,author,title,media{id,name}}]/
///   showcase{summary,links[]}。
/// 未在旧源码出现过的字段不编造，原样保留在 raw，TODO 待脱敏样本。
///
/// 铁律语义：作者复用 AuthorDto，AI 内部账号头像不加 AI 角标；
/// 咨询/项目群聊是私聊/群聊，消息内容不进本层任何明文字段，
/// 密文兼容 TODO 阶段5（consult 只建会话，预填文案只留本地草稿）。

/// 路径中的交换/项目 id 校验，与社区同一形态。
String checkedCocreationId(String id) => checkedCommunityId(id);

int? _timeMs(Object? v) {
  if (v is num) return v.toInt();
  if (v is String) {
    final n = int.tryParse(v);
    if (n != null) return n;
    return DateTime.tryParse(v)?.millisecondsSinceEpoch;
  }
  return null;
}

/// 技能交换分类（79_v2 EXC 原表）。
enum ExchangeCategory {
  lang('lang', '语言'),
  dev('dev', '编程开发'),
  design('design', '设计'),
  music('music', '音乐'),
  sport('sport', '运动健身'),
  photo('photo', '摄影视频'),
  study('study', '学业辅导'),
  life('life', '生活技能'),
  career('career', '职场商务'),
  craft('craft', '手工艺'),
  other('other', '其他'),
  unknown('', '其他');

  const ExchangeCategory(this.queryValue, this.label);
  final String queryValue;
  final String label;

  static ExchangeCategory parse(Object? v) {
    for (final c in values) {
      if (c.queryValue == v && c != ExchangeCategory.unknown) return c;
    }
    return ExchangeCategory.unknown;
  }
}

enum ExchangeStatus {
  open,
  closed,
  unknown;

  static ExchangeStatus parse(Object? v) => switch (v) {
    'open' => ExchangeStatus.open,
    'closed' => ExchangeStatus.closed,
    _ => ExchangeStatus.unknown,
  };
}

@immutable
class ExchangePostDto {
  const ExchangePostDto({
    required this.id,
    this.author,
    this.category = ExchangeCategory.unknown,
    this.categoryRaw,
    this.offers = '',
    this.wants = '',
    this.note,
    this.status = ExchangeStatus.unknown,
    this.mine = false,
    this.createdAtMs,
    this.updatedAtMs,
    this.pending = false,
    this.raw = const {},
  });

  factory ExchangePostDto.fromJson(Map<String, dynamic> json) =>
      ExchangePostDto(
        id: profileIdString(json['id']),
        author: json['author'] is Map
            ? AuthorDto.fromJson(
                Map<String, dynamic>.from(json['author'] as Map),
              )
            : null,
        category: ExchangeCategory.parse(json['category']),
        categoryRaw: profileStrOrNull(json['category']),
        offers: profileStrOrNull(json['offers']) ?? '',
        wants: profileStrOrNull(json['wants']) ?? '',
        note: profileStrOrNull(json['note']),
        status: ExchangeStatus.parse(json['status']),
        mine: profileBool(json['mine']),
        createdAtMs: _timeMs(json['createdAt']),
        updatedAtMs: _timeMs(json['updatedAt']),
        raw: Map<String, dynamic>.unmodifiable(json),
      );

  final String id;
  final AuthorDto? author;
  final ExchangeCategory category;

  /// 服务器原始分类值（未知分类 excL 回落「其他」，原值保留）。
  final String? categoryRaw;
  final String offers;
  final String wants;
  final String? note;
  final ExchangeStatus status;

  /// 是否我发布的（exCard 的编辑/关闭按钮条件）。
  final bool mine;
  final int? createdAtMs;
  final int? updatedAtMs;

  /// 本地乐观发布的临时条目。
  final bool pending;
  final Map<String, dynamic> raw;

  bool get isOpen => status == ExchangeStatus.open;

  /// 咨询按钮可用：不是我的且开放中（exCard）。
  bool get canConsult => !mine && isOpen;

  ExchangePostDto copyWith({
    ExchangeCategory? category,
    String? offers,
    String? wants,
    String? note,
    ExchangeStatus? status,
    bool? pending,
  }) => ExchangePostDto(
    id: id,
    author: author,
    category: category ?? this.category,
    categoryRaw: categoryRaw,
    offers: offers ?? this.offers,
    wants: wants ?? this.wants,
    note: note ?? this.note,
    status: status ?? this.status,
    mine: mine,
    createdAtMs: createdAtMs,
    updatedAtMs: updatedAtMs,
    pending: pending ?? this.pending,
    raw: raw,
  );

  @override
  bool operator ==(Object other) =>
      other is ExchangePostDto &&
      other.id == id &&
      other.author == author &&
      other.category == category &&
      other.offers == offers &&
      other.wants == wants &&
      other.note == note &&
      other.status == status &&
      other.mine == mine &&
      other.createdAtMs == createdAtMs &&
      other.updatedAtMs == updatedAtMs &&
      other.pending == pending;

  @override
  int get hashCode => Object.hash(
    id,
    author,
    category,
    offers,
    wants,
    note,
    status,
    mine,
    createdAtMs,
    updatedAtMs,
    pending,
  );
}

/// 发布/编辑技能交换入参（exsave + pExEdit 字数上限）。
@immutable
class ExchangeInput {
  const ExchangeInput({
    required this.category,
    required this.offers,
    required this.wants,
    this.note = '',
  });

  final ExchangeCategory category;
  final String offers;
  final String wants;
  final String note;

  String? validate() {
    if (category == ExchangeCategory.unknown) return '请选择分类';
    if (offers.trim().isEmpty || wants.trim().isEmpty) {
      return '请填写我会什么和我想要什么';
    }
    if (offers.trim().runes.length > 200 || wants.trim().runes.length > 200) {
      return '我会/我想要最多 200 字';
    }
    if (note.trim().runes.length > 500) return '补充说明最多 500 字';
    return null;
  }

  Map<String, dynamic> toJson() => {
    'category': category.queryValue,
    'offers': offers.trim(),
    'wants': wants.trim(),
    'note': note.trim(),
  };
}

/// AI 匹配条目（79b_ai exMatchBox）。
@immutable
class ExchangeMatchItem {
  const ExchangeMatchItem({
    required this.post,
    this.mutual = false,
    this.reason,
  });

  factory ExchangeMatchItem.fromJson(Map<String, dynamic> json) =>
      ExchangeMatchItem(
        post: ExchangePostDto.fromJson(
          json['post'] is Map
              ? Map<String, dynamic>.from(json['post'] as Map)
              : const {},
        ),
        mutual: profileBool(json['mutual']),
        reason: profileStrOrNull(json['reason']),
      );

  final ExchangePostDto post;

  /// 互相匹配（会你想学的、又想学你会的）。
  final bool mutual;
  final String? reason;
}

@immutable
class ExchangeMatchResult {
  const ExchangeMatchResult({this.items = const [], this.source, this.need});

  factory ExchangeMatchResult.fromJson(Map<String, dynamic> json) =>
      ExchangeMatchResult(
        items: json['items'] is List
            ? List<ExchangeMatchItem>.unmodifiable([
                for (final e in json['items'] as List)
                  if (e is Map)
                    ExchangeMatchItem.fromJson(Map<String, dynamic>.from(e)),
              ])
            : const [],
        source: profileStrOrNull(json['source']),
        need: profileStrOrNull(json['need']),
      );

  final List<ExchangeMatchItem> items;

  /// 'rule' = AI 不可用时关键词匹配（旧版提示文案条件）。
  final String? source;

  /// 'post' = 还没发布自己的技能交换，先发布才能匹配。
  final String? need;

  bool get isRuleFallback => source == 'rule';
  bool get needsOwnPost => need == 'post';
}

/// 咨询结果（exask）：服务器建会话，本层只取会话 id 与交换帖。
/// 会话完整形态归阶段5聊天层；预填文案只作本地草稿，
/// 绝不作为明文字段发给服务器（密文兼容 TODO 阶段5）。
@immutable
class ConsultResult {
  const ConsultResult({this.conversationId, this.post, this.raw = const {}});

  factory ConsultResult.fromJson(Map<String, dynamic> json) {
    final conv = json['conversation'];
    return ConsultResult(
      conversationId: conv is Map
          ? profileStrOrNull(conv['id']) ??
                (conv['id'] == null ? null : profileIdString(conv['id']))
          : null,
      post: json['post'] is Map
          ? ExchangePostDto.fromJson(
              Map<String, dynamic>.from(json['post'] as Map),
            )
          : null,
      raw: Map<String, dynamic>.unmodifiable(json),
    );
  }

  final String? conversationId;
  final ExchangePostDto? post;

  /// TODO conversation 细字段阶段5定型，原样保留不解析消息内容。
  final Map<String, dynamic> raw;

  /// 本地草稿预填（照 exask 文案；只进本地输入框，不发送）。
  String draftPrefill(ExchangePostDto fallback) {
    final x = post ?? fallback;
    final head = String.fromCharCodes(x.offers.runes.take(30));
    return '你好，我对你的技能交换「$head」感兴趣，想聊聊～';
  }
}

/// 项目状态（79_v2 PJST 原表）。
enum ProjectStatus {
  recruiting('recruiting', '招募中'),
  active('active', '进行中'),
  completed('completed', '已完成'),
  cancelled('cancelled', '已取消'),
  removed('removed', '已移除'),
  unknown('', '进行中');

  const ProjectStatus(this.queryValue, this.label);
  final String queryValue;
  final String label;

  static ProjectStatus parse(Object? v) {
    for (final s in values) {
      if (s.queryValue == v && s != ProjectStatus.unknown) return s;
    }
    return ProjectStatus.unknown;
  }

  /// open = 招募中/进行中（详情页 open 判定）。
  bool get isOpen =>
      this == ProjectStatus.recruiting || this == ProjectStatus.active;
}

/// 我与项目的关系（myStatus）。
enum ProjectMyStatus {
  active,
  requested,
  none;

  static ProjectMyStatus parse(Object? v) => switch (v) {
    'active' => ProjectMyStatus.active,
    'requested' => ProjectMyStatus.requested,
    _ => ProjectMyStatus.none,
  };
}

enum ProjectMemberRole {
  owner('owner', '发起人'),
  lead('lead', '负责人'),
  member('member', '成员');

  const ProjectMemberRole(this.queryValue, this.label);
  final String queryValue;
  final String label;

  static ProjectMemberRole parse(Object? v) => switch (v) {
    'owner' => ProjectMemberRole.owner,
    'lead' => ProjectMemberRole.lead,
    _ => ProjectMemberRole.member,
  };
}

@immutable
class ProjectMemberDto {
  const ProjectMemberDto({required this.user, required this.role});

  factory ProjectMemberDto.fromJson(Map<String, dynamic> json) =>
      ProjectMemberDto(
        // members 项本身是 author 形态 + role（pjFetch m.uid=v2aid(m)）。
        user: AuthorDto.fromJson(json),
        role: ProjectMemberRole.parse(json['role']),
      );

  final AuthorDto user;
  final ProjectMemberRole role;

  String get userId => user.id;

  ProjectMemberDto copyWith({ProjectMemberRole? role}) =>
      ProjectMemberDto(user: user, role: role ?? this.role);

  @override
  bool operator ==(Object other) =>
      other is ProjectMemberDto && other.user == user && other.role == role;

  @override
  int get hashCode => Object.hash(user, role);
}

@immutable
class ProjectRequestDto {
  const ProjectRequestDto({
    required this.user,
    this.message,
    this.raw = const {},
  });

  factory ProjectRequestDto.fromJson(Map<String, dynamic> json) =>
      ProjectRequestDto(
        user: json['user'] is Map
            ? AuthorDto.fromJson(Map<String, dynamic>.from(json['user'] as Map))
            : const AuthorDto(id: ''),
        message: profileStrOrNull(json['message']),
        raw: Map<String, dynamic>.unmodifiable(json),
      );

  final AuthorDto user;

  /// 申请附言（pjapply2 message，≤200 字）。
  final String? message;

  /// TODO 申请时间等细字段未证实，原样保留。
  final Map<String, dynamic> raw;

  String get userId => user.id;

  @override
  bool operator ==(Object other) =>
      other is ProjectRequestDto &&
      other.user == user &&
      other.message == message;

  @override
  int get hashCode => Object.hash(user, message);
}

enum ProjectTaskStatus {
  todo('todo'),
  done('done');

  const ProjectTaskStatus(this.queryValue);
  final String queryValue;

  static ProjectTaskStatus parse(Object? v) =>
      v == 'done' ? ProjectTaskStatus.done : ProjectTaskStatus.todo;
}

@immutable
class ProjectTaskDto {
  const ProjectTaskDto({
    required this.id,
    required this.title,
    this.status = ProjectTaskStatus.todo,
    this.assignee,
    this.createdBy,
    this.pending = false,
    this.raw = const {},
  });

  factory ProjectTaskDto.fromJson(Map<String, dynamic> json) => ProjectTaskDto(
    id: profileIdString(json['id']),
    title: profileStrOrNull(json['title']) ?? '',
    status: ProjectTaskStatus.parse(json['status']),
    assignee: json['assignee'] is Map
        ? AuthorDto.fromJson(Map<String, dynamic>.from(json['assignee'] as Map))
        : null,
    createdBy: json['createdBy'] == null
        ? null
        : profileIdString(json['createdBy']),
    raw: Map<String, dynamic>.unmodifiable(json),
  );

  final String id;
  final String title;
  final ProjectTaskStatus status;
  final AuthorDto? assignee;

  /// 创建者 id（删任务权限：发起人或创建者，pjWork canDel）。
  final String? createdBy;
  final bool pending;
  final Map<String, dynamic> raw;

  bool get isDone => status == ProjectTaskStatus.done;

  ProjectTaskDto copyWith({ProjectTaskStatus? status, bool? pending}) =>
      ProjectTaskDto(
        id: id,
        title: title,
        status: status ?? this.status,
        assignee: assignee,
        createdBy: createdBy,
        pending: pending ?? this.pending,
        raw: raw,
      );

  @override
  bool operator ==(Object other) =>
      other is ProjectTaskDto &&
      other.id == id &&
      other.title == title &&
      other.status == status &&
      other.assignee == assignee &&
      other.createdBy == createdBy &&
      other.pending == pending;

  @override
  int get hashCode =>
      Object.hash(id, title, status, assignee, createdBy, pending);
}

@immutable
class ProjectNoticeDto {
  const ProjectNoticeDto({
    required this.id,
    this.author,
    this.body = '',
    this.createdAtMs,
    this.pending = false,
  });

  factory ProjectNoticeDto.fromJson(Map<String, dynamic> json) =>
      ProjectNoticeDto(
        id: profileIdString(json['id']),
        author: json['author'] is Map
            ? AuthorDto.fromJson(
                Map<String, dynamic>.from(json['author'] as Map),
              )
            : null,
        body: profileStrOrNull(json['body']) ?? '',
        createdAtMs: _timeMs(json['createdAt']),
      );

  final String id;
  final AuthorDto? author;
  final String body;
  final int? createdAtMs;
  final bool pending;

  @override
  bool operator ==(Object other) =>
      other is ProjectNoticeDto &&
      other.id == id &&
      other.author == author &&
      other.body == body &&
      other.createdAtMs == createdAtMs &&
      other.pending == pending;

  @override
  int get hashCode => Object.hash(id, author, body, createdAtMs, pending);
}

@immutable
class ProjectLinkDto {
  const ProjectLinkDto({
    required this.id,
    this.author,
    this.url = '',
    this.title,
    this.provider,
    this.providerLabel,
    this.host,
    this.pending = false,
  });

  factory ProjectLinkDto.fromJson(Map<String, dynamic> json) {
    final link = json['link'] is Map
        ? Map<String, dynamic>.from(json['link'] as Map)
        : const <String, dynamic>{};
    return ProjectLinkDto(
      id: profileIdString(json['id']),
      author: json['author'] is Map
          ? AuthorDto.fromJson(Map<String, dynamic>.from(json['author'] as Map))
          : null,
      url: profileStrOrNull(json['url']) ?? '',
      title: profileStrOrNull(json['title']),
      provider: profileStrOrNull(link['provider']),
      providerLabel: profileStrOrNull(link['label']),
      host: profileStrOrNull(link['host']),
    );
  }

  final String id;
  final AuthorDto? author;
  final String url;
  final String? title;

  /// link{provider,label,host} 服务器解析结果（linkCard）。
  final String? provider;
  final String? providerLabel;
  final String? host;
  final bool pending;

  @override
  bool operator ==(Object other) =>
      other is ProjectLinkDto &&
      other.id == id &&
      other.author == author &&
      other.url == url &&
      other.title == title &&
      other.provider == provider &&
      other.pending == pending;

  @override
  int get hashCode => Object.hash(id, author, url, title, provider, pending);
}

@immutable
class ProjectFileDto {
  const ProjectFileDto({
    required this.id,
    this.author,
    this.title,
    this.mediaId,
    this.mediaName,
    this.pending = false,
    this.mediaRaw = const {},
  });

  factory ProjectFileDto.fromJson(Map<String, dynamic> json) {
    final media = json['media'] is Map
        ? Map<String, dynamic>.from(json['media'] as Map)
        : const <String, dynamic>{};
    return ProjectFileDto(
      id: profileIdString(json['id']),
      author: json['author'] is Map
          ? AuthorDto.fromJson(Map<String, dynamic>.from(json['author'] as Map))
          : null,
      title: profileStrOrNull(json['title']),
      mediaId: media['id'] == null ? null : profileIdString(media['id']),
      mediaName: profileStrOrNull(media['name']),
      mediaRaw: Map<String, dynamic>.unmodifiable(media),
    );
  }

  final String id;
  final AuthorDto? author;
  final String? title;

  /// 媒体 id（打开文件走 media ticket，阶段6/媒体层；不拼 token URL）。
  final String? mediaId;
  final String? mediaName;
  final bool pending;

  /// TODO media 细字段（大小/类型）未证实，原样保留。
  final Map<String, dynamic> mediaRaw;

  String get displayName => mediaName ?? title ?? '文件';

  @override
  bool operator ==(Object other) =>
      other is ProjectFileDto &&
      other.id == id &&
      other.author == author &&
      other.title == title &&
      other.mediaId == mediaId &&
      other.mediaName == mediaName &&
      other.pending == pending;

  @override
  int get hashCode =>
      Object.hash(id, author, title, mediaId, mediaName, pending);
}

@immutable
class ProjectProgress {
  const ProjectProgress({this.total = 0, this.done = 0, this.percent = 0});

  factory ProjectProgress.fromJson(Object? v) {
    if (v is! Map) return const ProjectProgress();
    final json = Map<String, dynamic>.from(v);
    return ProjectProgress(
      total: profileIntOrNull(json['total']) ?? 0,
      done: profileIntOrNull(json['done']) ?? 0,
      percent: profileIntOrNull(json['percent']) ?? 0,
    );
  }

  /// 本地任务变更后重算。TODO percent 取整方式待样本（暂四舍五入）。
  factory ProjectProgress.fromTasks(List<ProjectTaskDto> tasks) {
    final done = tasks.where((t) => t.isDone).length;
    return ProjectProgress(
      total: tasks.length,
      done: done,
      percent: tasks.isEmpty ? 0 : (done * 100 / tasks.length).round(),
    );
  }

  final int total;
  final int done;
  final int percent;

  @override
  bool operator ==(Object other) =>
      other is ProjectProgress &&
      other.total == total &&
      other.done == done &&
      other.percent == percent;

  @override
  int get hashCode => Object.hash(total, done, percent);
}

@immutable
class ProjectShowcase {
  const ProjectShowcase({this.summary, this.links = const []});

  factory ProjectShowcase.fromJson(Object? v) {
    if (v is! Map) return const ProjectShowcase();
    final json = Map<String, dynamic>.from(v);
    return ProjectShowcase(
      summary: profileStrOrNull(json['summary']),
      links: json['links'] is List
          ? List<ProjectLinkDto>.unmodifiable([
              for (final e in json['links'] as List)
                if (e is Map)
                  ProjectLinkDto.fromJson(Map<String, dynamic>.from(e)),
            ])
          : const [],
    );
  }

  final String? summary;
  final List<ProjectLinkDto> links;
}

@immutable
class ProjectDto {
  const ProjectDto({
    required this.id,
    required this.title,
    this.goal = '',
    this.skills = const [],
    this.capacity = 0,
    this.description,
    this.status = ProjectStatus.unknown,
    this.memberCount = 0,
    this.myStatus = ProjectMyStatus.none,
    this.isOwner = false,
    this.owner,
    this.full = false,
    this.conversationId,
    this.progress = const ProjectProgress(),
    this.members = const [],
    this.requests = const [],
    this.tasks = const [],
    this.notices = const [],
    this.links = const [],
    this.files = const [],
    this.showcase,
    this.createdAtMs,
    this.updatedAtMs,
    this.raw = const {},
  });

  factory ProjectDto.fromJson(Map<String, dynamic> json) {
    List<T> parseList<T>(Object? v, T Function(Map<String, dynamic>) f) =>
        v is List
        ? List<T>.unmodifiable([
            for (final e in v)
              if (e is Map) f(Map<String, dynamic>.from(e)),
          ])
        : const [];
    return ProjectDto(
      id: profileIdString(json['id']),
      title: profileStrOrNull(json['title']) ?? '',
      goal: profileStrOrNull(json['goal']) ?? '',
      skills: json['skills'] is List
          ? List<String>.unmodifiable([
              for (final e in json['skills'] as List) e.toString(),
            ])
          : const [],
      capacity: profileIntOrNull(json['capacity']) ?? 0,
      description: profileStrOrNull(json['description']),
      status: ProjectStatus.parse(json['status']),
      memberCount: profileIntOrNull(json['memberCount']) ?? 0,
      myStatus: ProjectMyStatus.parse(json['myStatus']),
      isOwner: profileBool(json['isOwner']),
      owner: json['owner'] is Map
          ? AuthorDto.fromJson(Map<String, dynamic>.from(json['owner'] as Map))
          : null,
      full: profileBool(json['full']),
      conversationId: json['conversationId'] == null
          ? null
          : profileIdString(json['conversationId']),
      progress: ProjectProgress.fromJson(json['progress']),
      members: parseList(json['members'], ProjectMemberDto.fromJson),
      requests: parseList(json['requests'], ProjectRequestDto.fromJson),
      tasks: parseList(json['tasks'], ProjectTaskDto.fromJson),
      notices: parseList(json['notices'], ProjectNoticeDto.fromJson),
      links: parseList(json['links'], ProjectLinkDto.fromJson),
      files: parseList(json['files'], ProjectFileDto.fromJson),
      showcase: json['showcase'] == null
          ? null
          : ProjectShowcase.fromJson(json['showcase']),
      createdAtMs: _timeMs(json['createdAt']),
      updatedAtMs: _timeMs(json['updatedAt']),
      raw: Map<String, dynamic>.unmodifiable(json),
    );
  }

  final String id;
  final String title;
  final String goal;
  final List<String> skills;
  final int capacity;
  final String? description;
  final ProjectStatus status;
  final int memberCount;
  final ProjectMyStatus myStatus;
  final bool isOwner;
  final AuthorDto? owner;
  final bool full;

  /// 项目群聊会话 id（pjchat）；群聊消息归阶段5，本层不碰内容。
  final String? conversationId;
  final ProjectProgress progress;
  final List<ProjectMemberDto> members;

  /// 加入申请（仅发起人回包带，pProject reqs 条件）。
  final List<ProjectRequestDto> requests;
  final List<ProjectTaskDto> tasks;
  final List<ProjectNoticeDto> notices;
  final List<ProjectLinkDto> links;
  final List<ProjectFileDto> files;
  final ProjectShowcase? showcase;
  final int? createdAtMs;
  final int? updatedAtMs;

  /// TODO 项目细字段未证实，原样保留。
  final Map<String, dynamic> raw;

  bool get isMember => myStatus == ProjectMyStatus.active;
  bool get isOpen => status.isOpen;

  /// 申请按钮语义（pProject acts）：招募中、未满、未申请、非成员。
  bool get canApply =>
      status == ProjectStatus.recruiting &&
      myStatus == ProjectMyStatus.none &&
      memberCount < capacity &&
      !full;

  bool get canEdit => isOwner && isOpen;
  bool get canComplete => isOwner && isOpen;
  bool get canCancel => isOwner && isOpen;
  bool get canLeave => isMember && !isOwner;
  bool get canReviewRequests => isOwner && isOpen;
  bool get canAddTask => isMember && isOpen;
  bool get canToggleTask => isMember && isOpen;

  /// 公告只有发起人能发（pjWork notice add 条件）。
  bool get canAddNotice => isOwner && isOpen;
  bool get canAddResource => isMember && isOpen;

  bool canSetLead(ProjectMemberDto target) =>
      isOwner && isOpen && target.role != ProjectMemberRole.owner;

  bool canDeleteTask(ProjectTaskDto task, String accountId) =>
      isOpen && (isOwner || task.createdBy == accountId);

  bool canDeleteLink(ProjectLinkDto link, String accountId) =>
      isOpen && (isOwner || link.author?.id == accountId);

  bool canDeleteFile(ProjectFileDto file, String accountId) =>
      isOpen && (isOwner || file.author?.id == accountId);

  ProjectMemberDto? memberOf(String userId) {
    for (final m in members) {
      if (m.userId == userId) return m;
    }
    return null;
  }

  ProjectDto copyWith({
    String? title,
    String? goal,
    List<String>? skills,
    int? capacity,
    String? description,
    ProjectStatus? status,
    int? memberCount,
    ProjectMyStatus? myStatus,
    ProjectProgress? progress,
    List<ProjectMemberDto>? members,
    List<ProjectRequestDto>? requests,
    List<ProjectTaskDto>? tasks,
    List<ProjectNoticeDto>? notices,
    List<ProjectLinkDto>? links,
    List<ProjectFileDto>? files,
    ProjectShowcase? showcase,
  }) => ProjectDto(
    id: id,
    title: title ?? this.title,
    goal: goal ?? this.goal,
    skills: skills ?? this.skills,
    capacity: capacity ?? this.capacity,
    description: description ?? this.description,
    status: status ?? this.status,
    memberCount: memberCount ?? this.memberCount,
    myStatus: myStatus ?? this.myStatus,
    isOwner: isOwner,
    owner: owner,
    full: full,
    conversationId: conversationId,
    progress: progress ?? this.progress,
    members: members ?? this.members,
    requests: requests ?? this.requests,
    tasks: tasks ?? this.tasks,
    notices: notices ?? this.notices,
    links: links ?? this.links,
    files: files ?? this.files,
    showcase: showcase ?? this.showcase,
    createdAtMs: createdAtMs,
    updatedAtMs: updatedAtMs,
    raw: raw,
  );

  @override
  bool operator ==(Object other) =>
      other is ProjectDto &&
      other.id == id &&
      other.title == title &&
      other.goal == goal &&
      listEquals(other.skills, skills) &&
      other.capacity == capacity &&
      other.description == description &&
      other.status == status &&
      other.memberCount == memberCount &&
      other.myStatus == myStatus &&
      other.isOwner == isOwner &&
      other.progress == progress &&
      listEquals(other.members, members) &&
      listEquals(other.requests, requests) &&
      listEquals(other.tasks, tasks) &&
      listEquals(other.notices, notices) &&
      listEquals(other.links, links) &&
      listEquals(other.files, files);

  @override
  int get hashCode => Object.hash(
    id,
    title,
    goal,
    Object.hashAll(skills),
    capacity,
    description,
    status,
    memberCount,
    myStatus,
    isOwner,
    progress,
    Object.hashAll(members),
    Object.hashAll(requests),
    Object.hashAll(tasks),
    Object.hashAll(notices),
    Object.hashAll(links),
    Object.hashAll(files),
  );
}

/// 创建/编辑项目入参（pjsave + pPjEdit 字数/范围上限）。
@immutable
class ProjectInput {
  const ProjectInput({
    required this.title,
    required this.goal,
    this.skills = const [],
    this.capacity = 5,
    this.description = '',
    this.status,
  });

  final String title;
  final String goal;
  final List<String> skills;

  /// 人数上限 2–50（pPjEdit pjcap）。
  final int capacity;
  final String description;

  /// 编辑时可切招募中/进行中（pjst）；创建不发。
  final ProjectStatus? status;

  /// 技能输入解析：逗号分隔最多 8 个（pjsave split /[,，、]/）。
  static List<String> parseSkills(String raw) => raw
      .split(RegExp(r'[,，、]'))
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .take(8)
      .toList();

  String? validate() {
    if (title.trim().isEmpty || goal.trim().isEmpty) {
      return '请填写项目名称和目标';
    }
    if (title.trim().runes.length > 40) return '项目名称最多 40 字';
    if (goal.trim().runes.length > 200) return '目标最多 200 字';
    if (skills.length > 8) return '需要的技能最多 8 个';
    if (capacity < 2 || capacity > 50) return '人数上限需要 2 到 50';
    if (description.trim().runes.length > 2000) return '详细介绍最多 2000 字';
    if (status != null &&
        status != ProjectStatus.recruiting &&
        status != ProjectStatus.active) {
      return '项目状态只能在招募中/进行中之间切换';
    }
    return null;
  }

  Map<String, dynamic> toJson() => {
    'title': title.trim(),
    'goal': goal.trim(),
    'skills': skills,
    'capacity': capacity,
    'description': description.trim(),
    if (status != null) 'status': status!.queryValue,
  };
}

/// 完成项目入参（pjdone2：成果介绍 ≤1000 字、链接最多 6 个）。
@immutable
class CompleteProjectInput {
  const CompleteProjectInput({required this.summary, this.links = const []});

  final String summary;
  final List<String> links;

  static List<String> parseLinks(String raw) => raw
      .split(RegExp(r'\s+'))
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .take(6)
      .toList();

  String? validate() {
    if (summary.trim().isEmpty) return '请填写成果介绍';
    if (summary.trim().runes.length > 1000) return '成果介绍最多 1000 字';
    if (links.length > 6) return '成果链接最多 6 个';
    return null;
  }

  Map<String, dynamic> toJson() => {'summary': summary.trim(), 'links': links};
}

/// 项目工作区记录入参（pjntadd/pjlink/pjfile 三种 kind）。
enum ProjectPostKind {
  notice('notice'),
  link('link'),
  file('file');

  const ProjectPostKind(this.queryValue);
  final String queryValue;
}

@immutable
class ProjectPostInput {
  const ProjectPostInput.notice(this.body)
    : kind = ProjectPostKind.notice,
      url = null,
      title = null,
      mediaId = null;

  const ProjectPostInput.link({required this.url, this.title = ''})
    : kind = ProjectPostKind.link,
      body = null,
      mediaId = null;

  const ProjectPostInput.file({required this.mediaId, this.title = ''})
    : kind = ProjectPostKind.file,
      body = null,
      url = null;

  final ProjectPostKind kind;
  final String? body;
  final String? url;
  final String? title;
  final String? mediaId;

  String? validate() => switch (kind) {
    ProjectPostKind.notice =>
      (body == null || body!.trim().isEmpty)
          ? '请填写公告内容'
          : body!.trim().runes.length > 2000
          ? '公告最多 2000 字'
          : null,
    ProjectPostKind.link =>
      (url == null ||
              !RegExp(
                r'^https?://',
                caseSensitive: false,
              ).hasMatch(url!.trim()))
          ? '链接需以 http:// 或 https:// 开头'
          : (title ?? '').trim().runes.length > 60
          ? '标题最多 60 字'
          : null,
    ProjectPostKind.file =>
      (mediaId == null || mediaId!.isEmpty) ? '文件未上传完成' : null,
  };

  Map<String, dynamic> toJson() => switch (kind) {
    ProjectPostKind.notice => {'kind': 'notice', 'body': body!.trim()},
    ProjectPostKind.link => {
      'kind': 'link',
      'url': url!.trim(),
      'title': (title ?? '').trim(),
    },
    ProjectPostKind.file => {
      'kind': 'file',
      'mediaId': userIdBody(mediaId!),
      'title': (title ?? '').trim(),
    },
  };
}
