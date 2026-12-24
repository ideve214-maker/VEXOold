import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/vexo_theme.dart';
import '../announcements/state/announcement_controller.dart';
import '../auth/session.dart';
import '../chat/chat_widgets.dart';
import '../profile/profile_widgets.dart';
import 'data/notification_dto.dart';
import 'state/notification_controller.dart';

/// 通知中心：列表分页（本机窗口）、单条已读、全部已读、点击跳转。
/// 顶部公告横幅：未读公告事实呈现，关闭即标记已读版本。
class NotificationsPage extends ConsumerStatefulWidget {
  const NotificationsPage({super.key});

  @override
  ConsumerState<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends ConsumerState<NotificationsPage> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
      ref.read(notificationControllerProvider).load();
      ref.read(announcementControllerProvider).check();
    });
  }

  Future<void> _open(AppNotification n) async {
    final target = await ref.read(notificationControllerProvider).open(n.id);
    if (!mounted || target == null) return;
    final route = switch (target.kind) {
      NotificationTargetKind.post => '/post/${target.id}',
      NotificationTargetKind.user => '/user/${target.id}',
      NotificationTargetKind.conversation => '/chat/${target.id}',
      NotificationTargetKind.community => '/community/${target.id}',
      NotificationTargetKind.project => '/co/project/${target.id}',
      NotificationTargetKind.activity => '/activity/${target.id}',
      NotificationTargetKind.messageRequests => '/chat/requests',
      NotificationTargetKind.detail => null,
    };
    if (route != null) {
      context.push(route);
    } else if (n.displayBody.isNotEmpty) {
      await showDialog<void>(
        context: context,
        builder: (context) => AlertDialog(
          title: Text(n.displayTitle),
          content: Text(n.displayBody),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: Text(tr('关闭')),
            ),
          ],
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(notificationControllerProvider);
    final announcement = ref.watch(announcementControllerProvider);
    final items = controller.visibleItems;
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('通知')),
        actions: [
          TextButton(
            onPressed: controller.unread == 0 ? null : controller.markAllRead,
            child: Text(tr('全部已读')),
          ),
        ],
      ),
      body: PreviewGuard(
        child: WideContent(
          child: RefreshIndicator(
            onRefresh: controller.load,
            child: ListView(
              children: [
                if (announcement.pending != null)
                  Material(
                    color: VexoColors.surface2,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 8, 12),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Icon(
                            Icons.campaign_outlined,
                            size: 20,
                            color: VexoColors.accent,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                if (announcement.pending!.title.isNotEmpty)
                                  Text(
                                    announcement.pending!.title,
                                    style: const TextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                if (announcement.pending!.body.isNotEmpty)
                                  Text(
                                    announcement.pending!.body,
                                    style: const TextStyle(
                                      fontSize: 13,
                                      color: VexoColors.secondary,
                                    ),
                                  ),
                              ],
                            ),
                          ),
                          IconButton(
                            icon: const Icon(Icons.close, size: 18),
                            tooltip: tr('关闭公告'),
                            onPressed: announcement.acknowledge,
                          ),
                        ],
                      ),
                    ),
                  ),
                if (controller.loading && items.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(child: CircularProgressIndicator()),
                  )
                else if (items.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(32),
                    child: StateMessage(
                      text: controller.error == null ? '暂无通知' : '加载失败',
                      onRetry: controller.error == null
                          ? null
                          : controller.load,
                    ),
                  ),
                for (final n in items)
                  ListTile(
                    key: ValueKey(n.id),
                    minTileHeight: VexoMetrics.tap,
                    leading: VexoAvatar(
                      size: 40,
                      letter: n.actorName.isEmpty
                          ? '通'
                          : n.actorName.characters.first,
                      color: '#243044',
                    ),
                    title: Text(
                      n.displayTitle,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: n.unread
                            ? FontWeight.w600
                            : FontWeight.normal,
                      ),
                    ),
                    subtitle: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (n.displayBody.isNotEmpty) Text(n.displayBody),
                        Text(
                          formatChatTime(n.createdAt),
                          style: const TextStyle(
                            fontSize: 12,
                            color: VexoColors.tertiary,
                          ),
                        ),
                      ],
                    ),
                    trailing: n.unread
                        ? Container(
                            width: 8,
                            height: 8,
                            decoration: const BoxDecoration(
                              color: VexoColors.accent,
                              shape: BoxShape.circle,
                            ),
                          )
                        : null,
                    onTap: () => _open(n),
                  ),
                if (controller.hasMore)
                  Padding(
                    padding: const EdgeInsets.all(16),
                    child: OutlinedButton(
                      onPressed: controller.loadMore,
                      child: Text(tr('加载更多')),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
