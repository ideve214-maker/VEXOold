import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mime/mime.dart';

/// 选中的图片（字节已读入内存，调用方直接上传）。
class PickedImage {
  const PickedImage({
    required this.bytes,
    required this.name,
    required this.mime,
  });

  final Uint8List bytes;
  final String name;
  final String mime;
}

/// 从相册/文件选一张图。移动端走 image_picker 并限制尺寸与质量
/// （不做裁剪）；Windows/Linux 无 image_picker 实现，走已在用的
/// file_picker（原图字节，上传层 prepUpload 对大图做缩放）。
/// 用户取消返回 null；平台不支持/读取失败抛异常，调用方给事实提示。
Future<PickedImage?> pickImage({
  double maxDimension = 2560,
  int quality = 85,
}) async {
  if (!kIsWeb &&
      (defaultTargetPlatform == TargetPlatform.windows ||
          defaultTargetPlatform == TargetPlatform.linux)) {
    final result = await FilePicker.platform.pickFiles(type: FileType.image);
    final file = result?.files.firstOrNull;
    if (file == null) return null;
    final bytes =
        file.bytes ??
        (file.path == null ? null : await File(file.path!).readAsBytes());
    if (bytes == null || bytes.isEmpty) {
      throw const FormatException('无法读取所选图片');
    }
    return _picked(bytes, file.name);
  }
  final picked = await ImagePicker().pickImage(
    source: ImageSource.gallery,
    maxWidth: maxDimension,
    maxHeight: maxDimension,
    imageQuality: quality,
  );
  if (picked == null) return null;
  final bytes = await picked.readAsBytes();
  if (bytes.isEmpty) throw const FormatException('无法读取所选图片');
  return _picked(bytes, picked.name, mime: picked.mimeType);
}

PickedImage _picked(Uint8List bytes, String name, {String? mime}) {
  final safeName = name.trim().isEmpty ? 'image.jpg' : name.trim();
  return PickedImage(
    bytes: bytes,
    name: safeName,
    mime:
        mime ??
        lookupMimeType(safeName, headerBytes: bytes.take(32).toList()) ??
        'image/jpeg',
  );
}
