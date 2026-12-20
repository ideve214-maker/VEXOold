import '../../../core/cd/cd_api.dart';

class CommentDto {
  CommentDto.fromJson(Json source) : json = Map.unmodifiable(source) {
    if (idOf(json['id']) == null ||
        idOf(json['postId']) == null ||
        json['author'] is! Map) {
      throw const FormatException('comment');
    }
  }
  final Json json;
  String get id => idOf(json['id'])!;
  String get postId => idOf(json['postId'])!;
  String? get parentId {
    final id = idOf(json['parentId']);
    return id == null || id == '0' ? null : id;
  }

  String get rootId => idOf(json['rootId']) ?? id;
  Json get author => object(json['author'], 'author');
  String get authorId => idOf(author['id']) ?? '';
  String get authorName => str(author['displayName']).isNotEmpty
      ? str(author['displayName'])
      : str(author['username']);
  Object? get createdAt => json['createdAt'];
  int get likeCount => integer(json['likeCount']) ?? 0;
  bool get liked => json['liked'] == true;
  bool get deleted => json['deleted'] == true;
  String get text => deleted ? '（已删除）' : str(json['text']);
  int get depth => integer(json['depth']) ?? 0;
  int get replyCount => integer(json['replyCount']) ?? 0;
  String get replyName {
    final reply = json['replyTo'];
    final a = reply is Map ? reply['author'] : null;
    return a is Map ? str(a['displayName'] ?? a['username']) : '';
  }

  String get sourceLabel => str(json['sourceLabel']);
}

class CommentPageData {
  CommentPageData.fromJson(Json j)
    : comments =
          (j['comments'] is List
                  ? (j['comments'] as List)
                  : throw const FormatException('comments'))
              .map((c) => CommentDto.fromJson(object(c, 'comment')))
              .toList(growable: false),
      commentCount = integer(j['commentCount']);
  final List<CommentDto> comments;
  final int? commentCount;
}
