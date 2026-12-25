import '../../chat/data/e2ee_engine.dart';

/// 导出本机解密（照套壳版 26_e2ee e2eeDecryptExport）：
/// 遍历 conversations[].messages[]，encrypted+ciphertext 的私聊
/// 用本机 E2EE 引擎解密，能解的写 plaintextExport+decryptedOnClient=true，
/// 不能解的保留原密文并标注 decryptedOnClient=false+decryptError。
/// 服务端只给密文，明文只进用户自己导出的文件，不回传。
/// 重复解密走引擎 receipt 缓存，不重复推进棘轮。
Future<Map<String, dynamic>> decryptExportOnClient(
  Map<String, dynamic> data,
  E2eeEngine engine,
) async {
  final conversations = data['conversations'];
  if (conversations is! List) return data;
  for (final cv in conversations) {
    if (cv is! Map) continue;
    final messages = cv['messages'];
    if (messages is! List) continue;
    for (final m in messages) {
      if (m is! Map) continue;
      final ciphertext = m['ciphertext'];
      if (m['encrypted'] != true ||
          ciphertext is! String ||
          ciphertext.isEmpty) {
        continue;
      }
      try {
        final payload = await engine.decrypt(
          senderId: _senderId(m),
          ciphertext: ciphertext,
        );
        m['plaintextExport'] = switch (payload.type) {
          'media' =>
            '[加密媒体] ${payload.mediaMeta?['name'] ?? payload.mediaMeta?['kind'] ?? '文件'}',
          'sticker' => '[贴纸] ${payload.sticker?.id ?? ''}'.trim(),
          _ => payload.text,
        };
        m['decryptedOnClient'] = true;
        m.remove('decryptError');
      } catch (e) {
        m['decryptedOnClient'] = false;
        m['decryptError'] = e is E2eeException ? e.code : e.toString();
      }
    }
  }
  data['e2eeDecryptedOnClient'] = true;
  return data;
}

String _senderId(Map<dynamic, dynamic> m) {
  final author = m['author'];
  if (author is Map && author['id'] != null) return author['id'].toString();
  for (final key in ['authorId', 'senderId', 'fromId', 'from']) {
    final v = m[key];
    if (v != null && v.toString().isNotEmpty) return v.toString();
  }
  return '';
}
