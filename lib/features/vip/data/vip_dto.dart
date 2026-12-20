import 'package:flutter/foundation.dart';

import '../../profile/data/profile_dto.dart';

/// VIP DTO（阶段6）。字段照 13_vip.js 实读的键：
/// catalog.plans.{basic,vip}.{name,tagline,prices[{period,label}],
/// purchase{enabled,label,reason},priceNote}、catalog.pay.methods[{id,name,enabled}]、
/// catalog.entitlements[{key,title,description,status,kind,unit,basic,vip,onExpire}]、
/// catalog.expiry{rule,dataPolicy}、alwaysFree、neverSold、testToggle{enabled}；
/// me.vip{state,active,since,until,daysLeft,expiredAt,source}、
/// me.entitlements{key:{enabled,value}}；
/// order{id,code,status,amountLabel,method,methodName,qrUrl,instructions,
/// methodNote,rejectReason}。
/// TODO 商店支付/真实渠道字段未证实，不编造；test-toggle 不移植。

enum PayOrderStatus {
  pending,
  awaitingReview,
  paid,
  rejected,
  expired,
  refunded,
  unknown;

  static PayOrderStatus parse(String? raw) => switch (raw) {
        'pending' => PayOrderStatus.pending,
        'awaiting_review' => PayOrderStatus.awaitingReview,
        'paid' => PayOrderStatus.paid,
        'rejected' => PayOrderStatus.rejected,
        'expired' => PayOrderStatus.expired,
        'refunded' => PayOrderStatus.refunded,
        _ => PayOrderStatus.unknown,
      };

  String get label => switch (this) {
        PayOrderStatus.pending => '待付款',
        PayOrderStatus.awaitingReview => '等待管理员核对',
        PayOrderStatus.paid => '已开通',
        PayOrderStatus.rejected => '已拒绝',
        PayOrderStatus.expired => '已过期',
        PayOrderStatus.refunded => '已退款',
        PayOrderStatus.unknown => '状态未确认',
      };

  bool get isTerminal => switch (this) {
        PayOrderStatus.paid ||
        PayOrderStatus.rejected ||
        PayOrderStatus.expired ||
        PayOrderStatus.refunded =>
          true,
        _ => false,
      };

  bool get canSubmitPaid => this == PayOrderStatus.pending;

  /// 订单状态机：权威结果以服务器为准，本地只校验迁移合法性，
  /// 非法迁移（如 pending 直接 paid 跳过核对）视为数据异常不采信展示态。
  bool canTransitionTo(PayOrderStatus next) {
    if (next == this || next == PayOrderStatus.unknown) return true;
    return switch (this) {
      PayOrderStatus.pending => next == PayOrderStatus.awaitingReview ||
          next == PayOrderStatus.expired ||
          next == PayOrderStatus.rejected,
      PayOrderStatus.awaitingReview => next == PayOrderStatus.paid ||
          next == PayOrderStatus.rejected ||
          next == PayOrderStatus.expired,
      PayOrderStatus.paid => next == PayOrderStatus.refunded,
      _ => false,
    };
  }
}

@immutable
class VipPrice {
  const VipPrice({required this.period, required this.label});
  final String period;
  final String label;
  factory VipPrice.fromJson(Map<String, dynamic> json) => VipPrice(
        period: profileStrOrNull(json['period']) ?? '',
        label: profileStrOrNull(json['label']) ?? '',
      );
}

@immutable
class PayMethod {
  const PayMethod({required this.id, required this.name, this.enabled = true});
  final String id;
  final String name;
  final bool enabled;
  factory PayMethod.fromJson(Map<String, dynamic> json) => PayMethod(
        id: profileStrOrNull(json['id']) ?? '',
        name: profileStrOrNull(json['name']) ?? '',
        enabled: json['enabled'] != false,
      );
}

