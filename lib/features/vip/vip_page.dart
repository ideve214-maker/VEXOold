import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../chat/chat_widgets.dart';
import '../profile/profile_widgets.dart';
import 'data/vip_dto.dart';
import 'state/vip_controller.dart';

/// VIP 会员：状态、套餐、收款方式、订单列表与状态。
/// 截图付款上传未接入时显示事实文本，不假装能传（TODO 媒体选择）。
/// 订单状态以服务器为准，不乐观改；点击操作不回顶部（单条 patch）。
class VipPage extends ConsumerStatefulWidget {
  const VipPage({super.key});

  @override
  ConsumerState<VipPage> createState() => _VipPageState();
}

class _VipPageState extends ConsumerState<VipPage> {
  String? _period;
  String? _method;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
      ref.read(vipControllerProvider).load();
    });
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(vipControllerProvider);
    final catalog = controller.catalog;
    final me = controller.me;
    _period ??= catalog?.prices.firstOrNull?.period;
    _method ??= catalog?.enabledMethods.firstOrNull?.id;
    return Scaffold(
      appBar: AppBar(title: const Text('会员')),
      body: PreviewGuard(
        child: WideContent(
          child: RefreshIndicator(
            onRefresh: controller.load,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: [
                _StatusCard(me: me, catalog: catalog),
                const SizedBox(height: 16),
                if (controller.error != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Text(
                      controller.error!,
                      style: const TextStyle(color: VexoColors.danger),
                    ),
                  ),
                if (catalog == null)
                  StateMessage(
                    text: controller.busy ? '加载中' : '套餐未加载',
                    onRetry: controller.busy ? null : controller.load,
                  )
                else ...[
                  Text(
                    catalog.vipName,
                    style: const TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (catalog.vipTagline.isNotEmpty)
                    Text(
                      catalog.vipTagline,
                      style: const TextStyle(color: VexoColors.secondary),
                    ),
                  const SizedBox(height: 12),
                  RadioGroup<String>(
                    groupValue: _period,
                    onChanged: (v) => setState(() => _period = v),
                    child: Column(
                      children: [
                        for (final price in catalog.prices)
                          RadioListTile<String>(
                            value: price.period,
                            title: Text(price.label),
                            contentPadding: EdgeInsets.zero,
                          ),
                      ],
                    ),
                  ),
                  if (catalog.priceNote.isNotEmpty)
                    Text(
                      catalog.priceNote,
                      style: const TextStyle(
                        fontSize: 12,
                        color: VexoColors.tertiary,
                      ),
                    ),
                  const SizedBox(height: 12),
                  const Text(
                    '收款方式',
                    style: TextStyle(fontWeight: FontWeight.w600),
                  ),
                  RadioGroup<String>(
                    groupValue: _method,
                    onChanged: (v) => setState(() => _method = v),
                    child: Column(
                      children: [
                        for (final method in catalog.enabledMethods)
                          RadioListTile<String>(
                            value: method.id,
                            title: Text(method.name),
                            contentPadding: EdgeInsets.zero,
                          ),
                      ],
                    ),
                  ),
                  if (catalog.enabledMethods.isEmpty)
                    const Text(
                      '当前没有可用的收款方式',
                      style: TextStyle(color: VexoColors.secondary),
                    ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed:
                        !catalog.purchaseEnabled ||
                            _period == null ||
                            _method == null ||
                            controller.busy
                        ? null
                        : () => controller.createOrder(
                            period: _period!,
                            method: _method!,
                          ),
                    child: Text(
                      catalog.purchaseEnabled
                          ? '创建订单'
                          : (catalog.purchaseLabel ?? '暂未开放'),
                    ),
                  ),
                  if (!catalog.purchaseEnabled &&
                      catalog.purchaseReason.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        catalog.purchaseReason,
                        style: const TextStyle(
                          fontSize: 12,
                          color: VexoColors.tertiary,
                        ),
                      ),
                    ),
                  if (catalog.entitlements.isNotEmpty) ...[
                    const SizedBox(height: 20),
                    const Text(
                      '权益',
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    for (final e in catalog.entitlements)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: Text(e.title.isEmpty ? e.key : e.title),
                        subtitle: e.description.isEmpty
                            ? null
                            : Text(e.description),
                      ),
                  ],
                ],
                const SizedBox(height: 20),
                const Text(
                  '订单',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                ),
                if (controller.orders.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 16),
                    child: Text(
                      '暂无订单',
                      style: TextStyle(color: VexoColors.secondary),
                    ),
                  ),
                for (final order in controller.orders)
                  _OrderTile(
                    key: ValueKey(order.id),
                    order: order,
                    busy: controller.busy,
                    onSubmitPaid: () {
                      controller.selectOrder(order);
                      controller.submitPaid();
                    },
                    onRefresh: () => controller.refreshOrder(order.id),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _StatusCard extends StatelessWidget {
  const _StatusCard({required this.me, required this.catalog});

  final VipMe? me;
  final VipCatalog? catalog;

  @override
  Widget build(BuildContext context) {
    final active = me?.active ?? false;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: VexoColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: active ? VexoColors.vip : VexoColors.line),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.workspace_premium,
                color: active ? VexoColors.vip : VexoColors.tertiary,
              ),
              const SizedBox(width: 8),
              Text(
                active ? (catalog?.vipName ?? 'VEXO VIP') : '未开通会员',
                style: const TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
          if (active && me?.until != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                '到期 ${formatChatTime(me!.until)}'
                '${me!.daysLeft != null ? ' · 剩余 ${me!.daysLeft} 天' : ''}',
                style: const TextStyle(color: VexoColors.secondary),
              ),
            ),
          if (!active && me?.expiredAt != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                '已于 ${formatChatTime(me!.expiredAt)} 到期',
                style: const TextStyle(color: VexoColors.secondary),
              ),
            ),
        ],
      ),
    );
  }
}

