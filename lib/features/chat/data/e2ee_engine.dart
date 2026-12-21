import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'chat_dto.dart';

/// E2EE 接口抽象（阶段5）。真实实现为 Vodozemac Olm 原生桥，
/// 必须与旧版 26_e2ee.js 字节级兼容（规格 1.5）；本文件只定义接口、
/// 密钥仓储与测试 fake，**不含任何真实加密算法实现**。
///
/// 旧版契约（26_e2ee.js 实读）：
/// - 明文包 {v:1,t:'text'|'sticker'|'media',...}；
/// - 外层 ciphertext 为 JSON 字符串 {v:1,envelopes:[{deviceId,type,body,sessionId}]}；
/// - 发送体 {clientId,encrypted:true,ciphertext,senderDeviceId[,replyToId]}；
/// - 设备 id 形如 dv_ 随机串；公布 Curve25519/Ed25519 身份公钥、
///   一次性预密钥（低于 8 时生成 20）、可选 fallbackKey{keyId,key}；
/// - claim {userId,myDeviceId} 返回 keys，按 peer:device 建 session；
/// - 安全码：两 Ed25519 排序 | 拼接 SHA256 前24字节 → 12 组五位数字
///   （真实实现时照此，fake 不冒充）。
///
/// 铁律：加密失败 fail closed，绝不降级明文（规格 1.5）；
/// 密钥变化必须显式确认（旧版自动信任是整改项，不平移）。

/// 待加密明文包。只存在于内存，禁止落盘/进请求体（加密后才出本层）。
@immutable
class E2eePayload {
  const E2eePayload.text(this.text)
    : type = 'text',
      sticker = null,
      mediaMeta = null;

  const E2eePayload.sticker(StickerRef this.sticker, {this.text = ''})
    : type = 'sticker',
      mediaMeta = null;

  /// mediaMeta 含文件密钥/iv/accessKey 等（78_chatbar 实读），
  /// 只能进 Olm 加密包，禁止明文落盘/进日志。
  const E2eePayload.media(Map<String, Object?> this.mediaMeta, {this.text = ''})
    : type = 'media',
      sticker = null;

  final String type;
  final String text;
  final StickerRef? sticker;
  final Map<String, Object?>? mediaMeta;

  Map<String, Object?> toPlainJson() => {
    'v': 1,
    't': type,
    'text': text,
    if (sticker != null) 'sticker': sticker!.toJson(),
    if (mediaMeta != null) 'media': mediaMeta,
  };

  factory E2eePayload.fromPlainJson(Map<String, dynamic> json) {
    final t = json['t']?.toString() ?? 'text';
    final text = json['text']?.toString() ?? '';
    return switch (t) {
      'sticker' when json['sticker'] is Map => E2eePayload.sticker(
        StickerRef.fromJson(Map<String, dynamic>.from(json['sticker'] as Map)),
        text: text,
      ),
      'media' when json['media'] is Map => E2eePayload.media(
        Map<String, Object?>.from(json['media'] as Map),
        text: text,
      ),
      _ => E2eePayload.text(text),
    };
  }
}

@immutable
class EncryptedEnvelope {
  const EncryptedEnvelope({
    required this.ciphertext,
    required this.senderDeviceId,
  });

  /// {v:1,envelopes:[...]} JSON 字符串。
  final String ciphertext;
  final String senderDeviceId;
}

@immutable
class DeviceIdentity {
  const DeviceIdentity({
    required this.deviceId,
    required this.curve25519,
    required this.ed25519,
  });

  final String deviceId;
  final String curve25519;
  final String ed25519;

  Map<String, Object?> toJson() => {
    'curve25519': curve25519,
    'ed25519': ed25519,
  };
}

/// 对端一台设备的可领取密钥（claim 返回 keys[] 单项，
/// 26_e2ee sessionFor 实读：deviceId/identityKey/oneTimeKey/fallbackKey）。
@immutable
class ClaimedDeviceKey {
  const ClaimedDeviceKey({
    required this.deviceId,
    required this.identityKey,
    this.oneTimeKey,
    this.fallbackKey,
  });

  final String deviceId;
  final DeviceIdentity identityKey;

