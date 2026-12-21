import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'data/auth_repository.dart';
import '../../core/storage/token_store.dart';

enum SessionPhase { checking, signedOut, signedIn, unavailable, preview }

class SessionSnapshot {
  const SessionSnapshot(this.phase, {this.user, this.message});
  final SessionPhase phase;
  final Map<String, dynamic>? user;
  final String? message;
}

const shellPreview =
    !kReleaseMode && bool.fromEnvironment('VEXO_SHELL_PREVIEW');

// Production closes account-scoped streams and unbinds push before revocation.
final beforeLogoutProvider = Provider<Future<void> Function()?>((_) => null);

final sessionProvider = NotifierProvider<SessionController, SessionSnapshot>(
  SessionController.new,
);

class SessionController extends Notifier<SessionSnapshot> {
  String? _bearer;
  bool _busy = false;

  String? get bearer => _bearer;

  @override
  SessionSnapshot build() => const SessionSnapshot(
    shellPreview ? SessionPhase.preview : SessionPhase.checking,
  );

  AuthRepository get _auth => ref.read(authRepositoryProvider);
  TokenStore get _store => ref.read(tokenStoreProvider);

  Future<void> restore() async {
    if (shellPreview || _busy) return;
    _busy = true;
    state = const SessionSnapshot(SessionPhase.checking);
    try {
      final token = await _store.read();
      if (token == null || token.isEmpty) {
        _bearer = null;
        state = const SessionSnapshot(SessionPhase.signedOut);
        return;
      }
      final reply = await _auth.me(token);
      if (reply.status == 401) {
        await _store.clear();
        _bearer = null;
        state = const SessionSnapshot(SessionPhase.signedOut, message: '登录已过期');
      } else if (reply.ok && reply.json['user'] is Map) {
        _bearer = token;
        state = SessionSnapshot(
          SessionPhase.signedIn,
          user: Map<String, dynamic>.unmodifiable(reply.json['user'] as Map),
        );
      } else {
        _bearer = null;
        state = const SessionSnapshot(
          SessionPhase.unavailable,
          message: '账号状态未确认',
        );
      }
    } catch (_) {
      _bearer = null;
      state = const SessionSnapshot(
        SessionPhase.unavailable,
        message: '账号状态未确认',
      );
    } finally {
      _busy = false;
    }
  }

  Future<void> login(String account, String password) async {
    if (_busy || shellPreview || state.phase == SessionPhase.signedIn) return;
    if (account.trim().isEmpty || password.isEmpty) {
      state = const SessionSnapshot(
        SessionPhase.signedOut,
        message: '请输入账号和密码',
      );
      return;
    }
    _busy = true;
    state = const SessionSnapshot(SessionPhase.checking);
    try {
      final reply = await _auth.login(account, password);
      final token = reply.json['token'];
      final user = reply.json['user'];
      if (reply.ok && token is String && token.isNotEmpty && user is Map) {
        await _store.write(token);
        _bearer = token;
        state = SessionSnapshot(
          SessionPhase.signedIn,
          user: Map<String, dynamic>.unmodifiable(user),
        );
      } else {
        state = const SessionSnapshot(SessionPhase.signedOut, message: '登录失败');
      }
    } catch (_) {
      state = const SessionSnapshot(SessionPhase.signedOut, message: '登录未完成');
    } finally {
      _busy = false;
    }
  }

  Future<void> logout() async {
    if (_busy || shellPreview) return;
    _busy = true;
    var cleaned = true;
    try {
      await ref.read(beforeLogoutProvider)?.call();
    } catch (_) {
      cleaned =
          false; // Offline unregistration must not prevent credential removal.
    }
    final token = _bearer;
    _bearer = null;
    state = const SessionSnapshot(SessionPhase.checking);
    try {
      await _store.clear();
    } catch (_) {
      state = const SessionSnapshot(
        SessionPhase.unavailable,
        message: '本机凭据清除失败',
      );
      _busy = false;
      return;
    }
    bool revoked = token == null;
    try {
      if (token != null) {
        final reply = await _auth.logout(token);
        revoked = reply.ok;
      }
    } catch (_) {
      // Local logout already completed; server revocation not confirmed.
    } finally {
      _busy = false;
      state = SessionSnapshot(
        SessionPhase.signedOut,
        message: !cleaned
            ? '本机已退出，设备解绑或账号清理未确认'
            : revoked
            ? null
            : '本机已退出，服务器退出状态未确认',
      );
    }
  }
}