class _OrderTile extends StatelessWidget {
  const _OrderTile({
    super.key,
    required this.order,
    required this.busy,
    required this.onSubmitPaid,
    required this.onRefresh,
  });

  final PayOrder order;
  final bool busy;
  final VoidCallback onSubmitPaid;
  final VoidCallback onRefresh;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(top: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: VexoColors.surface,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  order.code.isEmpty ? '订单 ${order.id}' : order.code,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
              Text(
                order.status.label,
                style: TextStyle(
                  color: order.status == PayOrderStatus.paid
                      ? VexoColors.success
                      : VexoColors.warning,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            [
              if (order.amountLabel.isNotEmpty) order.amountLabel,
              if (order.methodName != null) order.methodName!,
              if (order.period != null) order.period!,
            ].join(' · '),
            style: const TextStyle(color: VexoColors.secondary, fontSize: 13),
          ),
          if (order.instructions != null && order.instructions!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                order.instructions!,
                style: const TextStyle(
                  color: VexoColors.secondary,
                  fontSize: 13,
                ),
              ),
            ),
          if (order.rejectReason != null && order.rejectReason!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                '拒绝原因：${order.rejectReason}',
                style: const TextStyle(color: VexoColors.danger, fontSize: 13),
              ),
            ),
          if (order.status.canSubmitPaid) ...[
            const SizedBox(height: 8),
            const Text(
              '付款截图上传未接入，可先提交已付款等待核对',
              style: TextStyle(fontSize: 12, color: VexoColors.tertiary),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                FilledButton(
                  onPressed: busy ? null : onSubmitPaid,
                  child: const Text('我已付款'),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: busy ? null : onRefresh,
                  child: const Text('刷新状态'),
                ),
              ],
            ),
          ] else if (!order.status.isTerminal)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: OutlinedButton(
                onPressed: busy ? null : onRefresh,
                child: const Text('刷新状态'),
              ),
            ),
        ],
      ),
    );
  }
}
