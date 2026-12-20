import 'dart:convert';
import 'olm_bridge.dart';

/// Structural legacy wire validation, not authentication. Actual Olm decryption
/// is performed in Rust. Reject piggyback plaintext and unknown envelope fields.
bool isLegacyOlmEnvelope(String content) {
  if (content.isEmpty || content.length > 2 * 1024 * 1024) return false;
  try {
    final m = asMap(jsonDecode(content)), entries = m['envelopes'];
    if (m['v'] != 1 ||
        m.keys.any((k) => k != 'v' && k != 'envelopes') ||
        entries is! List ||
        entries.isEmpty) {
      return false;
    }
    final devices = <String>{};
    bool b64(String s, int min, {int? exact}) {
      if (!RegExp(r'^[A-Za-z0-9+/]+={0,2}$').hasMatch(s)) return false;
      final n = base64Decode(base64.normalize(s)).length;
      return n >= min && (exact == null || n == exact);
    }

    return entries.every((e) {
      final x = asMap(e);
      if (x.keys.any(
        (k) => !const {'deviceId', 'body', 'sessionId', 'type'}.contains(k),
      )) {
        return false;
      }
      final id = requiredString(x['deviceId']),
          body = requiredString(x['body']),
          sid = requiredString(x['sessionId']);
      return devices.add(id) &&
          b64(body, 16) &&
          b64(sid, 32, exact: 32) &&
          (x['type'] == 0 ||
              x['type'] == 1 ||
              x['type'] == '0' ||
              x['type'] == '1' ||
              x['type'] == 'olm.prekey' ||
              x['type'] == 'olm.message');
    });
  } catch (_) {
    return false;
  }
}
