import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../auth/session.dart';
import '../data/post_dto.dart';

/// 按账号、ID 归一化的帖子实体仓库（规格 5.2）。
///
/// 首页/详情/转帖内嵌共用同一份实体；单条 patch 只通知该 id 的监听者，
/// 列表只存 id 顺序、顺序不因 patch 改变——这是「点击不回顶部」的地基。
/// 并行契约：byId / upsert / patch / remove / addIdListener 不要改名。
class PostEntities extends ChangeNotifier {
  PostEntities(this.accountId);

  final String accountId;
  final Map<String, PostDto> _byId = {};
  final Map<String, Set<VoidCallback>> _idListeners = {};

  PostDto? byId(String id) => _byId[id];
  bool contains(String id) => _byId.containsKey(id);
  int get length => _byId.length;
  Iterable<PostDto> get all => _byId.values;

  void addIdListener(String id, VoidCallback listener) {
    (_idListeners[id] ??= {}).add(listener);
  }

  void removeIdListener(String id, VoidCallback listener) {
    _idListeners[id]?.remove(listener);
  }

  void _notifyId(String id) {
    final listeners = _idListeners[id];
    if (listeners != null) {
      for (final l in List.of(listeners)) {
        l();
      }
    }
    notifyListeners();
  }

  /// 写入/更新一条；转帖内嵌原帖一并入库。内容无变化时不通知。
  /// 本地状态 savedByMe 不被服务器回包冲掉（回包不带该字段）。
  void upsert(PostDto post) {
    if (post.id.isEmpty) return;
    final embedded = post.repostOf?.embedded;
    if (embedded != null) upsert(embedded);
    final existing = _byId[post.id];
    final merged = existing != null && existing.savedByMe && !post.savedByMe
        ? post.copyWith(savedByMe: true)
        : post;
    if (existing == merged) return;
    _byId[post.id] = merged;
    _notifyId(post.id);
  }

  void upsertAll(Iterable<PostDto> posts) {
    for (final p in posts) {
      upsert(p);
    }
  }

  /// 单条 patch：只重建目标卡。实体不存在或结果无变化时返回 false。
  bool patch(String id, PostDto Function(PostDto current) update) {
    final current = _byId[id];
    if (current == null) return false;
    final next = update(current);
    if (next == current) return false;
    _byId[id] = next;
    _notifyId(id);
    return true;
  }

  bool remove(String id) {
    if (_byId.remove(id) == null) return false;
    _notifyId(id);
    return true;
  }

  void clear() {
    if (_byId.isEmpty) return;
    final ids = _byId.keys.toList();
    _byId.clear();
    for (final id in ids) {
      final listeners = _idListeners[id];
      if (listeners != null) {
        for (final l in List.of(listeners)) {
          l();
        }
      }
    }
    notifyListeners();
  }
}

/// 每账号一份实体仓库，换号不串数据；切回原账号恢复原实体。
class PostEntitiesRegistry {
  final Map<String, PostEntities> _byAccount = {};

  PostEntities forAccount(String accountId) =>
      _byAccount.putIfAbsent(accountId, () => PostEntities(accountId));

  void dropAccount(String accountId) {
    _byAccount.remove(accountId)?.dispose();
  }
}

final postEntitiesRegistryProvider = Provider<PostEntitiesRegistry>(
  (ref) => PostEntitiesRegistry(),
);

/// 当前账号 id（字符串化）；未登录为 'signed-out'，预览为 'preview'。
final currentAccountIdProvider = Provider<String>((ref) {
  final session = ref.watch(sessionProvider);
  final id = session.user?['id'];
  if (id != null) return id.toString();
  return session.phase == SessionPhase.preview ? 'preview' : 'signed-out';
});

final postEntitiesProvider = ChangeNotifierProvider<PostEntities>((ref) {
  final registry = ref.watch(postEntitiesRegistryProvider);
  final accountId = ref.watch(currentAccountIdProvider);
  return registry.forAccount(accountId);
});
