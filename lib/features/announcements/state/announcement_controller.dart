import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/announcement_repository.dart';

/// 已读公告 version 存储（旧版 localStorage nova-ann-seen，本机级不分账号）。
/// 生产实现 DriftAnnouncementSeenStore（persistence_providers 注入），内存实现供测试。
abstract interface class AnnouncementSeenStore {
  Future<String> read();
  Future<void> write(String version);
}

class InMemoryAnnouncementSeenStore implements AnnouncementSeenStore {
  String _seen = '';
  @override
  Future<String> read() async => _seen;
  @override
  Future<void> write(String version) async => _seen = version;
}

/// 公告状态层：version 没看过才提示，确认后记本机同一条不再弹。
class AnnouncementController extends ChangeNotifier {
  AnnouncementController({
    required AnnouncementRepository repository,
    required AnnouncementSeenStore seenStore,
  })  : _repository = repository,
        _seenStore = seenStore;
  final AnnouncementRepository _repository;
  final AnnouncementSeenStore _seenStore;

  Announcement? _pending;
  bool _busy = false;
  bool _disposed = false;

  Announcement? get pending => _pending;
  bool get busy => _busy;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  Future<void> check() async {
    if (_busy) return;
    _busy = true;
    try {
      final announcement = await _repository.fetchCurrent();
      if (announcement == null) {
        _pending = null;
        return;
      }
      final seen = await _seenStore.read();
      _pending = announcement.version == seen ? null : announcement;
    } finally {
      _busy = false;
      _notify();
    }
  }

  Future<void> acknowledge() async {
    final pending = _pending;
    if (pending == null) return;
    await _seenStore.write(pending.version);
    _pending = null;
    _notify();
  }
}

final announcementSeenStoreProvider = Provider<AnnouncementSeenStore>(
  (ref) => InMemoryAnnouncementSeenStore(),
);

final announcementControllerProvider =
    ChangeNotifierProvider<AnnouncementController>((ref) {
  return AnnouncementController(
    repository: ref.watch(announcementRepositoryProvider),
    seenStore: ref.watch(announcementSeenStoreProvider),
  );
});
