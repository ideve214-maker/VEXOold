import 'package:flutter/foundation.dart';

import '../../profile/data/profile_dto.dart';

/// 推广（boost）DTO（阶段6）。字段照 77_boost.js 实读：
/// catalog{enabled,plans[{id,name,priceLabel,impressions,days}],
/// methods[{id,name}]}；order{id,code,status,planName,amountLabel,
/// impressions,delivered,progress,method,methodName,qrUrl,rejectReason}。
/// API清单无取消订单接口：不编造取消路径（见 controller cancelOrder）。

enum BoostOrderStatus {
  pending,
  awaitingReview,
  active,
  done,
  ended,
  rejected,
  expired,
  refunded,
  unknown;

  static BoostOrderStatus parse(String? raw) => switch (raw) {
        'pending' => BoostOrderStatus.pending,
        'awaiting_review' => BoostOrderStatus.awaitingReview,
        'active' => BoostOrderStatus.active,
        'done' => BoostOrderStatus.done,
        'ended' => BoostOrderStatus.ended,
        'rejected' => BoostOrderStatus.rejected,
        'expired' => BoostOrderStatus.expired,
        'refunded' => BoostOrderStatus.refunded,
        _ => BoostOrderStatus.unknown,
      };

  String get label => switch (this) {
        BoostOrderStatus.pending => '待付款',
        BoostOrderStatus.awaitingReview => '等待核对',
        BoostOrderStatus.active => '推流中',
        BoostOrderStatus.done => '已投完',
        BoostOrderStatus.ended => '已结束',
        BoostOrderStatus.rejected => '已拒绝',
        BoostOrderStatus.expired => '已过期',
        BoostOrderStatus.refunded => '已退款',
        BoostOrderStatus.unknown => '状态未确认',
      };

  bool get isOpen =>
      this == BoostOrderStatus.pending ||
      this == BoostOrderStatus.awaitingReview;
  bool get canSubmitPaid => this == BoostOrderStatus.pending;

  bool canTransitionTo(BoostOrderStatus next) {
    if (next == this || next == BoostOrderStatus.unknown) return true;
    return switch (this) {
      BoostOrderStatus.pending => next == BoostOrderStatus.awaitingReview ||
          next == BoostOrderStatus.expired ||
          next == BoostOrderStatus.rejected,
      BoostOrderStatus.awaitingReview => next == BoostOrderStatus.active ||
          next == BoostOrderStatus.rejected ||
          next == BoostOrderStatus.expired,
      BoostOrderStatus.active => next == BoostOrderStatus.done ||
          next == BoostOrderStatus.ended,
      BoostOrderStatus.done || BoostOrderStatus.ended =>
        next == BoostOrderStatus.refunded,
      _ => false,
    };
  }
}

@immutable
class BoostPlan {
  const BoostPlan({
    required this.id,
    this.name = '',
    this.priceLabel = '',
    this.impressions = 0,
    this.days = 0,
  });
  final String id;
  final String name;
  final String priceLabel;
  final int impressions;
  final int days;
  factory BoostPlan.fromJson(Map<String, dynamic> json) => BoostPlan(
        id: profileIdString(json['id']),
        name: profileStrOrNull(json['name']) ?? '',
        priceLabel: profileStrOrNull(json['priceLabel']) ?? '',
        impressions: profileIntOrNull(json['impressions']) ?? 0,
        days: profileIntOrNull(json['days']) ?? 0,
      );
}

@immutable
class BoostMethod {
  const BoostMethod({required this.id, this.name = ''});
  final String id;
  final String name;
  factory BoostMethod.fromJson(Map<String, dynamic> json) => BoostMethod(
        id: profileStrOrNull(json['id']) ?? '',
        name: profileStrOrNull(json['name']) ?? '',
      );
}

@immutable
class BoostCatalog {
  const BoostCatalog({
    this.enabled = false,
    this.plans = const [],
    this.methods = const [],
  });
  final bool enabled;
  final List<BoostPlan> plans;
  final List<BoostMethod> methods;

  /// 旧版默认选第二个套餐、第一个付款方式（77_boost.js boostLoad）。
  String? get defaultPlanId =>
      plans.length > 1 ? plans[1].id : (plans.isEmpty ? null : plans[0].id);
  String? get defaultMethodId => methods.isEmpty ? null : methods[0].id;

  factory BoostCatalog.fromJson(Map<String, dynamic> json) {
    List<T> listOf<T>(Object? v, T Function(Map<String, dynamic>) f) =>
        v is List
            ? [
                for (final e in v)
                  if (e is Map) f(Map<String, dynamic>.from(e)),
              ]
            : const [];
    return BoostCatalog(
      enabled: json['enabled'] == true,
      plans: listOf(json['plans'], BoostPlan.fromJson),
      methods: listOf(json['methods'], BoostMethod.fromJson),
    );
  }
}

@immutable
class BoostOrder {
  const BoostOrder({
    required this.id,
    this.code = '',
    this.status = BoostOrderStatus.unknown,
    this.planName = '',
    this.amountLabel = '',
    this.impressions = 0,
    this.delivered = 0,
    this.progress = 0,
    this.method,
    this.methodName,
    this.qrUrl,
    this.rejectReason,
    this.postId,
  });
  final String id;
  final String code;
  final BoostOrderStatus status;
  final String planName;
  final String amountLabel;
  final int impressions;
  final int delivered;
  final num progress;
  final String? method;
  final String? methodName;
  final String? qrUrl;
  final String? rejectReason;
  final String? postId;

  factory BoostOrder.fromJson(Map<String, dynamic> json) => BoostOrder(
        id: profileIdString(json['id']),
        code: profileStrOrNull(json['code']) ?? '',
        status: BoostOrderStatus.parse(profileStrOrNull(json['status'])),
        planName: profileStrOrNull(json['planName']) ?? '',
        amountLabel: profileStrOrNull(json['amountLabel']) ?? '',
        impressions: profileIntOrNull(json['impressions']) ?? 0,
        delivered: profileIntOrNull(json['delivered']) ?? 0,
        progress: json['progress'] is num ? json['progress'] as num : 0,
        method: profileStrOrNull(json['method']),
        methodName: profileStrOrNull(json['methodName']),
        qrUrl: profileStrOrNull(json['qrUrl']),
        rejectReason: profileStrOrNull(json['rejectReason']),
        postId: json['postId'] == null ? null : profileIdString(json['postId']),
      );
}
