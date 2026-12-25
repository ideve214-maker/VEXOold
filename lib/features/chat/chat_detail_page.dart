import 'dart:async';
import '../../core/i18n/i18n.dart';
import 'dart:io';
import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:path_provider/path_provider.dart';
import 'package:record/record.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/cd/cd_binding.dart';
import '../../core/media/image_pick.dart';
import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../profile/profile_widgets.dart';
import '../safety/data/safety_dto.dart';
import '../safety/state/safety_controller.dart';
import 'chat_widgets.dart';
import 'data/chat_dto.dart';
import 'data/e2ee_engine.dart';
import 'data/stage5/integration/account_engine.dart';
import 'state/chat_controller.dart';

/// 会话详情（阶段5 页面层）。
///
/// - 群聊明文可发；私聊只走 E2EE 密文链（controller.sendDmPayload）；
/// - E2EE 引擎未就绪（生产注入 UnavailableE2eeEngine）时私聊发送
///   禁用并显示事实文本，不假装能发、不降级明文；
/// - 私聊密文消息只呈现「加密消息」占位，明文不呈现（解密注入
///   待真实 Olm 桥落地，TODO）；
/// - 草稿：有草稿标记时显示事实横幅；正文恢复待本地 DEK（TODO）。
class ChatDetailPage extends StatelessWidget {
  const ChatDetailPage({
    super.key,
    required this.conversationId,
    this.initialDraft,
  });

  final String conversationId;

  /// 本地预填草稿（如技能交换咨询），只进输入框不发送、不进 URL。
  final String? initialDraft;

  @override
  Widget build(BuildContext context) => ChatDetailView(
    conversationId: conversationId,
    initialDraft: initialDraft,
  );
}

class ChatDetailView extends ConsumerStatefulWidget {
  const ChatDetailView({
    super.key,
    required this.conversationId,
    this.embedded = false,
    this.initialDraft,
  });

  final String conversationId;
  final String? initialDraft;

  /// 宽屏双栏内嵌时不显示返回按钮。
  final bool embedded;

  @override
  ConsumerState<ChatDetailView> createState() => _ChatDetailViewState();
}

