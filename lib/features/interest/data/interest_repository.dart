import '../../../core/cd/cd_api.dart';

const interestCategories = {
  'tech': '科技',
  'game': '游戏',
  'crypto': '币圈',
  'finance': '财经',
  'news': '综合热点',
  'life': '生活',
  'other': '其他',
};

enum InterestReason { post, category, source }

class Interests {
  Interests({
    List<String>? like,
    List<String>? dislike,
    List<String>? hiddenSources,
    this.onboarded = false,
  }) : like = like ?? [],
       dislike = dislike ?? [],
       hiddenSources = hiddenSources ?? [];
  final List<String> like, dislike, hiddenSources;
  final bool onboarded;
  factory Interests.fromJson(Json j) => Interests(
    like: _strings(j['like']),
    dislike: _strings(j['dislike']),
    hiddenSources: _strings(j['hiddenSources']),
    onboarded: j['onboarded'] == true,
  );
  static List<String> _strings(Object? v) =>
      v is List ? v.whereType<String>().toList() : [];
  Json toJson() => {
    'like': like,
    'dislike': dislike,
    'hiddenSources': hiddenSources,
    'onboarded': onboarded,
  };
}

class InterestRepository {
  InterestRepository(this.api);
  final CdApi api;
  bool? supported;
  bool _unsupported(int s) => const {404, 405, 501}.contains(s);
  Future<Interests?> load() async {
    if (supported == false) return null;
    final r = await api.json('GET', '/api/me/interests');
    if (_unsupported(r.status)) {
      supported = false;
      return null;
    }
    final j = r.requireOk();
    supported = true;
    return Interests.fromJson(
      j['interests'] is Map ? object(j['interests'], 'interests') : j,
    );
  }

  Future<Interests?> save(Json body) async {
    if (supported == false) return null;
    final r = await api.json('PUT', '/api/me/interests', body: body);
    if (_unsupported(r.status)) {
      supported = false;
      return null;
    }
    final j = r.requireOk();
    supported = true;
    // Only an actual normalized preferences response can replace local data.
    final raw = j['interests'] is Map ? object(j['interests'], 'interests') : j;
    return raw['like'] is List ? Interests.fromJson(raw) : null;
  }

  Future<Interests?> hide(String postId, InterestReason reason) async {
    if (supported == false) throw const CdFailure(404, '接口未开放');
    final id = int.tryParse(postId);
    final r = await api.json(
      'POST',
      '/api/feed/not-interested',
      body: {'postId': id ?? postId, 'reason': reason.name},
    );
    if (_unsupported(r.status)) {
      supported = false;
      throw const CdFailure(404, '接口未开放');
    }
    final j = r.requireOk();
    return j['interests'] is Map
        ? Interests.fromJson(object(j['interests'], 'interests'))
        : null;
  }
}
