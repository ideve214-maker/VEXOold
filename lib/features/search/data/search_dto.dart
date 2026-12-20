import 'package:flutter/foundation.dart';

import '../../feed/data/post_dto.dart';
import '../../profile/data/profile_dto.dart';

/// 全局搜索 DTO（阶段3）。GET /api/search?q= 回包依据
/// 23_notif.js loadSearch + 50_sheets.js srch 实际读取：
/// users{id,displayName,username,badge,vip}、posts（帖子对象）、
/// communities{id,name,description}、messages{conversationId,text}。
///
/// 铁律：私聊内容不进服务端搜索。旧回包的 messages 类别
/// （含私聊文本片段）本层直接丢弃、不解析不暴露；
/// TODO 服务端应停止返回私聊消息结果，私聊搜索改本地（阶段5）。
enum SearchCategory { users, posts, communities }

@immutable
class CommunitySummary {
  const CommunitySummary({
    required this.id,
    this.name,
    this.description,
    this.raw = const {},
  });

  factory CommunitySummary.fromJson(Map<String, dynamic> json) =>
      CommunitySummary(
        id: profileIdString(json['id']),
        name: profileStrOrNull(json['name']),
        description: profileStrOrNull(json['description']),
        raw: Map<String, dynamic>.unmodifiable(json),
      );

  final String id;
  final String? name;
  final String? description;

  /// TODO 成员数/可见性等细字段未在搜索结果证实，原样保留。
  final Map<String, dynamic> raw;

  @override
  bool operator ==(Object other) =>
      other is CommunitySummary &&
      other.id == id &&
      other.name == name &&
      other.description == description;

  @override
  int get hashCode => Object.hash(id, name, description);
}

@immutable
class SearchResults {
  const SearchResults({
    this.users = const [],
    this.posts = const [],
    this.communities = const [],
  });

  factory SearchResults.fromJson(Map<String, dynamic> json) {
    List<T> parse<T>(Object? v, T Function(Map<String, dynamic>) fromJson) =>
        v is List
        ? List<T>.unmodifiable([
            for (final e in v)
              if (e is Map) fromJson(Map<String, dynamic>.from(e)),
          ])
        : const [];
    return SearchResults(
      users: parse(json['users'], AuthorDto.fromJson),
      posts: parse(json['posts'], PostDto.fromJson),
      communities: parse(json['communities'], CommunitySummary.fromJson),
      // json['messages'] 故意不解析：私聊内容不进服务端搜索（见文件头）。
    );
  }

  final List<AuthorDto> users;
  final List<PostDto> posts;
  final List<CommunitySummary> communities;

  bool get isEmpty => users.isEmpty && posts.isEmpty && communities.isEmpty;
  int get total => users.length + posts.length + communities.length;

  int countOf(SearchCategory category) => switch (category) {
    SearchCategory.users => users.length,
    SearchCategory.posts => posts.length,
    SearchCategory.communities => communities.length,
  };
}
