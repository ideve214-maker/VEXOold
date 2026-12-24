import 'dart:convert';
import 'dart:io';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/media/media_repository.dart';

class DraftAttachment {
  DraftAttachment({
    required this.path,
    required this.name,
    required this.kind,
    this.uploadedId,
    this.uploadedKind,
  });
  final String path, name, kind;
  Object? uploadedId;
  String? uploadedKind;
  Json toJson() => {
    'path': path,
    'name': name,
    'kind': kind,
    if (uploadedId != null) 'uploadedId': uploadedId,
    if (uploadedKind != null) 'uploadedKind': uploadedKind,
  };
  factory DraftAttachment.fromJson(Json j) => DraftAttachment(
    path: str(j['path']),
    name: str(j['name']),
    kind: str(j['kind']),
    uploadedId: j['uploadedId'],
    uploadedKind: j['uploadedKind'] is String
        ? j['uploadedKind'] as String
        : null,
  );
}

class ComposeDraft {
  ComposeDraft({
    this.text = '',
    this.aud = 'public',
    this.mood = '',
    this.loc = '',
    List<Object>? tags,
    List<DraftAttachment>? attachments,
    this.clientId,
    this.accepted = false,
    this.poll,
    this.activity,
  }) : tags = tags ?? [],
       attachments = attachments ?? [];
  String text, aud, mood, loc;
  final List<Object> tags;
  final List<DraftAttachment> attachments;
  String? clientId;
  bool accepted;
  Map<String, dynamic>? poll;
  Map<String, dynamic>? activity;
  Json toJson() => {
    'text': text,
    'aud': aud,
    'mood': mood,
    'loc': loc,
    'tags': tags,
    'attachments': attachments.map((a) => a.toJson()).toList(),
    if (clientId != null) 'clientId': clientId,
    if (accepted) 'accepted': true,
    if (poll != null) 'poll': poll,
    if (activity != null) 'activity': activity,
  };
  factory ComposeDraft.fromJson(Json j) => ComposeDraft(
    text: str(j['text']),
    aud: str(j['aud']).isEmpty ? 'public' : str(j['aud']),
    mood: str(j['mood']),
    loc: str(j['loc']),
    tags: j['tags'] is List
        ? (j['tags'] as List).whereType<Object>().toList()
        : [],
    attachments: j['attachments'] is List
        ? (j['attachments'] as List)
              .map((a) => DraftAttachment.fromJson(object(a, 'attachment')))
              .toList()
        : [],
    clientId: j['clientId'] is String ? j['clientId'] as String : null,
    accepted: j['accepted'] == true,
    poll: j['poll'] is Map ? Map<String, dynamic>.from(j['poll'] as Map) : null,
    activity: j['activity'] is Map
        ? Map<String, dynamic>.from(j['activity'] as Map)
        : null,
  );
}

/// Local draft schema extends source text/aud/mood/loc/tags with managed
/// attachment references. All filenames are locally generated, not user paths.
/// The account string is encoded, never used as a raw filesystem path.
class ComposeDraftStore {
  ComposeDraftStore({
    required String accountId,
    Future<Directory> Function()? directory,
  }) : _account = base64Url.encode(utf8.encode(accountId)),
       _directory = directory ?? getApplicationSupportDirectory;
  final String _account;
  final Future<Directory> Function() _directory;
  Future<void> _serial = Future.value();
  Future<Directory> _root() async {
    final root = Directory(
      p.join((await _directory()).path, 'vexo_compose', _account),
    );
    await root.create(recursive: true);
    return root;
  }

  Future<File> _file() async =>
      File(p.join((await _root()).path, 'draft.json'));
  Future<ComposeDraft> read() async {
    await _serial;
    final file = await _file();
    if (!await file.exists()) return ComposeDraft();
    final draft = ComposeDraft.fromJson(
      object(jsonDecode(await file.readAsString()), 'draft'),
    );
    // Only managed references are restored. Missing paths remain visible as
    // upload failures so the user can remove/reselect them.
    final root = await _root();
    draft.attachments.removeWhere(
      (a) => !p.isWithin(root.path, p.normalize(a.path)),
    );
    return draft;
  }

  Future<void> write(ComposeDraft draft) {
    final snapshot = jsonEncode(draft.toJson());
    return _serial = _serial.catchError((_) {}).then((_) async {
      final file = await _file();
      final tmp = File('${file.path}.tmp');
      await tmp.writeAsString(snapshot, flush: true);
      await tmp.rename(file.path);
    });
  }

  Future<DraftAttachment> import(
    File source, {
    required String name,
    required String kind,
  }) async {
    final root = await _root();
    final filename =
        'attachment_${DateTime.now().microsecondsSinceEpoch}${p.extension(name).replaceAll(RegExp(r'[^a-zA-Z0-9.]'), '')}';
    final copy = await source.copy(p.join(root.path, filename));
    return DraftAttachment(path: copy.path, name: p.basename(name), kind: kind);
  }

  Future<void> removeAttachment(DraftAttachment a) async {
    final root = await _root();
    if (p.isWithin(root.path, p.normalize(a.path))) {
      final f = File(a.path);
      if (await f.exists()) await f.delete();
    }
  }

  Future<void> clear() async {
    await _serial;
    final root = await _root();
    if (await root.exists()) await root.delete(recursive: true);
  }

  Future<List<String>> recentLocations() async {
    final f = File(
      p.join((await _directory()).path, 'vexo_locations_$_account.json'),
    );
    try {
      return (jsonDecode(await f.readAsString()) as List)
          .whereType<String>()
          .take(6)
          .toList();
    } catch (_) {
      return [];
    }
  }

  Future<void> rememberLocation(String loc) async {
    if (loc.isEmpty) return;
    final old = await recentLocations();
    final f = File(
      p.join((await _directory()).path, 'vexo_locations_$_account.json'),
    );
    await f.writeAsString(
      jsonEncode([loc, ...old.where((s) => s != loc)].take(6).toList()),
    );
  }

  UploadedMedia? uploaded(DraftAttachment a) => idOf(a.uploadedId) == null
      ? null
      : UploadedMedia(a.uploadedId!, a.uploadedKind ?? a.kind);
}
