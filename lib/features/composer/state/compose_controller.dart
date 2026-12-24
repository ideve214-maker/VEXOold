import 'dart:io';
import 'dart:math';
import 'package:flutter/foundation.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_binding.dart';
import '../../feed/data/post_dto.dart';
import '../data/compose_draft_store.dart';

const audienceLabels = {
  'public': '公开',
  'followers': '仅粉丝',
  'friends': '仅好友',
  'self': '仅自己',
};
const moods = [
  '开心',
  '兴奋',
  '幸福',
  '感恩',
  '放松',
  '思考',
  '想旅行',
  '在工作',
  '想吃饭',
  '运动中',
  '难过',
  '疲惫',
];

class ComposeController extends ChangeNotifier {
  ComposeController({
    required this.binding,
    required this.store,
    this.quoteOf,
    this.story = false,
  });
  final CdBinding binding;
  final ComposeDraftStore store;
  final String? quoteOf;
  final bool story;
  ComposeDraft draft = ComposeDraft();
  bool busy = false, initialized = false, _disposed = false, accepted = false;
  String? error;
  int progress = 0;
  bool get ordinary => quoteOf == null && !story;
  int get limit => story ? 200 : binding.postLimit;
  int get maxAttachments => story ? 1 : 9;
  bool get valid =>
      !busy &&
      !accepted &&
      draft.text.trim().runes.length <= limit &&
      (draft.text.trim().isNotEmpty ||
          (!ordinary && quoteOf != null && _directRepost) ||
          draft.attachments.isNotEmpty ||
          draft.poll != null ||
          draft.activity != null);
  bool _directRepost = false;
  void _emit() {
    if (!_disposed) notifyListeners();
  }

  Future<void> restore() async {
    if (ordinary) {
      try {
        draft = await store.read();
        accepted = draft.accepted;
        if (accepted) error = "发布已确认，响应数据异常";
      } catch (_) {
        error = '草稿读取失败';
      }
    }
    if (_disposed) return;
    initialized = true;
    _emit();
  }

  Future<void> _save() async {
    if (ordinary) {
      try {
        await store.write(draft);
      } catch (_) {
        error = '草稿保存失败';
        _emit();
      }
    }
  }

  void setText(String value) {
    if (busy || accepted) return;
    draft.text = value;
    _emit();
    _save();
  }

  void setAudience(String value) {
    if (busy || !audienceLabels.containsKey(value)) return;
    draft.aud = value;
    _emit();
    _save();
  }

  void setMood(String value) {
    if (busy || (!moods.contains(value) && value.isNotEmpty)) return;
    draft.mood = value;
    _emit();
    _save();
  }

  void setLocation(String value) {
    if (busy) return;
    draft.loc = String.fromCharCodes(value.trim().runes.take(80));
    _emit();
    _save();
    store.rememberLocation(draft.loc).catchError((_) {});
  }

  void toggleTag(Object id) {
    if (busy) return;
    final index = draft.tags.indexWhere((v) => v.toString() == id.toString());
    if (index < 0) {
      draft.tags.add(id);
    } else {
      draft.tags.removeAt(index);
    }
    _emit();
    _save();
  }

  void setPoll(Map<String, dynamic>? poll) {
    if (busy || !ordinary) return;
    draft.poll = poll;
    if (poll != null) draft.activity = null;
    _emit();
    _save();
  }

  void setActivity(Map<String, dynamic>? activity) {
    if (busy || !ordinary) return;
    draft.activity = activity;
    if (activity != null) draft.poll = null;
    _emit();
    _save();
  }

  Future<void> add(File file, String name, String kind) async {
    if (busy || draft.attachments.length >= maxAttachments || quoteOf != null) {
      return;
    }
    try {
      final a = await store.import(file, name: name, kind: kind);
      if (_disposed || busy || draft.attachments.length >= maxAttachments) {
        await store.removeAttachment(a);
        return;
      }
      draft.attachments.add(a);
      await _save();
      _emit();
    } catch (_) {
      error = '附件读取失败';
      _emit();
    }
  }

