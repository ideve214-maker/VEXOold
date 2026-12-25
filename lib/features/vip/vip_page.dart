import 'dart:convert';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../chat/chat_widgets.dart';
import '../profile/profile_widgets.dart';
import 'data/vip_dto.dart';
import 'state/vip_controller.dart';

/// VIP 会员：状态、套餐、收款方式、订单列表与状态。
/// 收款码与付款截图照 13_vip.js：pending/awaiting_review 显示收款码，
/// pending 可选传截图（JPG/PNG/WebP，≤5MB，base64 receipt）。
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
      appBar: AppBar(title: Text(tr('会员'))),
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
                  Text(tr('收款方式'),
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
                    Text(tr('当前没有可用的收款方式'),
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
                    Text(tr('权益'),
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
                Text(tr('订单'),
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700),
                ),
                if (controller.orders.isEmpty)
                  Padding(
                    padding: EdgeInsets.symmetric(vertical: 16),
                    child: Text(tr('暂无订单'),
                      style: TextStyle(color: VexoColors.secondary),
                    ),
                  ),
                for (final order in controller.orders)
                  _OrderTile(
                    key: ValueKey(order.id),
                    order: order,
                    busy: controller.busy,
                    onSubmitPaid: (receipt) {
                      controller.selectOrder(order);
                      controller.submitPaid(receipt: receipt);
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
                trf('到期 {0}', [formatChatTime(me!.until)]) +
                    (me!.daysLeft != null
                        ? trf(' · 剩余 {0} 天', [me!.daysLeft])
                        : ''),
                style: const TextStyle(color: VexoColors.secondary),
              ),
            ),
          if (!active && me?.expiredAt != null)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: Text(
                trf('已于 {0} 到期', [formatChatTime(me!.expiredAt)]),
                style: const TextStyle(color: VexoColors.secondary),
              ),
            ),
        ],
      ),
    );
  }
}

class _OrderTile extends StatefulWidget {
  const _OrderTile({
    super.key,
    required this.order,
    required this.busy,
    required this.onSubmitPaid,
    required this.onRefresh,
  });

  final PayOrder order;
  final bool busy;
  final void Function(Map<String, dynamic>? receipt) onSubmitPaid;
  final VoidCallback onRefresh;

  @override
  State<_OrderTile> createState() => _OrderTileState();
}

class _OrderTileState extends State<_OrderTile> {
  Map<String, dynamic>? _receipt;
  String? _receiptError;

  Future<void> _pickReceipt() async {
    final r = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['jpg', 'jpeg', 'png', 'webp'],
      withData: true,
    );
    final f = r?.files.singleOrNull;
    if (f?.bytes == null || !mounted) return;
    final ext = (f!.extension ?? '').toLowerCase();
    final mime = ext == 'png'
        ? 'image/png'
        : ext == 'webp'
        ? 'image/webp'
        : 'image/jpeg';
    final err = validateReceipt(mime: mime, bytes: f.bytes!.length);
    setState(() {
      _receiptError = err;
      _receipt = err == null
          ? {
              'mime': mime,
              'name': f.name,
              'bytes': f.bytes!.length,
              'data': base64Encode(f.bytes!),
            }
          : null;
    });
  }

  @override
  Widget build(BuildContext context) {
    final order = widget.order;
    final busy = widget.busy;
    final onRefresh = widget.onRefresh;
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
          if ((order.status == PayOrderStatus.pending ||
                  order.status == PayOrderStatus.awaitingReview) &&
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
          if ((order.instructions == null || order.instructions!.isEmpty) &&
              order.methodNote != null &&
              order.methodNote!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                order.methodNote!,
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
                trf('拒绝原因：{0}', [order.rejectReason]),
                style: const TextStyle(color: VexoColors.danger, fontSize: 13),
              ),
            ),
          if (order.status.canSubmitPaid) ...[
            const SizedBox(height: 8),
            Text(
              _receipt == null
                  ? tr('可选：上传付款截图（JPG/PNG/WebP，最大 5 MB）')
                  : '${tr('已选截图')}：${_receipt!['name']}',
              style: const TextStyle(fontSize: 12, color: VexoColors.tertiary),
            ),
            if (_receiptError != null)
              Text(
                _receiptError!,
                style: const TextStyle(fontSize: 12, color: VexoColors.danger),
              ),
            const SizedBox(height: 8),
            Row(
              children: [
                OutlinedButton(
                  onPressed: busy ? null : _pickReceipt,
                  child: Text(tr('选择截图')),
                ),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: busy ? null : () => widget.onSubmitPaid(_receipt),
                  child: Text(tr('我已付款')),
                ),
                const SizedBox(width: 8),
                OutlinedButton(
                  onPressed: busy ? null : onRefresh,
                  child: Text(tr('刷新状态')),
                ),
              ],
            ),
          ] else if (!order.status.isTerminal)
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: OutlinedButton(
                onPressed: busy ? null : onRefresh,
                child: Text(tr('刷新状态')),
              ),
            ),
        ],
      ),
    );
  }
}
