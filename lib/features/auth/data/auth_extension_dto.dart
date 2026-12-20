import 'package:flutter/foundation.dart';

/// 阶段1b：注册校验、应用状态与启动决策（纯逻辑，无 UI）。
/// 校验规则照旧源码 12_auth.js authgo 实读：
/// 用户名 ^[\p{L}\p{N}_]{3,20}$、邮箱 ^[^\s@]+@[^\s@]+\.[^\s@]{2,}$、
/// 密码 8–128 位且含字母和数字、两次一致、必须同意协议。
/// 邮箱域名白名单 emailDomainCheck 在旧客户端未定义（服务器共用模块），
/// 本地不编造白名单；服务器回 error.suggest 时透出建议邮箱。

enum RegisterFieldError {
  username,
  email,
  password,
  passwordMismatch,
  agreement,
  registrationClosed,
}

@immutable
class RegisterInput {
  const RegisterInput({
    required this.username,
    required this.email,
    required this.password,
    required this.passwordAgain,
    required this.agreed,
  });
  final String username;
  final String email;
  final String password;
  final String passwordAgain;
  final bool agreed;

  String get trimmedUsername => username.trim();
  String get trimmedEmail => email.trim();
}

@immutable
class RegisterValidation {
  const RegisterValidation.ok() : error = null, message = null;
  const RegisterValidation.fail(this.error, this.message);
  final RegisterFieldError? error;
  final String? message;
  bool get ok => error == null;
}

RegisterValidation validateRegistration(
  RegisterInput input, {
  bool registrationOpen = true,
}) {
  if (!registrationOpen) {
    return const RegisterValidation.fail(
      RegisterFieldError.registrationClosed,
      '暂不开放注册',
    );
  }
  if (!RegExp(r'^[\p{L}\p{N}_]{3,20}$', unicode: true)
      .hasMatch(input.trimmedUsername)) {
    return const RegisterValidation.fail(
      RegisterFieldError.username,
      '用户名需 3–20 位，仅限文字、数字、下划线',
    );
  }
  if (!RegExp(r'^[^\s@]+@[^\s@]+\.[^\s@]{2,}$')
      .hasMatch(input.trimmedEmail)) {
    return const RegisterValidation.fail(
      RegisterFieldError.email,
      '邮箱格式不正确',
    );
  }
  final p = input.password;
  if (!(p.length >= 8 &&
      p.length <= 128 &&
      RegExp(r'[A-Za-z]').hasMatch(p) &&
      RegExp(r'\d').hasMatch(p))) {
    return const RegisterValidation.fail(
      RegisterFieldError.password,
      '密码需 8–128 位，且同时包含字母和数字',
    );
  }
  if (p != input.passwordAgain) {
    return const RegisterValidation.fail(
      RegisterFieldError.passwordMismatch,
      '两次输入的密码不一致',
    );
  }
  if (!input.agreed) {
    return const RegisterValidation.fail(
      RegisterFieldError.agreement,
      '请先阅读并同意《用户协议》和《隐私政策》',
    );
  }
  return const RegisterValidation.ok();
}

/// GET /api/app/status（12_auth.js refreshAppStatus 实读字段）。
/// TODO 强制更新字段名未在旧源码出现（minVersion/forceUpdate 为候选），
/// 待脱敏样本定型；解析不到即视为不强制，不编造。
@immutable
class AppStatus {
  const AppStatus({
    this.registrationOpen = true,
    this.maintenance = false,
    this.maintenanceMessage = '系统维护中，请稍后再试',
    this.testEmails = false,
    this.forceUpdate = false,
    this.minVersion,
    this.latestVersion,
  });
  final bool registrationOpen;
  final bool maintenance;
  final String maintenanceMessage;
  final bool testEmails;
  final bool forceUpdate;
  final String? minVersion;
  final String? latestVersion;

  factory AppStatus.fromJson(Map<String, dynamic> json) {
    final flags = json['flags'] is Map
        ? Map<String, dynamic>.from(json['flags'] as Map)
        : const <String, dynamic>{};
    bool pickBool(String key) => json[key] == true || flags[key] == true;
    String? pickStr(String key) {
      final v = json[key] ?? flags[key];
      return v is String && v.isNotEmpty ? v : null;
    }

    return AppStatus(
      registrationOpen: json['registrationOpen'] != false,
      maintenance: pickBool('maintenance'),
      maintenanceMessage:
          pickStr('maintenanceMessage') ?? '系统维护中，请稍后再试',
      testEmails: json['testEmails'] == true,
      forceUpdate: pickBool('forceUpdate'),
      minVersion: pickStr('minVersion'),
      latestVersion: pickStr('latestVersion'),
    );
  }
}