  /// {keyId?,key} 原始形态，细字段 TODO 待样本定型。
  final Map<String, dynamic>? oneTimeKey;
  final Map<String, dynamic>? fallbackKey;

  factory ClaimedDeviceKey.fromJson(Map<String, dynamic> json) {
    final idk = json['identityKey'] is Map
        ? Map<String, dynamic>.from(json['identityKey'] as Map)
        : const <String, dynamic>{};
    Map<String, dynamic>? m(Object? v) =>
        v is Map ? Map<String, dynamic>.from(v) : null;
    return ClaimedDeviceKey(
      deviceId: chatIdString(json['deviceId']),
      identityKey: DeviceIdentity(
        deviceId: chatIdString(json['deviceId']),
        curve25519: idk['curve25519']?.toString() ?? '',
        ed25519: idk['ed25519']?.toString() ?? '',
      ),
      oneTimeKey: m(json['oneTimeKey']),
      fallbackKey: m(json['fallbackKey']),
    );
  }
}

/// 密钥变化事件：对端身份密钥与已知记录不一致。
/// 原生版必须显式提示用户确认后才继续发送（规格 1.5 整改项），
/// 不得像旧版 rememberIdentity 那样自动信任。
@immutable
class IdentityKeyChanged {
  const IdentityKeyChanged({
    required this.peerId,
    required this.deviceId,
    required this.previousEd25519,
    required this.newEd25519,
  });

  final String peerId;
  final String deviceId;
  final String previousEd25519;
  final String newEd25519;
}

class E2eeException implements Exception {
  const E2eeException(this.code, [this.message = '']);
  final String code;
  final String message;
  @override
  String toString() => 'E2eeException($code) $message';
}

/// E2EE 引擎接口。真实实现（Vodozemac 原生桥）TODO 阶段5 后续批次；
/// 在真实实现落地前，生产路径应注入 [UnavailableE2eeEngine] fail closed，
/// 绝不允许用 fake 冒充加密上线。
abstract interface class E2eeEngine {
  /// 本机设备身份（未初始化时先 ensureDevice）。
  Future<DeviceIdentity> ensureDevice();

  /// 生成待发布的一次性预密钥与 fallbackKey（发布走 E2eeKeysRepository）。
  /// 返回 (oneTimeKeys 原始形态, fallbackKey{keyId,key}?)。
  Future<(Object?, Map<String, Object?>?)> prepareKeyUpload();

  /// 预密钥发布成功后标记已发布（旧版 markKeysAsPublished）。
  Future<void> markKeysPublished();

  /// 为对端加密。peerKeys 为空必须抛 E2eeException('NO_PEER_KEYS')，
  /// 不得返回明文（26_e2ee 实读：「不会改为明文发送」）。
  Future<EncryptedEnvelope> encrypt({
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
  });

  /// 解密一条入站密文。不是发给本设备的抛
  /// E2eeException('NOT_FOR_DEVICE')（26_e2ee 实读）。
  Future<E2eePayload> decrypt({
    required String senderId,
    required String ciphertext,
  });

  /// 密钥变化事件流（显式确认 UI 订阅）。
  Stream<IdentityKeyChanged> get identityKeyChanges;

  /// 用户显式确认对端新身份密钥后调用。
  Future<void> trustIdentity(String peerId, String deviceId, String ed25519);

  /// 安全码（12 组五位数字）。真实实现照 26_e2ee safetyNumber；
  /// fake 明确抛错不冒充。
  Future<String> safetyNumber(String peerEd25519);
}

/// 生产占位：真实 Vodozemac 桥未落地前 fail closed。
class UnavailableE2eeEngine implements E2eeEngine {
  const UnavailableE2eeEngine();

  Never _fail() => throw const E2eeException(
    'ENGINE_UNAVAILABLE',
    'E2EE 原生桥未落地，私聊发送阻断（不降级明文）',
  );

