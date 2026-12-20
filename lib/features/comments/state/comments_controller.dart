import 'package:flutter/foundation.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_binding.dart';
import '../data/comment_dto.dart';
import '../data/comments_repository.dart';

class CommentsController extends ChangeNotifier {
  CommentsController({
    required this.binding,
    required this.postId,
    CommentsRepository? repository,
  }) : repository = repository ?? CommentsRepository(binding.api);
  final CdBinding binding;
  final String postId;
  final CommentsRepository repository;
  List<CommentDto> comments = [];
  String draft = '';
  CommentDto? replyTo;
  bool loading = false,
      sending = false,
      loaded = false,
      deletedPost = false,
      _disposed = false;
  String? error;
  int _generation = 0;
  final expanded = <String>{};
  final _busy = <String>{};
  bool get active => !_disposed && binding.api.active;
  void _emit() {
    if (active) notifyListeners();
  }

  void setDraft(String text) {
    if (!sending) {
      draft = text;
      _emit();
    }
  }

  void reply(CommentDto? comment) {
    if (!sending) {
      replyTo = comment;
      _emit();
    }
  }

  void toggle(String root) {
    if (!expanded.add(root)) expanded.remove(root);
    _emit();
  }

  void _count(int? count) {
    if (count != null && active) {
      binding.patchPost(postId, {'commentCount': count});
    }
  }

  Future<void> load() async {
    if (!active) return;
    final generation = ++_generation;
    loading = true;
    error = null;
    _emit();
    try {
      final data = await repository.load(postId);
      if (!active || generation != _generation) return;
      if (data.comments.any((c) => c.postId != postId)) {
        throw const FormatException('comment.postId');
      }
      comments = data.comments;
      loaded = true;
      _count(data.commentCount);
    } on CdFailure catch (e) {
      if (active && generation == _generation) {
        if (e.status == 404) {
          deletedPost = true;
          comments = [];
          binding.removeFromFeed?.call(postId);
        }
        error = e.status == 404 ? '帖子不存在' : '评论加载失败';
      }
    } catch (_) {
      if (active && generation == _generation) error = '评论加载失败';
    } finally {
      if (active && generation == _generation) {
        loading = false;
        _emit();
      }
    }
  }

  String rootFor(CommentDto c) {
    final byId = {for (final item in comments) item.id: item};
    var cursor = c;
    final seen = <String>{};
    while (cursor.parentId != null &&
        seen.add(cursor.id) &&
        byId.containsKey(cursor.parentId)) {
      cursor = byId[cursor.parentId]!;
    }
    return cursor.id;
  }

  void _put(CommentDto c) {
    final i = comments.indexWhere((x) => x.id == c.id);
    if (i < 0) {
      comments = [...comments, c];
    } else {
      comments = [...comments]..[i] = c;
    }
  }

  Future<bool> publish() async {
    final text = draft.trim();
    final parent = replyTo;
    if (!active ||
        sending ||
        deletedPost ||
        text.isEmpty ||
        text.runes.length > 280) {
      return false;
    }
    sending = true;
    error = null;
    _generation++;
    loading = false;
    _emit();
    try {
      final result = await repository.publish(
        postId,
        text,
        parentId: parent?.id,
      );
      if (!active) return false;
      if (result.comment.postId != postId) {
        throw const FormatException('comment.postId');
      }
      _generation++;
      loading = false;
      _put(result.comment);
      _count(result.count);
      if (parent != null) expanded.add(rootFor(parent));
      draft = '';
      replyTo = null;
      return true;
    } catch (_) {
      if (active) error = '评论发布失败';
      return false;
    } finally {
      if (active) {
        sending = false;
        _emit();
      }
    }
  }

  Future<void> like(CommentDto comment) async {
    if (!active || comment.deleted || !_busy.add(comment.id)) return;
    try {
      final item = await repository.like(comment.id);
      if (!active) return;
      if (item.id != comment.id || item.postId != postId) {
        throw const FormatException('comment');
      }
      _generation++;
      loading = false;
      _put(item);
    } catch (_) {
      if (active) error = '评论点赞失败';
    } finally {
      _busy.remove(comment.id);
      _emit();
    }
  }

  Future<void> delete(CommentDto comment) async {
    if (!active ||
        comment.authorId != binding.accountId ||
        !_busy.add(comment.id)) {
      return;
    }
    try {
      await repository.delete(comment.id);
      if (active) await load();
    } catch (_) {
      if (active) error = '评论删除失败';
    } finally {
      _busy.remove(comment.id);
      _emit();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    _generation++;
    super.dispose();
  }
}