/// GET /api/health（features.postSharePage 为已证实字段，其余保留原始 map）。
@immutable
class HealthStatus {
  const HealthStatus({required this.reachable, this.raw = const {}});
  final bool reachable;
  final Map<String, dynamic> raw;
  bool get postSharePage {
    final f = raw['features'];
    return f is Map && f['postSharePage'] == true;
  }
}

enum StartupDecision {
  /// 正常进入（已登录或去登录页）。
  normal,

  /// 维护中：可浏览，写操作由服务器 503 拒绝（旧版 r10 语义）。
  maintenanceBrowseOnly,

  /// 强制更新：阻断进入。
  forceUpdate,

  /// 离线/服务器不可达：停留重试，不丢 token、不进演示数据。
  offlineRetry,

  /// 无 token：去登录/注册。
  signedOut,

  /// /api/me 401：登录过期，允许清 token。
  sessionExpired,

  /// 403/503/超时等：账号状态未确认，保留 token 稍后重试。
  unavailableKeepToken,
}

@immutable
class StartupOutcome {
  const StartupOutcome(this.decision, {this.message});
  final StartupDecision decision;
  final String? message;

  /// 只有 sessionExpired 允许清本机 token；其余一律保留。
  bool get mayClearToken => decision == StartupDecision.sessionExpired;
  bool get writesBlocked =>
      decision == StartupDecision.maintenanceBrowseOnly ||
      decision == StartupDecision.forceUpdate ||
      decision == StartupDecision.offlineRetry;
}

/// 启动决策纯逻辑。入参为各请求的结果状态码（0=网络失败，null=未请求）。
/// 顺序：强制更新 > 维护 > 离线 > 会话判定。
StartupOutcome decideStartup({
  required bool hasToken,
  int? healthStatus,
  AppStatus? appStatus,
  int? appStatusCode,
  int? meStatus,
  String? maintenanceErrorCode,
}) {
  if (appStatus?.forceUpdate ?? false) {
    return const StartupOutcome(
      StartupDecision.forceUpdate,
      message: '当前版本需要更新后继续使用',
    );
  }
  final maintenance = (appStatus?.maintenance ?? false) ||
      (appStatusCode == 503 && maintenanceErrorCode == 'MAINTENANCE') ||
      (meStatus == 503 && maintenanceErrorCode == 'MAINTENANCE');
  if (maintenance) {
    return StartupOutcome(
      StartupDecision.maintenanceBrowseOnly,
      message: appStatus?.maintenanceMessage ?? '系统维护中，请稍后再试',
    );
  }
  final healthDown = healthStatus != null && healthStatus != 200;
  if (healthDown && appStatus == null && meStatus == null) {
    return const StartupOutcome(
      StartupDecision.offlineRetry,
      message: '连不上服务器，请检查网络后重试',
    );
  }
  if (!hasToken) return const StartupOutcome(StartupDecision.signedOut);
  if (meStatus == null) {
    return const StartupOutcome(
      StartupDecision.unavailableKeepToken,
      message: '账号状态未确认',
    );
  }
  if (meStatus == 200) return const StartupOutcome(StartupDecision.normal);
  if (meStatus == 401) {
    return const StartupOutcome(
      StartupDecision.sessionExpired,
      message: '登录已过期',
    );
  }
  // 403 / 503 / 0（网络）/ 其他：不丢 token。
  return const StartupOutcome(
    StartupDecision.unavailableKeepToken,
    message: '账号状态未确认',
  );
}

/// 版本号比较（x.y.z 数值段）；解析失败返回 null，不误判强制更新。
int? compareVersions(String a, String b) {
  List<int>? parse(String v) {
    final parts = v.split('+').first.split('.');
    final out = <int>[];
    for (final p in parts) {
      final n = int.tryParse(p);
      if (n == null) return null;
      out.add(n);
    }
    return out;
  }

  final pa = parse(a);
  final pb = parse(b);
  if (pa == null || pb == null) return null;
  for (var i = 0; i < 3; i++) {
    final x = i < pa.length ? pa[i] : 0;
    final y = i < pb.length ? pb[i] : 0;
    if (x != y) return x.compareTo(y);
  }
  return 0;
}

bool belowMinVersion(String current, String? minVersion) {
  if (minVersion == null) return false;
  final c = compareVersions(current, minVersion);
  return c != null && c < 0;
}
