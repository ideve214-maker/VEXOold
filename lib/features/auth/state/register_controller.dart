import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/storage/token_store.dart';
import '../data/auth_extension_dto.dart';
import '../data/auth_extension_repository.dart';
import '../session.dart';

/// 注册状态层（阶段1b）。不改 session.dart 现有接口：
/// 注册成功先把 token 写 TokenStore，再回调 onSessionPersisted
/// （provider 接 SessionController.restore，由 /api/me 确认登录态）。
class RegisterController extends ChangeNotifier {
  RegisterController({
    required AuthExtensionRepository repository,
    required TokenStore tokenStore,
    Future<void> Function()? onSessionPersisted,
    bool Function()? registrationOpen,
  })  : _repository = repository,
        _tokenStore = tokenStore,
        _onSessionPersisted = onSessionPersisted,
        _registrationOpen = registrationOpen;

  final AuthExtensionRepository _repository;
  final TokenStore _tokenStore;
  final Future<void> Function()? _onSessionPersisted;
  final bool Function()? _registrationOpen;

  bool _busy = false;
  String? _error;
  String? _suggestEmail;
  RegisterFieldError? _fieldError;
  bool _disposed = false;

  bool get busy => _busy;
  String? get error => _error;
  String? get suggestEmail => _suggestEmail;
  RegisterFieldError? get fieldError => _fieldError;

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  Future<bool> register(RegisterInput input) async {
    if (_busy) return false;
    final validation = validateRegistration(
      input,
      registrationOpen: _registrationOpen?.call() ?? true,
    );
    if (!validation.ok) {
      _error = validation.message;
      _fieldError = validation.error;
      _suggestEmail = null;
      _notify();
      return false;
    }
    _busy = true;
    _error = null;
    _fieldError = null;
    _suggestEmail = null;
    _notify();
    try {
      final result = await _repository.register(input);
      if (!result.ok) {
        _error = result.message ?? '注册失败';
        _suggestEmail = result.suggest;
        return false;
      }
      await _tokenStore.write(result.token!);
      await _onSessionPersisted?.call();
      return true;
    } catch (_) {
      _error = '注册未完成';
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }
}

final registerControllerProvider =
    ChangeNotifierProvider<RegisterController>((ref) {
  return RegisterController(
    repository: ref.watch(authExtensionRepositoryProvider),
    tokenStore: ref.watch(tokenStoreProvider),
    onSessionPersisted: () => ref.read(sessionProvider.notifier).restore(),
  );
});
