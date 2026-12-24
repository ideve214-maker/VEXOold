import 'dart:ui' as ui;
import '../../../core/i18n/i18n.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:share_plus/share_plus.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/media/media_repository.dart';
import 'post_card.dart';
import '../data/post_dto.dart';

class PostShare {
  PostShare(this.binding);
  final CdBinding binding;
  bool? _publicPage;
  Future<String> link(PostDto post) async {
    if (!isPublicPost(post)) throw const CdFailure(403, '非公开帖子');
    if (_publicPage == null) {
      try {
        final j = (await binding.api.json(
          'GET',
          '/api/health',
          authenticated: false,
        )).requireOk();
        _publicPage =
            j['features'] is Map &&
            (j['features'] as Map)['postSharePage'] == true;
      } catch (_) {
        _publicPage = false;
      }
    }
    final id = Uri.encodeComponent(post.id.toString());
    return _publicPage == true ? '$cdOrigin/s/$id' : '$cdOrigin/#/post/$id';
  }

  String title(PostDto p) {
    final first = (p.text)
        .split('\n')
        .firstWhere((s) => s.trim().isNotEmpty, orElse: () => authorName(p));
    return '${String.fromCharCodes(first.runes.take(36))} · VEXO';
  }

  Future<Uint8List> poster(PostDto p) async {
    if (!isPublicPost(p)) throw const CdFailure(403, '非公开帖子');
    Future<ui.Image?> load(MediaRef? media) async {
      if (media == null || media.video) return null;
      try {
        final bytes = await binding.media
            .bytes(media)
            .timeout(const Duration(seconds: 4));
        final codec = await ui.instantiateImageCodec(bytes, targetWidth: 856);
        try {
          return (await codec.getNextFrame()).image;
        } finally {
          codec.dispose();
        }
      } catch (_) {
        return null;
      }
    }

    final rawAvatar = authorField(p.author, 'avatar');
    final avatar = await load(
      MediaRef.parse(
        rawAvatar is Map
            ? rawAvatar['path'] ?? rawAvatar['image'] ?? rawAvatar['url']
            : rawAvatar,
      ),
    );
    final media = PostCard.mediaFor(
      p,
      PostTextParts.parse(p.text),
    ).where((m) => !m.video);
    final pic = await load(media.isEmpty ? null : media.first);
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    const width = 1080.0, height = 1440.0;
    canvas.drawRect(
      const Rect.fromLTWH(0, 0, width, height),
      Paint()..color = const Color(0xff0b0c0f),
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(
        const Rect.fromLTWH(56, 56, 968, 1328),
        const Radius.circular(44),
      ),
      Paint()..color = const Color(0xff14161a),
    );
    void write(
      String s,
      double x,
      double y,
      double size, {
      int maxLines = 1,
      Color color = const Color(0xfff5f6f7),
    }) {
      final text = TextPainter(
        text: TextSpan(
          text: s,
          style: TextStyle(fontSize: size, color: color),
        ),
        textDirection: TextDirection.ltr,
        maxLines: maxLines,
        ellipsis: '…',
      )..layout(maxWidth: 968 - x);
      text.paint(canvas, Offset(x, y));
      text.dispose();
    }

    void drawImage(ui.Image im, Rect rect, double radius) {
      canvas.save();
      canvas.clipRRect(RRect.fromRectAndRadius(rect, Radius.circular(radius)));
      final fitted = applyBoxFit(
        BoxFit.cover,
        Size(im.width.toDouble(), im.height.toDouble()),
        rect.size,
      );
      canvas.drawImageRect(
        im,
        Alignment.center.inscribe(
          fitted.source,
          Offset.zero & Size(im.width.toDouble(), im.height.toDouble()),
        ),
        rect,
        Paint(),
      );
      canvas.restore();
    }

    const avRect = Rect.fromLTWH(112, 112, 128, 128);
    if (avatar != null) {
      drawImage(avatar, avRect, 64);
      avatar.dispose();
    } else {
      canvas.drawCircle(
        avRect.center,
        64,
        Paint()..color = const Color(0xff29313d),
      );
      final name = authorName(p);
      write(
        name.isEmpty ? 'V' : String.fromCharCode(name.runes.first),
        152,
        144,
        48,
      );
    }
    write(authorName(p), 272, 112, 46);
    write(timeLabel(p.createdAt), 272, 184, 28, color: const Color(0xffa4a9b2));
    write(
      p.text,
      112,
      276,
      42,
      maxLines: pic == null ? 15 : 6,
    );
    if (pic != null) {
      drawImage(pic, const Rect.fromLTWH(112, 700, 856, 520), 24);
      pic.dispose();
    }
    write('VEXO', 112, 1270, 44, color: const Color(0xff2d88ff));
    final image = await recorder.endRecording().toImage(
      width.toInt(),
      height.toInt(),
    );
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    image.dispose();
    if (bytes == null) throw const CdFailure(0, '图片生成失败');
    return bytes.buffer.asUint8List();
  }

  Future<void> sheet(BuildContext context, PostDto post) async {
    if (!isPublicPost(post)) return;
    final action = await showModalBottomSheet<String>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(title: Text(tr('分享帖子'))),
            ListTile(
              title: Text(tr('复制帖子链接')),
              onTap: () => Navigator.pop(ctx, 'link'),
            ),
            ListTile(
              title: Text(tr('复制正文')),
              onTap: () => Navigator.pop(ctx, 'text'),
            ),
            ListTile(
              title: Text(tr('通过其他应用分享')),
              onTap: () => Navigator.pop(ctx, 'share'),
            ),
            ListTile(
              title: Text(tr('图片卡片')),
              onTap: () => Navigator.pop(ctx, 'poster'),
            ),
          ],
        ),
      ),
    );
    if (action == null || !context.mounted) return;
    try {
      switch (action) {
        case 'link':
          await Clipboard.setData(ClipboardData(text: await link(post)));
        case 'text':
          await Clipboard.setData(
            ClipboardData(text: post.text),
          );
        case 'share':
          final url = await link(post);
          await SharePlus.instance.share(
            ShareParams(
              text: url,
              title: title(post),
              sharePositionOrigin: const Rect.fromLTWH(0, 0, 1, 1),
            ),
          );
        case 'poster':
          final bytes = await poster(post);
          await SharePlus.instance.share(
            ShareParams(
              files: [XFile.fromData(bytes, mimeType: 'image/png')],
              fileNameOverrides: ['vexo-post.png'],
              sharePositionOrigin: const Rect.fromLTWH(0, 0, 1, 1),
            ),
          );
      }
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(tr('分享失败'))));
      }
    }
  }
}