@immutable
class VipEntitlementDef {
  const VipEntitlementDef({
    required this.key,
    this.title = '',
    this.description = '',
    this.status = '',
    this.kind = '',
    this.unit,
    this.basicValue,
    this.vipValue,
    this.onExpire = '',
  });
  final String key;
  final String title;
  final String description;
  final String status;
  final String kind;
  final String? unit;
  final Object? basicValue;
  final Object? vipValue;
  final String onExpire;
  bool get live => status == 'live';
  factory VipEntitlementDef.fromJson(Map<String, dynamic> json) =>
      VipEntitlementDef(
        key: profileStrOrNull(json['key']) ?? '',
        title: profileStrOrNull(json['title']) ?? '',
        description: profileStrOrNull(json['description']) ?? '',
        status: profileStrOrNull(json['status']) ?? '',
        kind: profileStrOrNull(json['kind']) ?? '',
        unit: profileStrOrNull(json['unit']),
        basicValue: json['basic'],
        vipValue: json['vip'],
        onExpire: profileStrOrNull(json['onExpire']) ?? '',
      );
}

@immutable
class VipCatalog {
  const VipCatalog({
    this.basicName = 'Basic',
    this.basicTagline = '',
    this.vipName = 'VEXO VIP',
    this.vipTagline = '',
    this.prices = const [],
    this.purchaseEnabled = false,
    this.purchaseLabel,
    this.purchaseReason = '',
    this.priceNote = '',
    this.methods = const [],
    this.entitlements = const [],
    this.expiryRule = '',
    this.expiryDataPolicy = '',
    this.alwaysFree = const [],
    this.neverSold = const [],
    this.testToggleEnabled = false,
  });
  final String basicName;
  final String basicTagline;
  final String vipName;
  final String vipTagline;
  final List<VipPrice> prices;
  final bool purchaseEnabled;
  final String? purchaseLabel;
  final String purchaseReason;
  final String priceNote;
  final List<PayMethod> methods;
  final List<VipEntitlementDef> entitlements;
  final String expiryRule;
  final String expiryDataPolicy;
  final List<String> alwaysFree;
  final List<String> neverSold;

  /// 仅解析展示用；原生版不移植 test-toggle（规格铁律）。
  final bool testToggleEnabled;

  List<PayMethod> get enabledMethods =>
      methods.where((m) => m.enabled && m.id.isNotEmpty).toList();

  factory VipCatalog.fromJson(Map<String, dynamic> json) {
    Map<String, dynamic> mapOf(Object? v) =>
        v is Map ? Map<String, dynamic>.from(v) : const {};
    final plans = mapOf(json['plans']);
    final basic = mapOf(plans['basic']);
    final vip = mapOf(plans['vip']);
    final purchase = mapOf(vip['purchase']);
    final pay = mapOf(json['pay']);
    final expiry = mapOf(json['expiry']);
    List<T> listOf<T>(Object? v, T Function(Map<String, dynamic>) f) =>
        v is List
            ? [
                for (final e in v)
                  if (e is Map) f(Map<String, dynamic>.from(e)),
              ]
            : const [];
    List<String> strs(Object? v) =>
        v is List ? [for (final e in v) if (e is String) e] : const [];
    return VipCatalog(
      basicName: profileStrOrNull(basic['name']) ?? 'Basic',
      basicTagline: profileStrOrNull(basic['tagline']) ?? '',
      vipName: profileStrOrNull(vip['name']) ?? 'VEXO VIP',
      vipTagline: profileStrOrNull(vip['tagline']) ?? '',
      prices: listOf(vip['prices'], VipPrice.fromJson),
      purchaseEnabled: purchase['enabled'] == true,
      purchaseLabel: profileStrOrNull(purchase['label']),
      purchaseReason: profileStrOrNull(purchase['reason']) ?? '',
      priceNote: profileStrOrNull(vip['priceNote']) ?? '',
      methods: listOf(pay['methods'], PayMethod.fromJson),
      entitlements: listOf(json['entitlements'], VipEntitlementDef.fromJson),
      expiryRule: profileStrOrNull(expiry['rule']) ?? '',
      expiryDataPolicy: profileStrOrNull(expiry['dataPolicy']) ?? '',
      alwaysFree: strs(json['alwaysFree']),
      neverSold: strs(json['neverSold']),
      testToggleEnabled: mapOf(json['testToggle'])['enabled'] == true,
    );
  }
}