class _ChatDetailViewState extends ConsumerState<ChatDetailView> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  bool _sending = false;
  String? _sendError, _pending, _failedInput;
  int _view = 0;
  ChatMessage? _replyTo;
  final _recorder = AudioRecorder();
  bool _recording = false;
  DateTime? _recordStart;

  @override
  void initState() {
    super.initState();
    final draft = widget.initialDraft;
    if (draft != null && draft.isNotEmpty) _input.text = draft;
    WidgetsBinding.instance.addPostFrameCallback((_) => _open());
  }

  @override
  void didUpdateWidget(ChatDetailView old) {
    super.didUpdateWidget(old);
    if (old.conversationId != widget.conversationId) {
      _view++;
      _sending = false;
      _pending = _failedInput = null;
      _input.clear();
      _replyTo = null;
      _sendError = null;
      WidgetsBinding.instance.addPostFrameCallback((_) => _open());
    }
  }

  @override
  void dispose() {
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _open() async {
    if (!mounted) return;
    if (ref.read(sessionProvider).phase == SessionPhase.preview) return;
    final controller = ref.read(chatControllerProvider);
    final cid = widget.conversationId, view = _view;
    controller.setOpenConversation(cid);
    if (controller.conversationById(cid) == null) {
      await controller.loadConversation(cid);
    }
    if (!_current(controller, view)) return;
    final conv = controller.conversationById(cid);
    if (conv != null && conv.isE2ee) {
      unawaited(_review(conv));
      unawaited(_readPending(controller, view));
    }
    await controller.loadMessages(cid);
    if (!_current(controller, view)) return;
    await controller.markRead(cid);
    if (_current(controller, view)) _jumpToBottom();
  }

  bool _current(ChatController c, int view) =>
      mounted &&
      view == _view &&
      identical(c, ref.read(chatControllerProvider));

  Future<void> _review(Conversation c, {bool manual = false}) async {
    final engine = ref.read(e2eeEngineProvider);
    final peer = c.peerId;
    if (engine is! AccountEngine || peer == null || !c.isE2ee) return;
    final view = _view;
    var message = '设备身份与已信任记录一致';
    try {
      await engine.reviewPeer(peer);
    } catch (e) {
      if (e is E2eeException && e.code == 'IDENTITY_CONFIRMATION_REQUIRED') {
        return; // Stage5Boot displays the explicit safety-number review.
      }
      message = '设备身份暂无法核对';
    }
    if (manual &&
        mounted &&
        _view == view &&
        identical(engine, ref.read(e2eeEngineProvider))) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    }
  }

  Future<void> _readPending(ChatController controller, int view) async {
    try {
      final id = await controller.pendingTextId(widget.conversationId);
      if (_current(controller, view)) setState(() => _pending = id);
    } catch (_) {
      if (_current(controller, view)) setState(() => _sendError = '无法读取待发送密文');
    }
  }

  void _jumpToBottom() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.jumpTo(_scroll.position.maxScrollExtent);
      }
    });
  }

  Future<void> _send(Conversation conv, {bool retry = false}) async {
    final text = _input.text.trim();
    final id = _pending;
    if (_sending || (retry ? id == null : text.isEmpty)) return;
    final controller = ref.read(chatControllerProvider);
    final view = _view;
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      if (retry) {
        await controller.retryPrivateText(conv.id, id!);
      } else if (conv.isE2ee) {
        await controller.sendDmPayload(
          conv.id,
          E2eePayload.text(text),
          replyToId: _replyTo?.id,
        );
      } else {
        await controller.sendGroupText(conv.id, text, replyToId: _replyTo?.id);
      }
      if (!_current(controller, view)) return;
      if (!retry || _failedInput == text) {
        _input.clear();
        _replyTo = null;
      }
      _failedInput = null;
      _jumpToBottom();
    } catch (e) {
      if (!_current(controller, view)) return;
      _sendError =
          e is E2eeException && e.code == 'IDENTITY_CONFIRMATION_REQUIRED'
          ? '请先核对设备身份，确认后再发送'
          : '发送失败';
      if (conv.isE2ee && !retry && id == null) _failedInput = text;
    } finally {
      if (conv.isE2ee && _current(controller, view)) {
        await _readPending(controller, view);
        if (_pending == null) _failedInput = null;
      }
      if (_current(controller, view)) setState(() => _sending = false);
    }
  }


  /// 贴纸面板：常用表情 + 香槟金系列（VIP），照套壳版 18_stk。
  Future<void> _stickerPanel(Conversation conv) async {
    final controller = ref.read(chatControllerProvider);
    await showModalBottomSheet<void>(
      context: context,
      builder: (sheetContext) => SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              for (final pack in builtinStickerPacks) ...[
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                  child: Text(tr(pack.title)),
                ),
                GridView.count(
                  crossAxisCount: 8,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  children: [
                    for (final item in pack.items)
                      IconButton(
                        tooltip: tr(item.name),
                        onPressed: () async {
                          Navigator.pop(sheetContext);
                          if (pack.premium && !pack.usable) {
                            if (mounted) {
                              setState(() => _sendError =
                                  '这项功能需要 VEXO VIP，才能使用「专属表情包」。');
                            }
                            return;
                          }
                          try {
                            await controller.sendSticker(
                              conv.id,
                              StickerRef(
                                pack: pack.id,
                                id: item.id,
                                glyph: item.glyph,
                                name: item.name,
                                premium: pack.premium,
                              ),
                            );
                            _jumpToBottom();
                          } catch (_) {
                            if (mounted) {
                              setState(() => _sendError = '贴纸发送失败');
                            }
                          }
                        },
                        icon: Text(item.glyph,
                            style: const TextStyle(fontSize: 24)),
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }

  /// 图片发送：私聊走加密附件（绝不退回明文上传），群聊照套壳版
  /// 78_chatbar cbSendMedia：POST /api/media 上传后发消息带 mediaId。
  Future<void> _sendImage(Conversation conv) async {
    if (_sending) return;
    final controller = ref.read(chatControllerProvider);
    if (conv.isE2ee && !controller.canSendPrivateAttachment) {
      setState(() => _sendError = '加密附件未就绪，图片没有发出');
      return;
    }
    final binding = conv.isE2ee ? null : ref.read(cdBindingProvider);
    if (!conv.isE2ee && binding == null) {
      setState(() => _sendError = '未登录，图片没有发出');
      return;
    }
    final PickedImage? picked;
    try {
      picked = await pickImage();
    } catch (_) {
      if (mounted) setState(() => _sendError = '无法读取所选图片');
      return;
    }
    if (picked == null || !mounted) return;
    final view = _view;
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      if (conv.isE2ee) {
        await controller.sendPrivateImage(
          conv.id,
          bytes: picked.bytes,
          fileName: picked.name,
          mime: picked.mime,
          replyToId: _replyTo?.id,
        );
      } else {
        final uploaded = await binding!.media.uploadBytes(
          picked.bytes,
          picked.name,
          mime: picked.mime,
        );
        await controller.sendGroupText(
          conv.id,
          '',
          mediaId: uploaded.id.toString(),
          replyToId: _replyTo?.id,
        );
      }
      if (!_current(controller, view)) return;
      _replyTo = null;
      _jumpToBottom();
    } catch (e) {
      if (!_current(controller, view)) return;
      _sendError =
          e is E2eeException && e.code == 'IDENTITY_CONFIRMATION_REQUIRED'
          ? '请先核对设备身份，确认后再发送'
          : '图片发送失败';
    } finally {
      if (_current(controller, view)) setState(() => _sending = false);
    }
  }

  Future<void> _sendBytes(
    Conversation conv,
    Uint8List bytes,
    String name,
    String mime,
    String kind, {
    int? durationMs,
  }) async {
    final controller = ref.read(chatControllerProvider);
    if (conv.isE2ee && !controller.canSendPrivateAttachment) {
      setState(() => _sendError = '加密附件未就绪，没有发出');
      return;
    }
    final binding = conv.isE2ee ? null : ref.read(cdBindingProvider);
    if (!conv.isE2ee && binding == null) {
      setState(() => _sendError = '未登录，没有发出');
      return;
    }
    final view = _view;
    setState(() {
      _sending = true;
      _sendError = null;
    });
    try {
      if (conv.isE2ee) {
        await controller.sendPrivateMedia(
          conv.id,
          bytes: bytes,
          fileName: name,
          mime: mime,
          kind: kind,
          durationMs: durationMs,
          replyToId: _replyTo?.id,
        );
      } else {
        final up = await binding!.media.uploadBytes(bytes, name, mime: mime);
        await controller.sendGroupText(
          conv.id,
          '',
          mediaId: up.id.toString(),
          replyToId: _replyTo?.id,
        );
      }
      if (!_current(controller, view)) return;
      _replyTo = null;
      _jumpToBottom();
    } catch (_) {
      if (_current(controller, view)) setState(() => _sendError = '发送失败');
    } finally {
      if (_current(controller, view)) setState(() => _sending = false);
    }
  }

  Future<void> _sendFile(Conversation conv) async {
    if (_sending) return;
    final r = await FilePicker.platform.pickFiles(withData: true);
    final f = r?.files.singleOrNull;
    if (f?.bytes == null || !mounted) return;
    final ext = (f!.extension ?? '').toLowerCase();
    final mime = switch (ext) {
      'pdf' => 'application/pdf',
      'txt' => 'text/plain',
      'zip' => 'application/zip',
      'mp3' => 'audio/mpeg',
      'm4a' => 'audio/mp4',
      'mp4' => 'video/mp4',
      _ => 'application/octet-stream',
    };
    await _sendBytes(
      conv,
      f.bytes!,
      f.name,
      mime,
      mime.startsWith('audio/')
          ? 'audio'
          : mime.startsWith('video/')
          ? 'video'
          : 'file',
    );
  }

  Future<void> _toggleVoice(Conversation conv) async {
    if (_recording) {
      final path = await _recorder.stop();
      final dur = _recordStart == null
          ? null
          : DateTime.now().difference(_recordStart!).inMilliseconds;
      setState(() => _recording = false);
      if (path == null || !mounted) return;
      final bytes = await File(path).readAsBytes();
      if (bytes.isEmpty) {
        setState(() => _sendError = '录音为空');
        return;
      }
      await _sendBytes(
        conv,
        bytes,
        'voice.m4a',
        'audio/mp4',
        'audio',
        durationMs: dur,
      );
      return;
    }
    if (!await _recorder.hasPermission()) {
      if (mounted) setState(() => _sendError = '没有麦克风权限');
      return;
    }
    final dir = await getTemporaryDirectory();
    await _recorder.start(
      const RecordConfig(encoder: AudioEncoder.aacLc),
      path:
          '${dir.path}/vexo_voice_${DateTime.now().millisecondsSinceEpoch}.m4a',
    );
    setState(() {
      _recording = true;
      _recordStart = DateTime.now();
      _sendError = null;
    });
  }

  Future<void> _messageActions(Conversation conv, ChatMessage m) async {
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (_) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              title: Text(tr('回复')),
              onTap: () => Navigator.pop(context, 'reply'),
            ),
            if (!m.mine)
              ListTile(
                title: Text(tr('举报')),
                onTap: () => Navigator.pop(context, 'report'),
              ),
          ],
        ),
      ),
    );
    if (!mounted || action == null) return;
    if (action == 'reply') {
      setState(() => _replyTo = m);
      return;
    }
    var reason = ReportReason.spam;
    final detail = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: Text(tr('举报消息')),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              RadioGroup<ReportReason>(
                groupValue: reason,
                onChanged: (v) => setLocal(() => reason = v ?? reason),
                child: Column(
                  children: [
                    for (final r in ReportReason.values)
                      RadioListTile<ReportReason>(
                        value: r,
                        title: Text(r.label),
                      ),
                  ],
                ),
              ),
              TextField(
                controller: detail,
                maxLength: ReportInput.maxDetailLength,
                decoration: InputDecoration(labelText: tr('补充说明（选填）')),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: Text(tr('取消')),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: Text(tr('提交举报')),
            ),
          ],
        ),
      ),
    );
    if (ok != true || !mounted) {
      detail.dispose();
      return;
    }
    // 只带消息 id 引用，绝不提交私聊明文副本。
    final done = await ref
        .read(safetyControllerProvider)
        .submitReport(
          ReportInput(
            targetType: 'message',
            targetId: m.id,
            reason: reason,
            detail: detail.text.trim(),
            conversationId: conv.id,
            targetUserId: m.authorId.isEmpty ? null : m.authorId,
            messageIds: [m.id],
          ),
        );
    detail.dispose();
    if (mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(done ? '举报已提交' : '举报提交失败')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = ref.watch(chatControllerProvider);
    final conv = controller.conversationById(widget.conversationId);
    final title = conv?.titleFor(controller.accountId) ?? '会话';
    final messages = controller.messagesOf(widget.conversationId);
    final dmBlocked = (conv?.isE2ee ?? false) && !controller.canSendPrivateText;

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: !widget.embedded,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, maxLines: 1, overflow: TextOverflow.ellipsis),
            if (conv != null && controller.isTyping(conv.id))
              Text(tr('对方正在输入'),
                style: TextStyle(fontSize: 12, color: VexoColors.secondary),
              )
            else if (conv?.isE2ee ?? false)
              Text(tr('端到端加密私聊'),
                style: TextStyle(fontSize: 12, color: VexoColors.secondary),
              ),
          ],
        ),
        actions: [
          if (conv != null &&
              conv.isE2ee &&
              ref.watch(e2eeEngineProvider) is AccountEngine)
            IconButton(
              tooltip: tr('核对设备身份'),
              icon: const Icon(Icons.shield_outlined),
              onPressed: () => _review(conv, manual: true),
            ),
          IconButton(
            icon: const Icon(Icons.more_horiz),
            tooltip: tr('会话信息'),
            onPressed: conv == null
                ? null
                : () => context.push('/chat/${conv.id}/info'),
          ),
        ],
      ),
      body: PreviewGuard(
        child: Column(
          children: [
            if (conv?.hasDraft ?? false) const _FactBar(text: '有未发送草稿'),
            if (dmBlocked) const _FactBar(text: '加密未就绪，私聊暂不能发送'),
            Expanded(
              child: conv == null
                  ? StateMessage(
                      text: controller.error == null ? '会话未加载' : '加载失败',
                      onRetry: _open,
                    )
                  : messages.isEmpty
                  ? const StateMessage(text: '暂无消息')
                  : ListView.builder(
                      controller: _scroll,
                      padding: const EdgeInsets.all(16),
                      itemCount:
                          messages.length +
                          (controller.hasMoreMessages(conv.id) ? 1 : 0),
                      itemBuilder: (context, i) {
                        if (controller.hasMoreMessages(conv.id) && i == 0) {
                          return Center(
                            child: TextButton(
                              onPressed: () =>
                                  controller.loadMoreMessages(conv.id),
                              child: Text(tr('加载更早消息')),
                            ),
                          );
                        }
                        final m =
                            messages[i -
                                (controller.hasMoreMessages(conv.id) ? 1 : 0)];
                        return _MessageBubble(
                          key: ValueKey(m.id),
                          message: m,
                          showAuthor: conv.isGroup && !m.mine,
                          onLongPress: m.deleted
                              ? null
                              : () => _messageActions(conv, m),
                        );
                      },
                    ),
            ),
            if (_replyTo != null)
              _FactBar(
                text: trf('回复：{0}', [messageSummary(_replyTo)]),
                onClose: () => setState(() => _replyTo = null),
              ),
            if (_sendError != null) _FactBar(text: _sendError!),
            if (_pending != null && conv != null && conv.isE2ee && !dmBlocked)
              TextButton.icon(
                onPressed: _sending ? null : () => _send(conv, retry: true),
                icon: const Icon(Icons.refresh),
                label: Text(tr('有私聊消息未确认，重试原密文')),
              ),
            _Composer(
              input: _input,
              enabled: conv != null && !dmBlocked && !_sending,
              hint: dmBlocked ? '加密未就绪' : '输入消息',
              onChanged: (_) {
                if (conv != null) controller.sendTyping(conv.id);
              },
              onPickImage: conv == null ? null : () => _sendImage(conv),
              onPickFile: conv == null ? null : () => _sendFile(conv),
              onVoice: conv == null ? null : () => _toggleVoice(conv),
              onSticker: conv == null ? null : () => _stickerPanel(conv),
              recording: _recording,
              onSend: conv == null
                  ? null
                  : () => _send(
                      conv,
                      retry:
                          _pending != null &&
                          _input.text.trim() == _failedInput,
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _FactBar extends StatelessWidget {
  const _FactBar({required this.text, this.onClose});

  final String text;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) => Material(
    color: VexoColors.surface2,
    child: Padding(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
      child: Row(
        children: [
          Expanded(
            child: Text(
              text,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: const TextStyle(fontSize: 13, color: VexoColors.secondary),
            ),
          ),
          if (onClose != null)
            IconButton(
              icon: const Icon(Icons.close, size: 18),
              onPressed: onClose,
              constraints: const BoxConstraints(
                minWidth: VexoMetrics.tap,
                minHeight: VexoMetrics.tap,
              ),
            ),
        ],
      ),
    ),
  );
}

class _Composer extends StatelessWidget {
  const _Composer({
    required this.input,
    required this.enabled,
    required this.hint,
    required this.onChanged,
    required this.onSend,
    required this.onPickImage,
    required this.onPickFile,
    required this.onVoice,
    required this.onSticker,
    required this.recording,
  });

  final TextEditingController input;
  final bool enabled;
  final String hint;
  final ValueChanged<String> onChanged;
  final VoidCallback? onSend;
  final VoidCallback? onPickImage;
  final VoidCallback? onPickFile;
  final VoidCallback? onVoice;
  final VoidCallback? onSticker;
  final bool recording;

  @override
  Widget build(BuildContext context) => SafeArea(
    top: false,
    child: Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          IconButton(
            tooltip: tr('发送图片'),
            icon: const Icon(Icons.image_outlined),
            onPressed: enabled ? onPickImage : null,
          ),
          IconButton(
            tooltip: tr('发送文件'),
            icon: const Icon(Icons.attach_file),
            onPressed: enabled ? onPickFile : null,
          ),
          IconButton(
            tooltip: tr('贴纸'),
            icon: const Icon(Icons.emoji_emotions_outlined),
            onPressed: enabled ? onSticker : null,
          ),
          IconButton(
            tooltip: recording ? '停止并发送语音' : '录制语音',
            icon: Icon(recording ? Icons.stop_circle : Icons.mic_none),
            color: recording ? VexoColors.danger : null,
            onPressed: enabled || recording ? onVoice : null,
          ),
          Expanded(
            child: TextField(
              controller: input,
              enabled: enabled,
              minLines: 1,
              maxLines: 4,
              onChanged: onChanged,
              decoration: InputDecoration(hintText: hint),
            ),
          ),
          const SizedBox(width: 8),
          FilledButton(
            onPressed: enabled ? onSend : null,
            child: Text(tr('发送')),
          ),
        ],
      ),
    ),
  );
}

class _MessageBubble extends StatelessWidget {
  const _MessageBubble({
    super.key,
    required this.message,
    required this.showAuthor,
    this.onLongPress,
  });

  final ChatMessage message;
  final bool showAuthor;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final m = message;
    if (m.deleted) {
      return Padding(
        padding: EdgeInsets.symmetric(vertical: 6),
        child: Center(
          child: Text(tr('消息已撤回'),
            style: TextStyle(fontSize: 12, color: VexoColors.tertiary),
          ),
        ),
      );
    }
    final mine = m.mine;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: GestureDetector(
        onLongPress: onLongPress,
        child: Container(
          constraints: const BoxConstraints(maxWidth: 520),
          margin: const EdgeInsets.symmetric(vertical: 4),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: mine ? VexoColors.accent : VexoColors.surface2,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              if (showAuthor && m.authorName.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Text(
                    m.authorName,
                    style: const TextStyle(
                      fontSize: 12,
                      color: VexoColors.secondary,
                    ),
                  ),
                ),
              if (m.forwarded)
                Text(tr('转发消息'),
                  style: TextStyle(fontSize: 12, color: VexoColors.tertiary),
                ),
              if (m.replyTo != null)
                Container(
                  margin: const EdgeInsets.only(bottom: 4),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 4,
                  ),
                  decoration: BoxDecoration(
                    color: VexoColors.surface3,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    m.replyTo!.deleted ? '原消息已撤回' : '引用消息',
                    style: const TextStyle(
                      fontSize: 12,
                      color: VexoColors.secondary,
                    ),
                  ),
                ),
              _content(m, mine),
              const SizedBox(height: 2),
              Text(
                formatChatTime(m.createdAt),
                style: TextStyle(
                  fontSize: 11,
                  color: mine ? VexoColors.onAccent : VexoColors.tertiary,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _content(ChatMessage m, bool mine) {
    final color = mine ? VexoColors.onAccent : VexoColors.text;
    if (m.encrypted) {
      return Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(Icons.lock, size: 14, color: color),
          const SizedBox(width: 4),
          Text(tr('加密消息'), style: TextStyle(color: color, fontSize: 15)),
        ],
      );
    }
    return switch (m.kind) {
      MessageKind.sticker => Text(
        m.sticker?.glyph.isNotEmpty == true ? m.sticker!.glyph : '[贴纸]',
        style: const TextStyle(fontSize: 40),
      ),
      MessageKind.image => _MediaPlaceholder(
        icon: Icons.image,
        label: '[图片]',
        color: color,
      ),
      MessageKind.video => _MediaPlaceholder(
        icon: Icons.play_circle_outline,
        label: '[视频]',
        color: color,
      ),
      MessageKind.audio => _MediaPlaceholder(
        icon: Icons.mic,
        label: m.media != null && m.media!.duration > 0
            ? trf('语音 {0}秒', [m.media!.duration])
            : '[语音]',
        color: color,
      ),
      MessageKind.file => _MediaPlaceholder(
        icon: Icons.attach_file,
        label: m.media?.name.isNotEmpty == true ? m.media!.name : '[文件]',
        color: color,
      ),
      _ => Text(
        m.plainText ?? '',
        style: TextStyle(color: color, fontSize: 15, height: 1.4),
      ),
    };
  }
}

class _MediaPlaceholder extends StatelessWidget {
  const _MediaPlaceholder({
    required this.icon,
    required this.label,
    required this.color,
  });

  final IconData icon;
  final String label;
  final Color color;

  // TODO 媒体票据加载/播放接 core/media 后替换占位。
  @override
  Widget build(BuildContext context) => Row(
    mainAxisSize: MainAxisSize.min,
    children: [
      Icon(icon, size: 18, color: color),
      const SizedBox(width: 6),
      Flexible(
        child: Text(label, style: TextStyle(color: color, fontSize: 15)),
      ),
    ],
  );
}
