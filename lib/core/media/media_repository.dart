import 'dart:io';
import 'dart:typed_data';
import 'package:image/image.dart' as img;
import 'package:mime/mime.dart';
import 'package:path/path.dart' as path;
import '../cd/cd_api.dart';

/// Exact source mItem/mKind compatibility: string ID, string URL, or object.
class MediaRef {
  const MediaRef({this.id, this.url, required this.kind});
  final String? id, url;
  final String kind;
  bool get video => kind == 'video';
  static MediaRef? parse(Object? value) {
    if (value is String) {
      if (value.isEmpty) return null;
      final url = RegExp(r'^(https?:|blob:|data:|/|assets/)').hasMatch(value) || value.contains('/');
      return MediaRef(
        id: url ? null : value,
        url: url ? value : null,
        kind: _kind(null, value, null),
      );
    }
    if (value is Map) {
      final id = idOf(value['id']),
          url = value['url'] is String ? value['url'] as String : null;
      if (id == null && (url == null || url.isEmpty)) return null;
      return MediaRef(
        id: id,
        url: url,
        kind: _kind(value['kind'], url, value['type'] ?? value['mime']),
      );
    }
    // A/B may expose a typed media DTO. Its nested type is not in the contract.
    // Confirmed fields only; caller maps any other representation to raw wire.
    try {
      final dynamic m = value;
      final id = idOf(m.id), url = m.url as String?;
      if (id == null && url == null) return null;
      return MediaRef(id: id, url: url, kind: _kind(m.kind, url, null));
    } catch (_) {
      return null;
    }
  }

  static String _kind(Object? kind, String? url, Object? mime) =>
      kind is String && kind.isNotEmpty
      ? kind
      : ((mime?.toString().startsWith('video') ?? false) ||
            RegExp(
              r'\.(mp4|webm|mov|m4v)(\?|#|$)',
              caseSensitive: false,
            ).hasMatch(url ?? ''))
      ? 'video'
      : 'image';
  static List<MediaRef> list(Object? raw) => raw is Iterable
      ? raw.map(parse).whereType<MediaRef>().toList(growable: false)
      : const [];
}

class UploadedMedia {
  const UploadedMedia(this.id, this.kind);
  final Object id;
  final String kind;
  Json toWire() => {'id': id, 'kind': kind};
}

class _Ticket {
  const _Ticket(this.value, this.expires);
  final String value;
  final int expires;
}

/// Account-scoped ticket and byte cache. No tokens/tickets written to disk.
/// Images are cached by media identity and rendition rather than ticket URL.
class MediaRepository {
  MediaRepository(
    this.api, {
    this.maxBytes = 80 * 1024 * 1024,
    int Function()? now,
  }) : _now = now ?? (() => DateTime.now().millisecondsSinceEpoch);
  final CdApi api;
  final int maxBytes;
  final int Function() _now;
  final _tickets = <String, _Ticket>{};
  final _pending = <String, Future<_Ticket>>{};
  final _cache = <String, Uint8List>{};
  final _fetches = <String, Future<Uint8List>>{};
  int _size = 0;
  bool _disposed = false;
  void _check() {
    if (_disposed || !api.active) throw const CdFailure(0, '会话已变更');
  }

  String _idPath(String id) => '/api/media/${Uri.encodeComponent(id)}';
  Future<_Ticket> _ticket(String id) async {
    _check();
    final t = _tickets[id];
    if (t != null && t.expires - _now() > 30000) return t;
    return _pending.putIfAbsent(id, () async {
      try {
        final j = (await api.json(
          'POST',
          '${_idPath(id)}/ticket',
          body: {},
        )).requireOk();
        _check();
        final ticket = j['ticket'];
        if (ticket is! String || ticket.isEmpty) {
          throw const FormatException('ticket');
        }
        final date =
            integer(j['expiresAt']) ??
            int.tryParse(str(j['expiresAt'])) ??
            (_now() + 240000);
        final next = _Ticket(ticket, date);
        _tickets[id] = next;
        return next;
      } finally {
        _pending.remove(id);
      }
    });
  }