@immutable
class VipEntitlementState {
  const VipEntitlementState({this.enabled = false, this.value});
  final bool enabled;
  final Object? value;
}

@immutable
class VipMe {
  const VipMe({
    this.state = 'none',
    this.active = false,
    this.since,
    this.until,
    this.daysLeft,
    this.expiredAt,
    this.source,
    this.entitlements = const {},
  });
  final String state;
  final bool active;
  final int? since;
  final int? until;
  final int? daysLeft;
  final int? expiredAt;
  final String? source;
  final Map<String, VipEntitlementState> entitlements;

  /// flag 权益只看服务器 /api/vip/me，客户端不能自己打开（13_vip.js vipFlag）。
  bool flag(String key) =>
      active && (entitlements[key]?.enabled ?? false);

  factory VipMe.fromJson(Map<String, dynamic> json) {
    final vip = json['vip'] is Map
        ? Map<String, dynamic>.from(json['vip'] as Map)
        : const <String, dynamic>{};
    final ents = <String, VipEntitlementState>{};
    final rawEnts = json['entitlements'];
    if (rawEnts is Map) {
      rawEnts.forEach((k, v) {
        if (v is Map) {
          ents[k.toString()] = VipEntitlementState(
            enabled: v['enabled'] == true,
            value: v['value'],
          );
        }
      });
    }
    return VipMe(
      state: profileStrOrNull(vip['state']) ?? 'none',
      active: vip['active'] == true,
      since: profileIntOrNull(vip['since']),
      until: profileIntOrNull(vip['until']),
      daysLeft: profileIntOrNull(vip['daysLeft']),
      expiredAt: profileIntOrNull(vip['expiredAt']),
      source: profileStrOrNull(vip['source']),
      entitlements: Map.unmodifiable(ents),
    );
  }
}

@immutable
class PayOrder {
  const PayOrder({
    required this.id,
    this.code = '',
    this.status = PayOrderStatus.unknown,
    this.amountLabel = '',
    this.method,
    this.methodName,
    this.qrUrl,
    this.instructions,
    this.methodNote,
    this.rejectReason,
    this.period,
  });
  final String id;
  final String code;
  final PayOrderStatus status;
  final String amountLabel;
  final String? method;
  final String? methodName;
  final String? qrUrl;
  final String? instructions;
  final String? methodNote;
  final String? rejectReason;
  final String? period;

  factory PayOrder.fromJson(Map<String, dynamic> json) => PayOrder(
        id: profileIdString(json['id']),
        code: profileStrOrNull(json['code']) ?? '',
        status: PayOrderStatus.parse(profileStrOrNull(json['status'])),
        amountLabel: profileStrOrNull(json['amountLabel']) ?? '',
        method: profileStrOrNull(json['method']),
        methodName: profileStrOrNull(json['methodName']),
        qrUrl: profileStrOrNull(json['qrUrl']),
        instructions: profileStrOrNull(json['instructions']),
        methodNote: profileStrOrNull(json['methodNote']),
        rejectReason: profileStrOrNull(json['rejectReason']),
        period: profileStrOrNull(json['period']),
      );
}

/// 付款截图校验（13_vip.js vipPaidGo：JPG/PNG/WebP，≤5MB）。
String? validateReceipt({required String mime, required int bytes}) {
  if (bytes > 5 * 1024 * 1024) return '截图不能超过 5 MB';
  if (!RegExp(r'^image/(jpeg|jpg|png|webp)$', caseSensitive: false)
      .hasMatch(mime)) {
    return '截图只接受 JPG、PNG 或 WebP';
  }
  return null;
}