  @override
  Future<DeviceIdentity> ensureDevice() async => _fail();
  @override
  Future<(Object?, Map<String, Object?>?)> prepareKeyUpload() async => _fail();
  @override
  Future<void> markKeysPublished() async => _fail();
  @override
  Future<EncryptedEnvelope> encrypt({
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
  }) async => _fail();
  @override
  Future<E2eePayload> decrypt({
    required String senderId,
    required String ciphertext,
  }) async => _fail();
  @override
  Stream<IdentityKeyChanged> get identityKeyChanges => const Stream.empty();
  @override
  Future<void> trustIdentity(
    String peerId,
    String deviceId,
    String ed25519,
  ) async => _fail();
  @override
  Future<String> safetyNumber(String peerEd25519) async => _fail();
}

/// 测试 fake：**非生产加密**。仅做可逆的 base64 包装验证接口往返、
/// 信封形态与明文拒绝路径，密文中不出现明文原文只是为了让测试
/// 能断言「请求体不含明文」，不提供任何保密性。
class FakeE2eeEngine implements E2eeEngine {
  FakeE2eeEngine({
    this.deviceId = 'dv_fake0001',
    this.curve25519 = 'fake-curve25519',
    this.ed25519 = 'fake-ed25519',
  });

  final String deviceId;
  final String curve25519;
  final String ed25519;
  final _changes = StreamController<IdentityKeyChanged>.broadcast();
  final Map<String, String> _knownEd = {};
  bool keysPublished = false;

  /// 测试钩子：模拟对端密钥变化。
  void simulateKeyChange(String peerId, String deviceId, String newEd) {
    final prev = _knownEd['$peerId:$deviceId'] ?? '';
    _changes.add(
      IdentityKeyChanged(
        peerId: peerId,
        deviceId: deviceId,
        previousEd25519: prev,
        newEd25519: newEd,
      ),
    );
  }

  @override
  Future<DeviceIdentity> ensureDevice() async => DeviceIdentity(
    deviceId: deviceId,
    curve25519: curve25519,
    ed25519: ed25519,
  );

  @override
  Future<(Object?, Map<String, Object?>?)> prepareKeyUpload() async => (
    {
      'curve25519': {'fake-otk-1': 'fake-otk-key'},
    },
    {'keyId': 'fake-fb-1', 'key': 'fake-fb-key'},
  );

  @override
  Future<void> markKeysPublished() async => keysPublished = true;

  @override
  Future<EncryptedEnvelope> encrypt({
    required String peerId,
    required List<ClaimedDeviceKey> peerKeys,
    required E2eePayload payload,
  }) async {
    if (peerKeys.isEmpty) {
      throw const E2eeException('NO_PEER_KEYS', '对方尚未启用加密，不改为明文发送');
    }
    final plain = jsonEncode(payload.toPlainJson());
    final envelopes = [
      for (final k in peerKeys)
        {
          'deviceId': k.deviceId,
          'type': 0,
          // fake 包装：base64 反转，仅供测试往返，非加密。
          'body': base64Encode(utf8.encode(plain)).split('').reversed.join(),
          'sessionId': 'fake-session-${k.deviceId}',
        },
    ];
    return EncryptedEnvelope(
      ciphertext: jsonEncode({'v': 1, 'envelopes': envelopes}),
      senderDeviceId: deviceId,
    );
  }

  @override
  Future<E2eePayload> decrypt({
    required String senderId,
    required String ciphertext,
  }) async {
    final wrap = jsonDecode(ciphertext);
    if (wrap is! Map || wrap['envelopes'] is! List) {
      throw const E2eeException('BAD_CIPHERTEXT');
    }
    final envs = (wrap['envelopes'] as List)
        .whereType<Map>()
        .map((e) => Map<String, dynamic>.from(e))
        .toList();
    final env =
        envs.where((e) => e['deviceId'] == deviceId).firstOrNull ??
        (envs.length == 1 ? envs.first : null);
    if (env == null) throw const E2eeException('NOT_FOR_DEVICE');
    final body = env['body']?.toString() ?? '';
    final plain = utf8.decode(base64Decode(body.split('').reversed.join()));
    return E2eePayload.fromPlainJson(
      Map<String, dynamic>.from(jsonDecode(plain) as Map),
    );
  }

  @override
  Stream<IdentityKeyChanged> get identityKeyChanges => _changes.stream;

  @override
  Future<void> trustIdentity(
    String peerId,
    String deviceId,
    String ed25519,
  ) async {
    _knownEd['$peerId:$deviceId'] = ed25519;
  }

