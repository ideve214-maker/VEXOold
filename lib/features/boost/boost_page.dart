import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../chat/chat_widgets.dart';
import '../profile/profile_widgets.dart';
import 'data/boost_dto.dart';
import 'state/boost_controller.dart';

/// 帖子推广：套餐、收款方式、订单状态与投放进度。
/// 订单状态以服务器为准；取消接口未证实，页面不提供取消入口。
class BoostPage extends ConsumerStatefulWidget {
  const BoostPage({super.key, this.postId});

  final String? postId;

  @override
  ConsumerState<BoostPage> createState() => _BoostPageState();
}

class _BoostPageState extends ConsumerState<BoostPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
      final postId = widget.postId;
      if (postId != null && postId.isNotEmpty) {
        ref.read(boostControllerProvider).load(postId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(boostControllerProvider);
    final catalog = controller.catalog;
    final postId = widget.postId;
    return Scaffold(
      appBar: AppBar(title: Text(tr('帖子推广'))),
      body: PreviewGuard(
        child: WideContent(
          child: postId == null || postId.isEmpty
              ? const StateMessage(text: '未指定帖子')
              : ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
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
                        onRetry: controller.busy
                            ? null
                            : () => controller.load(postId),
                      )
                    else ...[
                      Text(tr('套餐'),
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      RadioGroup<String>(
                        groupValue: controller.selectedPlanId,
                        onChanged: (v) {
                          if (v != null) controller.selectPlan(v);
                        },
                        child: Column(
                          children: [
                            for (final plan in catalog.plans)
                              RadioListTile<String>(
                                value: plan.id,
                                title: Text(
                                  plan.name.isEmpty ? plan.id : plan.name,
                                ),
                                subtitle: Text(
                                  [
                                    if (plan.priceLabel.isNotEmpty)
                                      plan.priceLabel,
                                    if (plan.impressions > 0)
                                      trf('{0} 次曝光', [plan.impressions]),
                                    if (plan.days > 0) trf('{0} 天', [plan.days]),
                                  ].join(' · '),
                                ),
                                contentPadding: EdgeInsets.zero,
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      Text(tr('收款方式'),
                        style: TextStyle(fontWeight: FontWeight.w600),
                      ),
                      RadioGroup<String>(
                        groupValue: controller.selectedMethodId,
                        onChanged: (v) {
                          if (v != null) controller.selectMethod(v);
                        },
                        child: Column(
                          children: [
                            for (final method in catalog.methods)
                              RadioListTile<String>(
                                value: method.id,
                                title: Text(
                                  method.name.isEmpty ? method.id : method.name,
                                ),
                                contentPadding: EdgeInsets.zero,
                              ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: !catalog.enabled || controller.busy
                            ? null
                            : controller.createOrder,
                        child: Text(catalog.enabled ? '创建订单' : '推流暂未开放'),
                      ),
                    ],
                    const SizedBox(height: 20),
                    Text(tr('订单'),
                      style: TextStyle(
                        fontSize: 17,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    if (controller.orders.isEmpty)
                      Padding(
                        padding: EdgeInsets.symmetric(vertical: 16),
                        child: Text(tr('暂无订单'),
                          style: TextStyle(color: VexoColors.secondary),
                        ),
                      ),
                    for (final order in controller.orders)
                      _BoostOrderTile(
                        key: ValueKey(order.id),
                        order: order,
                        busy: controller.busy,
                        onSubmitPaid: () => controller.submitPaid(order.id),
                      ),
                  ],
                ),
        ),
      ),
    );
  }
}

class _BoostOrderTile extends StatelessWidget {
  const _BoostOrderTile({
    super.key,
    required this.order,
    required this.busy,
    required this.onSubmitPaid,
  });

  final BoostOrder order;
  final bool busy;
  final VoidCallback onSubmitPaid;

  @override
  Widget build(BuildContext context) {
    final progress = order.progress.clamp(0, 1).toDouble();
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
                  order.code.isEmpty ? trf('订单 {0}', [order.id]) : order.code,
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
              Text(
                order.status.label,
                style: TextStyle(
                  color: order.status == BoostOrderStatus.active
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
              if (order.planName.isNotEmpty) order.planName,
              if (order.amountLabel.isNotEmpty) order.amountLabel,
              if (order.methodName != null) order.methodName!,
            ].join(' · '),
            style: const TextStyle(color: VexoColors.secondary, fontSize: 13),
          ),
          if (order.impressions > 0) ...[
            const SizedBox(height: 10),
            LinearProgressIndicator(
              value: progress,
              backgroundColor: VexoColors.surface3,
              color: VexoColors.accent,
            ),
            const SizedBox(height: 4),
            Text(
              trf('已投放 {0} / {1}', [order.delivered, order.impressions]),
              style: const TextStyle(fontSize: 12, color: VexoColors.secondary),
            ),
          ],
          if (order.status.canSubmitPaid &&
              resolveMediaUrl(order.qrUrl) != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Image.network(
                resolveMediaUrl(order.qrUrl)!,
                width: 220,
                height: 220,
                fit: BoxFit.contain,
                errorBuilder: (_, _, _) => Text(
                  tr('收款码加载失败'),
                  style: const TextStyle(color: VexoColors.danger),
                ),
              ),
            ),
          if (order.rejectReason != null && order.rejectReason!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                trf('拒绝原因：{0}', [order.rejectReason]),
                style: const TextStyle(color: VexoColors.danger, fontSize: 13),
              ),
            ),
          if (order.status.canSubmitPaid)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: FilledButton(
                onPressed: busy ? null : onSubmitPaid,
                child: Text(tr('我已付款')),
              ),
            ),
        ],
      ),
    );
  }
}
