import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:image/image.dart' as img;

import '../i18n/i18n.dart';

/// 头像/背景裁剪，照套壳版 67_crop.js：拖动调整位置，滑杆缩放 1–3 倍，
/// 框内部分留下，输出压缩 jpeg。avatar=true 方框（圆），否则横框。
class CropPage extends StatefulWidget {
  const CropPage({super.key, required this.bytes, required this.avatar});
  final Uint8List bytes;
  final bool avatar;

  @override
  State<CropPage> createState() => _CropPageState();
}

class _CropPageState extends State<CropPage> {
  img.Image? _src;
  double _zoom = 1;
  Offset _off = Offset.zero;

  @override
  void initState() {
    super.initState();
    _src = img.decodeImage(widget.bytes);
  }

  double get _aspect => widget.avatar ? 1 : 3;

  Uint8List? _output() {
    final src = _src;
    if (src == null) return null;
    // 与套壳 cropBox 同算法：框宽 vw 以输出宽为准，这里用归一化坐标
    final vw = 1000.0, vh = vw / _aspect;
    final z = _zoom.clamp(1, 3);
    final base = [vw / src.width, vh / src.height].reduce((a, b) => a > b ? a : b);
    final s = base * z;
    final dw = src.width * s, dh = src.height * s;
    final maxX = ((dw - vw) / 2).clamp(0, double.infinity);
    final maxY = ((dh - vh) / 2).clamp(0, double.infinity);
    // _off 为屏幕像素偏移，换算到 vw 坐标系（框显示宽约 360）
    final cx = (_off.dx * vw / 360).clamp(-maxX, maxX);
    final cy = (_off.dy * vw / 360).clamp(-maxY, maxY);
    var sx = (dw / 2 - vw / 2 - cx) / s;
    var sy = (dh / 2 - vh / 2 - cy) / s;
    var sw = vw / s, sh = vh / s;
    if (sx < 0) { sw += sx; sx = 0; }
    if (sy < 0) { sh += sy; sy = 0; }
    if (sx + sw > src.width) sw = src.width - sx;
    if (sy + sh > src.height) sh = src.height - sy;
    final cropped = img.copyCrop(src,
        x: sx.round(), y: sy.round(),
        width: sw.round().clamp(1, src.width),
        height: sh.round().clamp(1, src.height));
    final outW = widget.avatar ? 512 : 1200;
    final resized = cropped.width > outW
        ? img.copyResize(cropped, width: outW)
        : cropped;
    return img.encodeJpg(resized, quality: 85);
  }

  @override
  Widget build(BuildContext context) {
    if (_src == null) {
      return Scaffold(
        appBar: AppBar(title: Text(tr(widget.avatar ? '裁剪头像' : '裁剪背景'))),
        body: Center(child: Text(tr('这张图片读不了，请换 jpg 或 png'))),
      );
    }
    return Scaffold(
      appBar: AppBar(
        leading: TextButton(
            onPressed: () => Navigator.pop(context), child: Text(tr('取消'))),
        title: Text(tr(widget.avatar ? '裁剪头像' : '裁剪背景')),
        actions: [
          TextButton(
              onPressed: () => Navigator.pop(context, _output()),
              child: Text(tr('使用'))),
        ],
      ),
      body: Column(children: [
        Expanded(
          child: Center(
            child: GestureDetector(
              onPanUpdate: (d) => setState(() => _off += d.delta),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(widget.avatar ? 180 : 12),
                child: SizedBox(
                  width: 360,
                  height: 360 / _aspect,
                  child: Transform.translate(
                    offset: _off,
                    child: Transform.scale(
                      scale: _zoom,
                      child: Image.memory(widget.bytes, fit: BoxFit.cover),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
        Padding(
          padding: const EdgeInsets.all(16),
          child: Column(children: [
            Text(tr('拖动调整位置。下面的滑杆可以缩放，框里的部分会被留下。')),
            Row(children: [
              Text(tr('缩放')),
              Expanded(
                child: Slider(
                  value: _zoom, min: 1, max: 3,
                  onChanged: (v) => setState(() => _zoom = v),
                ),
              ),
            ]),
          ]),
        ),
      ]),
    );
  }
}

/// 打开裁剪页，返回裁剪后 jpeg 字节；取消返回 null。
Future<Uint8List?> cropImage(BuildContext context, Uint8List bytes,
        {required bool avatar}) =>
    Navigator.of(context).push<Uint8List>(
        MaterialPageRoute(builder: (_) => CropPage(bytes: bytes, avatar: avatar)));