  @override
  Future<String> safetyNumber(String peerEd25519) async =>
      throw const E2eeException(
        'FAKE_NO_SAFETY_NUMBER',
        'fake 不冒充安全码，真实实现照 26_e2ee safetyNumber',
      );
}

/// 本地加密历史存储接口（规格 1.4/1.5）。
///
/// - 按账号隔离（accountId 分区），换号不可读；
/// - 只接受已加密的 blob（ciphertext），明文写入明确拒绝；
/// - 真实实现：DriftAppDatabase（SQLCipher，设备绑定根密钥）；
///   旧版 nova_e2ee_plain_v1 明文缓存禁止平移。
abstract interface class EncryptedHistoryStore {
  /// 保存一条消息的密文历史（key 形如 accountId/conversationId/messageId
  /// 由实现内部拼接，调用方传分量）。
  Future<void> putCiphertext({
    required String accountId,
    required String conversationId,
    required String messageId,
    required String ciphertext,
  });

  Future<String?> getCiphertext({
    required String accountId,
    required String conversationId,
    required String messageId,
  });

  /// 保存本机草稿（加密后 blob；私聊草稿只存本机，22_chat 实读）。
  Future<void> putDraftCiphertext({
    required String accountId,
    required String conversationId,
    required String ciphertext,
  });

  Future<String?> getDraftCiphertext({
    required String accountId,
    required String conversationId,
  });

  Future<void> clearDraft({
    required String accountId,
    required String conversationId,
  });

  /// 退出账号：清该账号全部历史/草稿（私钥清除是显式二次确认动作，
  /// 不在此接口，规格 1.4）。
  Future<void> clearAccount(String accountId);
}

/// 明文拒绝守卫：写入内容若看起来是明文 JSON 包（{v:1,t:...}）
/// 或不像密文信封，直接拒绝。真实加密 blob 的形态由实现定义，
/// 本守卫只拦最危险的误用（把 E2eePayload 明文塞进存储）。
void assertCiphertextOnly(String value) {
  if (value.isEmpty) {
    throw ArgumentError('ciphertext must not be empty');
  }
  try {
    final decoded = jsonDecode(value);
    if (decoded is Map &&
        decoded['t'] is String &&
        decoded['envelopes'] == null) {
      throw ArgumentError('拒绝明文落盘：疑似 E2eePayload 明文包，本地历史只存密文');
    }
  } on FormatException {
    // 非 JSON 的不透明 blob 放行（真实 AEAD blob 形态 TODO 定型）。
  }
}

/// 内存 fake（测试用，非生产存储）：账号隔离 + 明文拒绝。
class InMemoryEncryptedHistoryStore implements EncryptedHistoryStore {
  final Map<String, String> _data = {};

  String _key(String a, String c, String m) => '$a/$c/$m';

  @override
  Future<void> putCiphertext({
    required String accountId,
    required String conversationId,
    required String messageId,
    required String ciphertext,
  }) async {
    assertCiphertextOnly(ciphertext);
    _data[_key(accountId, conversationId, messageId)] = ciphertext;
  }

  @override
  Future<String?> getCiphertext({
    required String accountId,
    required String conversationId,
    required String messageId,
  }) async => _data[_key(accountId, conversationId, messageId)];

  @override
  Future<void> putDraftCiphertext({
    required String accountId,
    required String conversationId,
    required String ciphertext,
  }) async {
    assertCiphertextOnly(ciphertext);
    _data[_key(accountId, conversationId, '@draft')] = ciphertext;
  }

  @override
  Future<String?> getDraftCiphertext({
    required String accountId,
    required String conversationId,
  }) async => _data[_key(accountId, conversationId, '@draft')];

  @override
  Future<void> clearDraft({
    required String accountId,
    required String conversationId,
  }) async {
    _data.remove(_key(accountId, conversationId, '@draft'));
  }

  @override
  Future<void> clearAccount(String accountId) async {
    _data.removeWhere((k, _) => k.startsWith('$accountId/'));
  }
}

