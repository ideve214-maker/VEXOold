import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/search_dto.dart';
import '../data/search_repository.dart';

/// 全局搜索状态（阶段3）。
///
/// - 按账号隔离：provider 随当前账号切换重建；
/// - 空查询清结果不发请求（旧版 loadSearch 语义）；
/// - 代次守卫：连打时旧查询的迟到回包丢弃，只认最新一次；
/// - 失败保留上次结果并记错误，UI 显示错误不闪空；
/// - 结果只含用户/帖子/社区三类，私聊内容不进服务端搜索。
class SearchController extends ChangeNotifier {
  SearchController({
    required this.accountId,
    required SearchRepository repository,
    this.debounce = const Duration(milliseconds: 300),
  }) : _repository = repository;

  final String accountId;
  final SearchRepository _repository;

  /// 输入防抖；测试可传 Duration.zero 直接触发。
  final Duration debounce;

  String _query = '';
  SearchResults? _results;
  bool _loading = false;
  String? _error;
  int _generation = 0;
  Timer? _timer;
  bool _disposed = false;

  String get query => _query;
  SearchResults? get results => _results;
  bool get loading => _loading;
  String? get error => _error;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    super.dispose();
  }

  void clear() {
    _timer?.cancel();
    _generation++;
    _query = '';
    _results = null;
    _loading = false;
    _error = null;
    _notify();
  }

  /// 输入变化入口（防抖后搜索）。同一查询不重复发。
  void onQueryChanged(String raw) {
    final q = raw.trim();
    if (q == _query && (_results != null || q.isEmpty)) return;
    _query = q;
    _timer?.cancel();
    if (q.isEmpty) {
      _generation++;
      _results = null;
      _loading = false;
      _error = null;
      _notify();
      return;
    }
    if (debounce == Duration.zero) {
      unawaited(searchNow(q));
    } else {
      _timer = Timer(debounce, () => unawaited(searchNow(q)));
    }
    _notify();
  }

  Future<bool> searchNow(String raw) async {
    final q = raw.trim();
    _query = q;
    if (q.isEmpty) {
      clear();
      return true;
    }
    final gen = ++_generation;
    _loading = true;
    _notify();
    try {
      final results = await _repository.search(q);
      if (gen != _generation) return false; // 旧查询回包丢弃
      _results = results;
      _error = null;
      return true;
    } catch (e) {
      if (gen != _generation) return false;
      _error = e.toString();
      return false;
    } finally {
      if (gen == _generation) {
        _loading = false;
        _notify();
      }
    }
  }
}

final searchControllerProvider = ChangeNotifierProvider<SearchController>((
  ref,
) {
  final accountId = ref.watch(currentAccountIdProvider);
  return SearchController(
    accountId: accountId,
    repository: ref.watch(searchRepositoryProvider),
  );
});
