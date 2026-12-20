import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/safety_dto.dart';
import '../data/safety_repository.dart';

/// 安全状态（阶段3）：隐私、会话设备、举报/申诉提交。
///
/// - 按账号隔离：provider 随当前账号切换重建；
/// - 隐私修改乐观更新、失败回滚（旧版失败回拉，这里回滚快照等价）；
/// - 会话撤销服务器确认后单条移除，当前设备不可撤销；
/// - 举报/申诉防重复提交（旧版 apBusy 语义），举报不带私聊明文；
/// - 改密/注销/导出只做数据层调用，退出登录与密钥清理归上层。
class SafetyController extends ChangeNotifier {
  SafetyController({
    required this.accountId,
    required SafetyRepository repository,
  }) : _repository = repository;

  final String accountId;
  final SafetyRepository _repository;

  PrivacySettings? _privacy;
  List<SessionDto> _sessions = const [];
  bool _loading = false;
  bool _submitting = false;
  String? _error;
  bool _disposed = false;

  PrivacySettings? get privacy => _privacy;
  List<SessionDto> get sessions => _sessions;
  bool get loading => _loading;
  bool get submitting => _submitting;
  String? get error => _error;
  int get otherSessionCount => _sessions.where((s) => !s.current).length;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  Future<bool> loadPrivacy() async {
    _loading = true;
    _notify();
    try {
      _privacy = await _repository.fetchPrivacy();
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

  /// 乐观更新隐私；服务器回包覆盖，失败回滚快照。
  Future<bool> updatePrivacy(PrivacySettings next) async {
    final snapshot = _privacy;
    _privacy = next;
    _notify();
    try {
      _privacy = await _repository.updatePrivacy(next);
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _privacy = snapshot;
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<bool> loadSessions() async {
    _loading = true;
    _notify();
    try {
      _sessions = await _repository.fetchSessions();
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

  Future<bool> revokeSession(String sessionId) async {
    final target = _sessions.where((s) => s.id == sessionId).firstOrNull;
    if (target == null || target.current) return false;
    try {
      await _repository.revokeSession(sessionId);
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
    _sessions = List.unmodifiable(_sessions.where((s) => s.id != sessionId));
    _error = null;
    _notify();
    return true;
  }

  Future<bool> revokeOtherSessions() async {
    try {
      await _repository.revokeOtherSessions();
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
    _sessions = List.unmodifiable(_sessions.where((s) => s.current));
    _error = null;
    _notify();
    return true;
  }

  Future<bool> submitReport(ReportInput input) async {
    if (_submitting) return false;
    _submitting = true;
    _notify();
    try {
      await _repository.submitReport(input);
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _submitting = false;
      _notify();
    }
  }

  Future<bool> submitAppeal(AppealInput input) async {
    if (_submitting || !input.bodyValid) return false;
    _submitting = true;
    _notify();
    try {
      await _repository.submitAppeal(input);
      _error = null;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _submitting = false;
      _notify();
    }
  }

  Future<bool> changePassword(String oldPassword, String newPassword) async {
    if (!isValidPassword(newPassword)) {
      _error = 'PASSWORD_INVALID';
      _notify();
      return false;
    }
    try {
      await _repository.changePassword(oldPassword, newPassword);
      _error = null;
      _notify();
      // 旧版改密后其他设备退出，回拉会话列表校准。
      await loadSessions();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  /// 注销账号。成功后上层必须清本地凭据/加密密钥并退出登录。
  Future<bool> deleteAccount(String password) async {
    if (password.isEmpty) return false;
    try {
      await _repository.deleteAccount(password);
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  /// 导出数据（原始 map；解密与落盘归上层，TODO 阶段5）。
  Future<Map<String, dynamic>?> exportData() async {
    try {
      final data = await _repository.exportData();
      _error = null;
      _notify();
      return data;
    } catch (e) {
      _error = e.toString();
      _notify();
      return null;
    }
  }
}

final safetyControllerProvider = ChangeNotifierProvider<SafetyController>((
  ref,
) {
  final accountId = ref.watch(currentAccountIdProvider);
  return SafetyController(
    accountId: accountId,
    repository: ref.watch(safetyRepositoryProvider),
  );
});
