import 'dart:async';
import 'dart:typed_data';
import 'package:client/core/cd/cd_api.dart';
import 'package:client/core/cd/cd_binding.dart';
import 'package:client/core/cd/cd_real_binding.dart';
import 'package:client/core/media/media_repository.dart';
import 'package:dio/dio.dart' show CancelToken;
import 'package:client/features/feed/data/feed_response.dart';
import 'package:client/features/feed/data/post_dto.dart';
import 'package:client/features/feed/data/post_repository.dart';
import 'package:client/features/feed/state/feed_controller.dart';
import 'package:client/features/feed/state/post_actions.dart';
import 'package:client/features/feed/state/post_entities.dart';

typedef MockHandler =
    FutureOr<CdReply> Function(
      String method,
      String path,
      Map<String, Object?> query,
      Json? body,
    );

class MockCdApi implements CdApi {
  MockCdApi(this.handler);
  final MockHandler handler;
  final calls =
      <
        ({String method, String path, Map<String, Object?> query, Json? body})
      >[];
  final downloads = <Uri>[];
  final uploads = <({Uint8List bytes, String mime, String name})>[];
  FutureOr<Uint8List> Function(Uri)? downloadHandler;
  FutureOr<CdReply> Function(Uint8List, String, String)? uploadHandler;
  @override
  String accountId = '7';
  @override
  bool active = true;
  @override
  Future<CdReply> json(
    String method,
    String path, {
    Map<String, Object?> query = const {},
    Json? body,
    bool authenticated = true,
  }) async {
    if (!active) throw const CdFailure(0);
    calls.add((
      method: method,
      path: path,
      query: Map.of(query),
      body: body == null ? null : Map.of(body),
    ));
    return await handler(method, path, query, body);
  }

  @override
  Future<CdReply> upload(Uint8List bytes, String mime, String name) async {
    uploads.add((bytes: bytes, mime: mime, name: name));
    return await (uploadHandler?.call(bytes, mime, name) ??
        const CdReply(200, {
          'media': {'id': 'm_1', 'kind': 'image'},
        }));
  }

  @override
  Future<Uint8List> download(Uri uri) async {
    downloads.add(uri);
    return await (downloadHandler?.call(uri) ?? Uint8List.fromList([1, 2, 3]));
  }
}

Json mockPost(String id, {String text = '测试帖子', String author = '7'}) => {
  'id': id,
  'author': {
    'id': author,
    'displayName': '测试用户',
    'username': 'test',
    'avatar': {'letter': '测'},
    'vip': false,
    'badge': '',
    'ai': false,
  },
  'createdAt': 1700000000000,
  'text': text,
  'reactions': [0, 0, 0, 0, 0, 0],
  'myReaction': -1,
  'commentCount': 0,
  'audience': 'public',
  'isPublic': true,
};

/// 合并适配：fixture 改用 A/B 真实 FeedController / PostActions /
/// PostEntities + 假仓储，binding 走与生产相同的 buildCdBinding。
class FakeFeedRepository implements FeedRepository, PostActionRepository {
  final reactionCalls = <(String, int)>[];
  List<PostDto> feedPosts = const [];

  @override
  Future<FeedResponse> fetchFeed(
    FeedSegment segment, {
    String? cursor,
    CancelToken? cancel,
  }) async => FeedResponse(posts: feedPosts);

  @override
  Future<({List<int>? reactions, int? myReaction})> react(
    String postId,
    int index,
  ) async {
    reactionCalls.add((postId, index));
    return (reactions: null, myReaction: null);
  }

  @override
  Future<int?> savePost(PostDto post) async => null;
  @override
  Future<int?> unsavePost(String postId) async => null;
  @override
  Future<void> deletePost(String postId) async {}
  @override
  Future<PostDto?> editPost(String postId, String text) async => null;
  @override
  Future<int?> viewPost(String postId) async => null;
}

class CdTestBinding {
  CdTestBinding(
    this.api, {
    void Function(String)? onUser,
    void Function(String)? onReport,
    void Function(String)? onBoost,
    void Function(String, String, String)? onTranslate,
    void Function()? onSearch,
    void Function()? onNotifications,
    Future<List<Json>> Function()? tagPeople,
  }) {
    binding = buildCdBinding(
      feed: feed,
      actions: actions,
      entities: entities,
      api: api,
      media: MediaRepository(api),
      onPublished: (p) => published.add(p.id.toString()),
      onInterestHidden: (id, reason) => hidden.add('$id:$reason'),
      onUser: onUser,
      onReport: onReport,
      onBoost: onBoost,
      onTranslate: onTranslate,
      onSearch: onSearch,
      onNotifications: onNotifications,
      tagPeople: tagPeople,
    );
  }
  final MockCdApi api;
  final repository = FakeFeedRepository();
  final entities = PostEntities('7');
  late final feed = FeedController(
    repository: repository,
    entities: entities,
    accountId: '7',
  );
  late final actions = PostActions(
    repository: repository,
    entities: entities,
    feedController: feed,
  );
  final published = <String>[], hidden = <String>[];
  late final CdBinding binding;
  void dispose() {
    binding.media.dispose();
    entities.dispose();
    feed.dispose();
  }
}
