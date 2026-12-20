import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/saved_dto.dart';
import '../data/saved_repository.dart';

/// 收藏列表状态（阶段3）。
///
/// - 按账号隔离：provider 随当前账号切换重建；
/// - 分页：服务器 cursor 未证实（旧版一次取全），默认本地分页
///   （pageSize 条一页，loadMore 只扩可见窗口不发请求）；
///   服务器若回 nextCursor，loadMore 改走 cursor 拉下一页追加；
/// - 取消收藏乐观单条移除 + count 同步，失败回滚到原位置
///   （其余条目顺序不变，点击不回顶部）；
/// - 帖子收藏状态同步回 PostEntities（savedByMe/bookmarkCount），
///   与 post_actions.toggleSaved 同一份实体，不双写打架。
class SavedController extends ChangeNotifier {
  SavedController({
    required this.accountId,
    required SavedRepository repository,
    PostEntities? postEntities,
    this.pageSize = 20,
  }) : _repository = repository,
       _postEntities = postEntities;

  final String accountId;
  final SavedRepository _repository;
  final PostEntities? _postEntities;
  final int pageSize;

  List<SavedItem> _items = const [];
  int? _count;
  int? _limit;
  String? _plan;
  String? _nextCursor;
  int _visibleCount = 0;
  bool _loading = false;
  String? _error;
  bool _disposed = false;

  List<SavedItem> get items => _items;
  List<SavedItem> get visibleItems =>
      _items.take(_visibleCount).toList(growable: false);
  int get count => _count ?? _items.length;
  int? get limit => _limit;
  String? get plan => _plan;
  bool get loading => _loading;
  String? get error => _error;
  bool get atLimit => _limit != null && count >= _limit!;
  bool get hasMore => _visibleCount < _items.length || _nextCursor != null;

  bool isSaved(String kind, String target) =>
      _items.any((i) => i.kind == kind && i.target == target);

  Set<String> get savedPostIds => {
    for (final i in _items)
      if (i.isPost) i.target,
  };

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  void _syncPostEntity(String postId, bool saved, int? bookmarkCount) {
    _postEntities?.patch(
      postId,
      (p) => p.copyWith(
        savedByMe: saved,
        bookmarkCount: bookmarkCount ?? p.bookmarkCount,
      ),
    );
  }

  Future<bool> load() async {
    _loading = true;
    _notify();
    try {
      final result = await _repository.fetchSaved();
      _items = result.items;
      _count = result.count;
      _limit = result.limit;
      _plan = result.plan;
      _nextCursor = result.nextCursor;
      _visibleCount = pageSize.clamp(0, _items.length);
      _error = null;
      for (final id in savedPostIds) {
        _syncPostEntity(id, true, null);
      }
      return true;
    } catch (e) {
      // 失败保留已有列表。
      _error = e.toString();
      return false;
    } finally {
      _loading = false;
      _notify();
    }
  }

  /// 下一页：本地还有未显示条目先扩窗口；本地显示完且服务器给了
  /// cursor 才发请求追加（去重按 id）。
  Future<bool> loadMore() async {
    if (_visibleCount < _items.length) {
      _visibleCount = (_visibleCount + pageSize).clamp(0, _items.length);
      _notify();
      return true;
    }
    final cursor = _nextCursor;
    if (cursor == null) return false;
    _loading = true;
    _notify();
    try {
      final result = await _repository.fetchSaved(cursor: cursor);
      final seen = {for (final i in _items) i.id};
      _items = List.unmodifiable([
        ..._items,
        for (final i in result.items)
          if (!seen.contains(i.id)) i,
      ]);
      _count = result.count ?? _count;
      _limit = result.limit ?? _limit;
      _plan = result.plan ?? _plan;
      _nextCursor = result.nextCursor;
      _visibleCount = (_visibleCount + pageSize).clamp(0, _items.length);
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

  /// 新增收藏（服务器确认后插到头部；已存在不重复插入）。
  Future<bool> save({
    required String kind,
    required String target,
    String title = '',
    String excerpt = '',
  }) async {
    if (isSaved(kind, target)) return true;
    try {
      final result = await _repository.save(
        kind: kind,
        target: target,
        title: title,
        excerpt: excerpt,
      );
      if (!result.existed && result.item != null) {
        _items = List.unmodifiable([result.item!, ..._items]);
        _visibleCount = (_visibleCount + 1).clamp(0, _items.length);
      }
      _count = result.count ?? _count;
      _limit = result.limit ?? _limit;
      if (kind == 'post') _syncPostEntity(target, true, result.bookmarkCount);
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  /// 取消收藏：乐观移除单条，失败回滚原位置与计数。
  Future<bool> unsave(SavedItem item) async {
    final index = _items.indexWhere((i) => i.id == item.id);
    if (index < 0) return false;
    final itemsSnapshot = _items;
    final countSnapshot = _count;
    final visibleSnapshot = _visibleCount;
    _items = List.unmodifiable([
      for (final i in _items)
        if (i.id != item.id) i,
    ]);
    if (_count != null) _count = (_count! - 1).clamp(0, 1 << 31);
    _visibleCount = _visibleCount.clamp(0, _items.length);
    if (item.isPost) _syncPostEntity(item.target, false, null);
    _notify();
    try {
      final result = await _repository.unsave(id: item.id);
      _count = result.count ?? _count;
      if (item.isPost && result.bookmarkCount != null) {
        _syncPostEntity(item.target, false, result.bookmarkCount);
      }
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _items = itemsSnapshot;
      _count = countSnapshot;
      _visibleCount = visibleSnapshot;
      if (item.isPost) _syncPostEntity(item.target, true, null);
      _error = e.toString();
      _notify();
      return false;
    }
  }
}

final savedControllerProvider = ChangeNotifierProvider<SavedController>((ref) {
  final accountId = ref.watch(currentAccountIdProvider);
  return SavedController(
    accountId: accountId,
    repository: ref.watch(savedRepositoryProvider),
    postEntities: ref.watch(postEntitiesProvider),
  );
});
