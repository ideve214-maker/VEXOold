import '../../../core/cd/cd_api.dart';
import 'comment_dto.dart';

class CommentsRepository {
  CommentsRepository(this.api);
  final CdApi api;
  String _path(String id) => '/api/posts/${Uri.encodeComponent(id)}/comments';
  Future<CommentPageData> load(String id) async =>
      CommentPageData.fromJson((await api.json('GET', _path(id))).requireOk());
  Future<({CommentDto comment, int? count})> publish(
    String id,
    String text, {
    String? parentId,
  }) async {
    final j = (await api.json(
      'POST',
      _path(id),
      body: {'text': text, if (parentId != null) 'parentId': parentId},
    )).requireOk();
    return (
      comment: CommentDto.fromJson(object(j['comment'], 'comment')),
      count: integer(j['commentCount']),
    );
  }

  Future<CommentDto> like(String id) async => CommentDto.fromJson(
    object(
      (await api.json(
        'POST',
        '/api/comments/${Uri.encodeComponent(id)}/like',
        body: {},
      )).requireOk()['comment'],
      'comment',
    ),
  );
  Future<void> delete(String id) async {
    (await api.json(
      'POST',
      '/api/comments/${Uri.encodeComponent(id)}/delete',
      body: {},
    )).requireOk();
  }
}