/// E2EE 密钥接口仓储（API清单：GET/POST /api/e2ee/keys、
/// POST /api/e2ee/keys/claim、GET /api/e2ee/keys/:uid、
/// POST /api/e2ee/devices/:id/revoke）。
abstract interface class E2eeKeysRepository {
  /// 本人设备密钥列表（17_acct 实读，单项细字段 TODO 待样本）。
  Future<List<Map<String, dynamic>>> myDevices({CancelToken? cancel});

  /// 发布本机身份公钥与预密钥（26_e2ee e2eeUploadKeys 实读）。
  Future<void> publishKeys({
    required DeviceIdentity identity,
    required Object? oneTimeKeys,
    Map<String, Object?>? fallbackKey,
  });

  /// 领取对端设备密钥（26_e2ee e2eeClaim 实读）。
  Future<List<ClaimedDeviceKey>> claim({
    required String peerId,
    required String myDeviceId,
  });

  /// 对端设备列表（安全号码对比，26_e2ee e2eeSafetyOf 实读；
  /// 返回 devices 细字段 TODO 待样本）。
  Future<List<Map<String, dynamic>>> peerDevices(String peerId);

  /// 撤销设备（17_acct 实读）。
  Future<void> revokeDevice(String deviceId);
}

class HttpE2eeKeysRepository implements E2eeKeysRepository {
  HttpE2eeKeysRepository(this._client);

  final AuthenticatedClient _client;

  Map<String, dynamic> _okJson(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  List<Map<String, dynamic>> _listOf(Object? v) {
    // Never silently drop a malformed device and encrypt for a subset.
    if (v is! List || v.any((row) => row is! Map)) {
      throw const E2eeException('INVALID_DEVICE_DIRECTORY');
    }
    return [for (final row in v) Map<String, dynamic>.from(row as Map)];
  }

  @override
  Future<List<Map<String, dynamic>>> myDevices({CancelToken? cancel}) async {
    final json = _okJson(await _client.get('/api/e2ee/keys', cancel: cancel));
    // TODO 列表键名旧源码未读取（17_acct 只调接口），兼容 devices/keys。
    return _listOf(json['devices'] ?? json['keys']);
  }

  @override
  Future<void> publishKeys({
    required DeviceIdentity identity,
    required Object? oneTimeKeys,
    Map<String, Object?>? fallbackKey,
  }) async {
    _okJson(
      await _client.post(
        '/api/e2ee/keys',
        body: {
          'deviceId': identity.deviceId,
          'identityKey': identity.toJson(),
          'oneTimeKeys': oneTimeKeys,
          if (fallbackKey != null) 'fallbackKey': fallbackKey,
        },
      ),
    );
  }

  @override
  Future<List<ClaimedDeviceKey>> claim({
    required String peerId,
    required String myDeviceId,
  }) async {
    final json = _okJson(
      await _client.post(
        '/api/e2ee/keys/claim',
        body: {'userId': userIdBody(peerId), 'myDeviceId': myDeviceId},
      ),
    );
    return [
      for (final k in _listOf(json['keys'])) ClaimedDeviceKey.fromJson(k),
    ];
  }

  @override
  Future<List<Map<String, dynamic>>> peerDevices(String peerId) async {
    final json = _okJson(
      await _client.get('/api/e2ee/keys/${checkedUserId(peerId)}'),
    );
    return _listOf(json['devices'] ?? json['keys']);
  }

  @override
  Future<void> revokeDevice(String deviceId) async {
    _okJson(
      await _client.post(
        '/api/e2ee/devices/${checkedChatId(deviceId)}/revoke',
        body: const {},
      ),
    );
  }
}

/// 生产默认 fail closed；真实 Vodozemac 桥落地后在此替换注入。
final e2eeEngineProvider = Provider<E2eeEngine>(
  (ref) => const UnavailableE2eeEngine(),
);

final e2eeKeysRepositoryProvider = Provider<E2eeKeysRepository>(
  (ref) => HttpE2eeKeysRepository(ref.watch(authenticatedClientProvider)),
);

/// 生产经 main 组合根 override 为 DriftAppDatabase（SQLCipher 加密库，
/// 只存密文 blob）；默认值内存实现仅供测试/preview。
final encryptedHistoryStoreProvider = Provider<EncryptedHistoryStore>(
  (ref) => InMemoryEncryptedHistoryStore(),
);
