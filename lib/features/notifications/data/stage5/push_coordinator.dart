import 'dart:async';
import 'push_contract.dart';

/// Navigation callback must resolve the opaque event ID via authenticated API,
/// check current account/conversation permission, then use existing chat route.
final class PushCoordinator {
  final PushPlatformPort platform;
  final PushRegistrationPort registry;
  final PrivateLocalNotifications local;
  final PushEventDedupStore dedup;
  final Future<void> Function(String eventId) openAuthorizedEvent;
  final bool serverContractVerified;
  final _subscriptions = <StreamSubscription<dynamic>>[];
  final _errors = StreamController<String>.broadcast();
  Future<void> _tail = Future.value();
  String? _binding, _installation;
  int _epoch = 0;
  bool _registered = false;
  PushCoordinator({
    required this.platform,
    required this.registry,
    required this.local,
    required this.dedup,
    required this.openAuthorizedEvent,
    this.serverContractVerified = false,
  });
  Stream<String> get errors => _errors.stream;
  Future<void> _serial(Future<void> Function() f) {
    final next = _tail.then((_) => f());
    _tail = next.then<void>((_) {}, onError: (Object _, StackTrace __) {});
    return next;
  }

  void _schedule(Future<void> Function() f) {
    unawaited(
      _serial(f).catchError((Object _, StackTrace __) {
        if (!_errors.isClosed) _errors.add('PUSH_OPERATION_FAILED');
      }),
    );
  }

  Future<void> start({
    required String accountBinding,
    required String installationId,
  }) {
    if (_binding != null) {
      return Future.error(StateError('PUSH_ALREADY_STARTED'));
    }
    final requestEpoch = ++_epoch;
    return _serial(() async {
      if (requestEpoch != _epoch) return;
      if (_binding != null) throw StateError('PUSH_ALREADY_STARTED');
      if (!serverContractVerified) {
        throw StateError('PUSH_REGISTRATION_SERVER_UNAVAILABLE');
      }
      if (accountBinding.isEmpty || installationId.isEmpty) {
        throw StateError('PUSH_BINDING_INVALID');
      }
      if (!await platform.requestPermission() || requestEpoch != _epoch) return;
      final epoch = requestEpoch;
      _binding = accountBinding;
      _installation = installationId;
      try {
        final token = await platform.credential();
        if (token == null || token.value.isEmpty) {
          throw StateError('PUSH_CREDENTIAL_UNAVAILABLE');
        }
        // Mark attempt first: a timeout might have committed registration server-side.
        _registered = true;
        await registry.upsert(
          installationId: installationId,
          credential: token,
        );
        _subscriptions.add(
          platform.refreshes.listen(
            (value) => _schedule(() async {
              if (epoch != _epoch || _binding != accountBinding) return;
              await registry.upsert(
                installationId: installationId,
                credential: value,
              );
            }),
          ),
        );
        _subscriptions.add(
          platform.received.listen(
            (h) => _schedule(() => _handle(h, epoch, false)),
          ),
        );
        _subscriptions.add(
          platform.opened.listen(
            (h) => _schedule(() => _handle(h, epoch, true)),
          ),
        );
        _subscriptions.add(
          local.opened.listen((h) => _schedule(() => _handle(h, epoch, true))),
        );
        final initial = await platform.initialOpen();
        if (initial != null) await _handle(initial, epoch, true);
      } catch (_) {
        try {
          await _stop();
        } catch (_) {}
        throw StateError('PUSH_START_FAILED');
      }
    });
  }

  Future<void> handleLocalInitialOpen(PrivatePushHint hint) =>
      _serial(() => _handle(hint, _epoch, true));
  Future<void> _handle(PrivatePushHint hint, int epoch, bool open) async {
    if (epoch != _epoch || _binding != hint.accountBinding) return;
    if (!await dedup.claim(
      hint.accountBinding,
      hint.eventId,
      open ? 'open' : 'display',
    )) {
      return;
    }
    if (epoch != _epoch || _binding != hint.accountBinding) return;
    if (open) {
      await openAuthorizedEvent(hint.eventId);
    } else {
      await local.show(hint);
    }
  }

  Future<void> _stop() async {
    ++_epoch;
    final installation = _installation, registered = _registered;
    _binding = null;
    _installation = null;
    _registered = false;
    for (final s in _subscriptions) {
      await s.cancel();
    }
    _subscriptions.clear();
    bool failed = false;
    if (registered && installation != null) {
      try {
        await registry.unregister(installationId: installation);
      } catch (_) {
        failed = true;
      }
    }
    try {
      await platform.stop();
    } catch (_) {
      failed = true;
    }
    try {
      await local.clear();
    } catch (_) {
      failed = true;
    }
    if (failed) throw StateError('PUSH_UNBIND_OR_CLEANUP_FAILED');
  }

  /// Call before revoking login credentials. Server TTL/revocation is mandatory
  /// if the device goes offline; local access/routing is invalidated immediately.
  Future<void> stop() {
    ++_epoch;
    return _serial(_stop);
  }

  Future<void> dispose() async {
    try {
      await stop();
    } finally {
      await _errors.close();
    }
  }
}
