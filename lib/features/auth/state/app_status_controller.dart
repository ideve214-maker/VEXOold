import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../data/auth_extension_dto.dart';
import '../data/auth_extension_repository.dart';

/// 应用状态/维护状态层（阶段1b）：缓存最近一次 app/status 与 health，
/// 刷新失败保留旧值（旧版 refreshAppStatus 失败返回旧 S.maint 同语义）。
class AppStatusController extends ChangeNotifier {
  AppStatusController({required AuthExtensionRepository repository})
      : _repository = repository;
  final AuthExtensionRepository _repository;

  AppStatus? _status;
  HealthStatus? _health;
  bool _loading = false;
  bool _disposed = false;

  AppStatus? get status => _status;
  HealthStatus? get health => _health;
  bool get loading => _loading;
  bool get maintenance => _status?.maintenance ?? false;
  bool get registrationOpen => _status?.registrationOpen ?? true;
  String get maintenanceMessage =>
      _status?.maintenanceMessage ?? '系统维护中，请稍后再试';

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  Future<void> refresh() async {
    if (_loading) return;
    _loading = true;
    _notify();
    try {
      final results = await Future.wait<Object?>([
        _repository.fetchAppStatus(),
        _repository.fetchHealth(),
      ]);
      final status = results[0] as AppStatus?;
      if (status != null) _status = status;
      _health = results[1] as HealthStatus;
    } finally {
      _loading = false;
      _notify();
    }
  }

  StartupOutcome decide({
    required bool hasToken,
    int? meStatus,
    String? maintenanceErrorCode,
    String? currentVersion,
  }) {
    final force = (_status?.forceUpdate ?? false) ||
        (currentVersion != null &&
            belowMinVersion(currentVersion, _status?.minVersion));
    return decideStartup(
      hasToken: hasToken,
      healthStatus: _health == null ? null : (_health!.reachable ? 200 : 0),
      appStatus: _status == null
          ? null
          : AppStatus(
              registrationOpen: _status!.registrationOpen,
              maintenance: _status!.maintenance,
              maintenanceMessage: _status!.maintenanceMessage,
              testEmails: _status!.testEmails,
              forceUpdate: force,
              minVersion: _status!.minVersion,
              latestVersion: _status!.latestVersion,
            ),
      meStatus: meStatus,
      maintenanceErrorCode: maintenanceErrorCode,
    );
  }
}

final appStatusControllerProvider =
    ChangeNotifierProvider<AppStatusController>(
  (ref) => AppStatusController(
    repository: ref.watch(authExtensionRepositoryProvider),
  ),
);