  Uri _safeUri(String raw) {
    var v = raw.trim();
    if (v.startsWith('//')) v = 'https:$v';
    if (v.startsWith('http://47.239.0.90')) {
      v = 'https://47.239.0.90${v.substring(16)}';
    }
    final uri = v.startsWith('https://') || v.startsWith('http://')
        ? Uri.parse(v)
        : Uri.parse('$cdOrigin${v.startsWith('/') ? v : '/$v'}');
    if ((uri.scheme != 'https' && uri.scheme != 'http') ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.queryParameters.keys.any(
          (k) => const {
            'token',
            'access_token',
            'refresh_token',
            'authorization',
            'password',
            'accesstoken',
            'refreshtoken',
          }.contains(k.toLowerCase()),
        )) {
      throw const FormatException('Unsafe media address');
    }
    return uri;
  }

  Future<Uri> uri(MediaRef media, {bool preview = false}) async {
    _check();
    if (media.url != null && media.url!.isNotEmpty) return _safeUri(media.url!);
    final id = media.id;
    if (id == null) throw const FormatException('Media ID');
    final t = await _ticket(id);
    _check();
    return Uri.parse(
      '$cdOrigin${_idPath(id)}/${preview ? "preview" : "file"}',
    ).replace(queryParameters: {'ticket': t.value});
  }

  Future<Uint8List> bytes(MediaRef media, {bool preview = false}) async {
    _check();
    final key = '${media.url ?? media.id}:${preview ? "p" : "f"}';
    final hit = _cache.remove(key);
    if (hit != null) {
      _cache[key] = hit;
      return hit;
    }
    return _fetches.putIfAbsent(key, () async {
      try {
        Uint8List data;
        try {
          data = await api.download(await uri(media, preview: preview));
        } on CdFailure catch (e) {
          if (media.id == null || !const {401, 403}.contains(e.status)) rethrow;
          _tickets.remove(media.id);
          data = await api.download(await uri(media, preview: preview));
        }
        _check();
        if (data.length <= maxBytes) {
          while (_size + data.length > maxBytes && _cache.isNotEmpty) {
            _size -= _cache.remove(_cache.keys.first)!.length;
          }
          _cache[key] = data;
          _size += data.length;
        }
        return data;
      } finally {
        _fetches.remove(key);
      }
    });
  }

  /// Source prepUpload: attempt JPEG for nonstandard/large images. Keep
  /// original when decoder cannot handle HEIC. MOV filename/MIME compatibility
  /// follows old client; no claim that bytes were transcoded.
  Future<UploadedMedia> uploadFile(
    File file, {
    String? name,
    String? mime,
  }) async {
    _check();
    final bytes = await file.readAsBytes();
    return uploadBytes(bytes, name ?? path.basename(file.path), mime: mime);
  }

  Future<UploadedMedia> uploadBytes(
    Uint8List original,
    String name, {
    String? mime,
  }) async {
    _check();
    var bytes = original;
    var type =
        mime ??
        lookupMimeType(name, headerBytes: original.take(32).toList()) ??
        'application/octet-stream';
    final ext = path.extension(name).toLowerCase();
    final base = path.basenameWithoutExtension(name);
    if (type.startsWith('image/') || const {'.heic', '.heif'}.contains(ext)) {
      if (!const {
            'image/jpeg',
            'image/png',
            'image/webp',
            'image/gif',
          }.contains(type) ||
          bytes.length > 6 * 1024 * 1024) {
        try {
          final decoded = img.decodeImage(bytes);
          if (decoded != null) {
            final max = decoded.width > decoded.height
                ? decoded.width
                : decoded.height;
            final resized = max > 2560
                ? img.copyResize(
                    decoded,
                    width: decoded.width >= decoded.height ? 2560 : null,
                    height: decoded.height > decoded.width ? 2560 : null,
                  )
                : decoded;
            bytes = Uint8List.fromList(img.encodeJpg(resized, quality: 86));
            type = 'image/jpeg';
            name = '$base.jpg';
          }
        } catch (_) {
          /* original decoder fallback from 75_r7.js */
        }
      }
    } else if (type == 'video/quicktime' ||
        const {'.mov', '.m4v'}.contains(ext)) {
      type = 'video/mp4';
      name = '$base.mp4';
    }
    final data = object(
      (await api.upload(bytes, type, name)).requireOk()['media'],
      'media',
    );
    _check();
    final id = data['id'];
    if (idOf(id) == null) throw const FormatException('media.id');
    // uploadAll: server reports kind; non-video -> image.
    return UploadedMedia(
      id as Object,
      data['kind'] == 'video' ? 'video' : 'image',
    );
  }

  void clear() {
    _cache.clear();
    _tickets.clear();
    _size = 0;
  }

  void dispose() {
    _disposed = true;
    clear();
  }
}