  Future<void> removeAt(int index) async {
    if (busy || index < 0 || index >= draft.attachments.length) return;
    final a = draft.attachments.removeAt(index);
    _emit();
    await _save();
    await store.removeAttachment(a);
  }

  void move(int index, int direction) {
    final next = index + direction;
    if (busy ||
        index < 0 ||
        index >= draft.attachments.length ||
        next < 0 ||
        next >= draft.attachments.length) {
      return;
    }
    final a = draft.attachments.removeAt(index);
    draft.attachments.insert(next, a);
    _emit();
    _save();
  }

  String _newClientId() {
    final r = Random.secure();
    return 'c${DateTime.now().millisecondsSinceEpoch}-${List.generate(6, (_) => r.nextInt(36).toRadixString(36)).join()}';
  }

  Future<void> discardConfirmed() async {
    if (!accepted || busy) return;
    try {
      await store.clear();
      draft = ComposeDraft();
      accepted = false;
      error = null;
      _emit();
    } catch (_) {
      error = "草稿删除失败";
      _emit();
    }
  }

  Future<PostDto?> publish({bool directRepost = false}) async {
    _directRepost = directRepost;
    if (!valid || !binding.api.active) return null;
    busy = true;
    error = null;
    progress = 0;
    _emit();
    draft.clientId ??= _newClientId();
    await _save();
    try {
      final text = draft.text.trim();
      final check = directRepost
          ? (binding.postOf(quoteOf!)?.text ?? '')
          : text;
      if (check.isNotEmpty) {
        (await binding.api.json(
          'POST',
          '/api/content/check',
          body: {'scope': 'post', 'text': check},
        )).requireOk();
      }
      final media = <Json>[];
      for (final a in draft.attachments) {
        final md =
            store.uploaded(a) ??
            await binding.media.uploadFile(File(a.path), name: a.name);
        a.uploadedId = md.id;
        a.uploadedKind = md.kind;
        media.add(md.toWire());
        progress++;
        await _save();
        _emit();
      }
      final tags = draft.tags
          .map((id) => num.tryParse(id.toString()))
          .whereType<num>()
          .where((id) => id != 0)
          .toList();
      final body = <String, dynamic>{
        'text': text,
        'clientId': draft.clientId,
        'audience': story || quoteOf != null ? 'public' : draft.aud,
        if (story)
          'mood': '__nova_story__'
        else if (draft.mood.isNotEmpty)
          'mood': draft.mood,
        if (story) 'kind': 'story',
        if (quoteOf == null && !story && draft.loc.isNotEmpty)
          'location': draft.loc,
        if (quoteOf == null && !story && tags.isNotEmpty) 'tagged': tags,
        if (media.isNotEmpty) 'media': media,
        if (ordinary && draft.poll != null) 'poll': draft.poll,
        if (ordinary && draft.activity != null) 'activity': draft.activity,
        if (quoteOf != null) 'repostOf': quoteOf,
      };
      CdReply reply;
      try {
        reply = await binding.api.json('POST', '/api/posts', body: body);
      } on CdFailure catch (failure) {
        if (failure.status == 200) {
          accepted = true;
          draft.accepted = true;
        }
        rethrow;
      }
      final data = reply.requireOk();
      accepted =
          true; // If the shape is malformed, never publish it a second time.
      draft.accepted = true;
      await _save();
      if (!binding.api.active) throw const CdFailure(0, '会话已变更');
      final post = binding.decodePost(object(data['post'], 'post'));
      binding.adoptPost(post);
      binding.onPublished?.call(post);
      if (ordinary) {
        await store.clear();
      } else {
        for (final a in draft.attachments) {
          await store.removeAttachment(a);
        }
      }
      draft = ComposeDraft();
      return post;
    } catch (_) {
      error = accepted ? '发布已确认，响应数据异常' : '发布失败，草稿已保留';
      await _save();
      return null;
    } finally {
      busy = false;
      _emit();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
