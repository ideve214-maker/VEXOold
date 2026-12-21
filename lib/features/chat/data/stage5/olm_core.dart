import 'dart:async';
import 'dart:convert';
import 'olm_bridge.dart';
import 'olm_envelope_validation.dart';
import 'olm_state_store.dart';

final class PeerDevice {
  final String deviceId, curve25519, ed25519;
  final String? oneTimeKey, fallbackKey;
  const PeerDevice(
    this.deviceId,
    this.curve25519,
    this.ed25519, {
    this.oneTimeKey,
    this.fallbackKey,
  });
  JsonMap get identity => {
    'deviceId': deviceId,
    'curve25519': curve25519,
    'ed25519': ed25519,
  };
}

/// Authenticated evidence that an OUTBOUND legacy session's recipient was this
/// device. A mutable legacy knownIdentities map alone is not that evidence.
typedef LegacyOutboundSessionProof =
    Future<bool> Function(
      String sessionId,
      String peerId,
      String deviceId,
      String curve25519,
      String ed25519,
      String oneTimeKey,
    );

final class KeyChange {
  final String peerId, deviceId, previousEd25519, nextEd25519;
  final String? previousCurve25519, nextCurve25519;
  const KeyChange(
    this.peerId,
    this.deviceId,
    this.previousEd25519,
    this.nextEd25519, {
    this.previousCurve25519,
    this.nextCurve25519,
  });
}

/// Security gate is explicit and defaults closed. Only turn on after release
/// WASM, real contract, state storage and the target OS have been verified.
final class OlmActivation {
  final bool enabled;
  const OlmActivation.disabled() : enabled = false;
  const OlmActivation.verifiedForThisBuild() : enabled = true;
}

/// This core uses the real Rust API for every cryptographic operation.
/// No methods automatically create a missing identity or reset a corrupt pickle.
final class OlmCore {
  final String accountId;
  final RustOlmBridge rust;
  final SealedOlmStateStore storage;
  final OlmActivation activation;
  final SerialQueue _queue = SerialQueue();
  final _changes = StreamController<KeyChange>.broadcast();
  // Observations are untrusted until the user confirms; kept in memory only.
  final Map<String, PeerDevice> _observed = {};
  final Future<List<PeerDevice>> Function(String peerId)? directory;
  bool _closed = false;
  OlmCore({
    required this.accountId,
    required this.rust,
    required this.storage,
    this.activation = const OlmActivation.disabled(),
    this.directory,
  }) {
    if (accountId.isEmpty) throw const OlmFailure('INVALID_ACCOUNT');
  }
  Stream<KeyChange> get changes => _changes.stream;

  Future<T> _run<T>(Future<T> Function() f) => _queue.run(() async {
    if (_closed || !activation.enabled) {
      throw const OlmFailure('E2EE_NOT_VERIFIED');
    }
    return f();
  });
  Future<void> close() => _queue.run(() async {
    _closed = true;
    _observed.clear();
    await _changes.close();
  });
  String _key(String peer, String device) => jsonEncode([peer, device]);
  JsonMap _map(JsonMap s, String k) => asMap(s[k]);
  Future<OlmSnapshot> _require() async {
    final snap = await storage.read(accountId);
    if (snap.state == null) {
      throw const OlmFailure('DEVICE_PROVISIONING_REQUIRED');
    }
    return snap;
  }

  JsonMap _empty(String deviceId, String pickle) => {
    'v': 1,
    'accountId': accountId,
    'deviceId': deviceId,
    'accountPickle': pickle,
    'pins': <String, Object?>{},
    'sessions': <String, Object?>{},
    'active': <String, Object?>{},
    'pendingUpload': null,
  };
  Future<JsonMap> _identity(JsonMap s) async {
    final r = await rust.call('inspect', {'accountPickle': s['accountPickle']});
    return {'deviceId': s['deviceId'], ...asMap(r['identity'])};
  }

  /// Call only after a separate first-device confirmation, never on sign-in/read failure.
  Future<JsonMap> provisionNew({
    required String deviceId,
    required bool confirmedNoExistingIdentity,
  }) => _run(() async {
    if (!confirmedNoExistingIdentity || deviceId.isEmpty) {
      throw const OlmFailure('NEW_DEVICE_NOT_AUTHORIZED');
    }
    final snap = await storage.read(accountId);
    if (snap.state != null) throw const OlmFailure('DEVICE_ALREADY_EXISTS');
    final r = await rust.call('create');
    final next = _empty(deviceId, requiredString(r['accountPickle']));
    await storage.commit(accountId, snap, next);
    return {'deviceId': deviceId, ...asMap(r['identity'])};
  });

  /// Only accepts the authenticated, decrypted record exported in memory from
  /// the frozen old installation. All sessions must have unambiguous provenance.
  /// expectedIdentity is from an independent authenticated device record.
  Future<JsonMap> importLegacy({
    required JsonMap record,
    required String expectedDeviceId,
    required String expectedCurve,
    required String expectedEd,
    required bool oldWriterStopped,
    required bool authenticatedExport,
    LegacyOutboundSessionProof? outboundProof,
  }) => _run(() async {
    if (!oldWriterStopped || !authenticatedExport) {
      throw const OlmFailure('LEGACY_EXPORT_NOT_AUTHENTICATED_OR_FROZEN');
    }
    final snap = await storage.read(accountId);
    if (snap.state != null) throw const OlmFailure('DEVICE_ALREADY_EXISTS');
    if (record['deviceId'] != expectedDeviceId || expectedDeviceId.isEmpty) {
      throw const OlmFailure('LEGACY_DEVICE_MISMATCH');
    }
    final r = await rust.call('inspect', {
      'accountPickle': record['accountPickle'],
    });
    final id = asMap(r['identity']);
    if (id['curve25519'] != expectedCurve || id['ed25519'] != expectedEd) {
      throw const OlmFailure('LEGACY_IDENTITY_MISMATCH');
    }
    final next = _empty(expectedDeviceId, requiredString(r['accountPickle']));
    final known = asMap(record['knownIdentities'] ?? {});
    final legacySessions = asMap(record['sessions'] ?? {});
    final bindings = <String, JsonMap>{};
    for (final e in known.entries) {
      final item = asMap(e.value);
      final d = requiredString(item['deviceId']);
      final p = await rust.call('validateIdentity', item);
      final binding = {'peerId': e.key, 'deviceId': d, ...p};
      final legacyKey = '${e.key}:$d';
      if (bindings.containsKey(legacyKey)) {
        throw const OlmFailure('LEGACY_SESSION_BINDING_AMBIGUOUS');
      }
      bindings[legacyKey] = binding;
    }
    final sessions = <String, Object?>{}, active = <String, Object?>{};
    for (final e in legacySessions.entries) {
      final binding = bindings[e.key];
      if (binding == null) {
        throw const OlmFailure('LEGACY_SESSION_BINDING_REQUIRED');
      }
      final s = await rust.call('inspectSession', {'sessionPickle': e.value});
      final sid = requiredString(s['sessionId']);
      final initiator = requiredString(s['initiatorCurve']);
      if (initiator == expectedCurve) {
        if (outboundProof == null ||
            !await outboundProof(
              sid,
              requiredString(binding['peerId']),
              requiredString(binding['deviceId']),
              requiredString(binding['curve25519']),
              requiredString(binding['ed25519']),
              requiredString(s['oneTimeKey']),
            )) {
          throw const OlmFailure('LEGACY_OUTBOUND_PROVENANCE_REQUIRED');
        }
      } else if (initiator != binding['curve25519']) {
        throw const OlmFailure('LEGACY_SESSION_IDENTITY_MISMATCH');
      }
      if (sessions.containsKey(sid)) {
        throw const OlmFailure('LEGACY_SESSION_DUPLICATE');
      }
      sessions[sid] = {
        'peer': binding['peerId'],
        'device': binding['deviceId'],
        'curve': binding['curve25519'],
        'ed': binding['ed25519'],
        'pickle': s['sessionPickle'],
      };
      active[_key(
            requiredString(binding['peerId']),
            requiredString(binding['deviceId']),
          )] =
          sid;
    }
    // Original source auto-overwrote known identities. Do not import them as
    // trusted merely because they exist. Keep provenance, require fresh confirmation.
    next['sessions'] = sessions;
    next['active'] = active;
    // Preserve legacy verification metadata under encryption for audit, not trust.
    next['legacyVerified'] = asMap(record['verified'] ?? {});
    next['legacyKnownIdentities'] = known;
    await storage.commit(accountId, snap, next);
    return {'deviceId': expectedDeviceId, ...id};
  });

  Future<JsonMap> ensureDevice() =>
      _run(() async => _identity((await _require()).state!));

  Future<JsonMap> prepareKeyUpload() => _run(() async {
    final snap = await _require(), s = snap.state!;
    if (s['pendingUpload'] != null) return asMap(s['pendingUpload']);
    final r = await rust.call('prepare', {'accountPickle': s['accountPickle']});
    s['accountPickle'] = r['accountPickle'];
    final body = <String, Object?>{
      'deviceId': s['deviceId'],
      'identityKey': r['identity'],
      'oneTimeKeys': r['oneTimeKeys'],
      if (r['fallbackKey'] != null) 'fallbackKey': r['fallbackKey'],
    };
    s['pendingUpload'] = body;
    await storage.commit(accountId, snap, s);
    return body;
  });
  Future<void> markKeysPublished() => _run(() async {
    final snap = await _require(), s = snap.state!;
    if (s['pendingUpload'] == null) {
      throw const OlmFailure('NO_PENDING_KEY_UPLOAD');
    }
    final r = await rust.call('publish', {'accountPickle': s['accountPickle']});
    s['accountPickle'] = r['accountPickle'];
    s['pendingUpload'] = null;
    await storage.commit(accountId, snap, s);
  });

  Future<void> _observe(String peer, PeerDevice d, JsonMap s) async {
    if (peer.isEmpty || d.deviceId.isEmpty) {
      throw const OlmFailure('INVALID_PEER');
    }
    await rust.call('validateIdentity', d.identity);
    final k = _key(peer, d.deviceId);
    final previous = _map(s, 'pins')[k];
    final prior = previous == null ? null : asMap(previous);
    final legacy = s['legacyKnownIdentities'] is Map
        ? asMap(s['legacyKnownIdentities'])[peer]
        : null;
    final legacyPeer = legacy is Map ? asMap(legacy) : null;
    final old =
        prior?['ed25519'] as String? ??
        (legacyPeer?['deviceId'] == d.deviceId
            ? (legacyPeer?['ed25519'] as String?)
            : null) ??
        '';
    _observed[k] = d;
    if (prior == null ||
        old != d.ed25519 ||
        prior['curve25519'] != d.curve25519) {
      _changes.add(
        KeyChange(
          peer,
          d.deviceId,
          old,
          d.ed25519,
          previousCurve25519:
              (prior?['curve25519'] as String?) ??
              (legacyPeer?['deviceId'] == d.deviceId
                  ? (legacyPeer?['curve25519'] as String?)
                  : null),
          nextCurve25519: d.curve25519,
        ),
      );
      throw const OlmFailure('IDENTITY_CONFIRMATION_REQUIRED');
    }
  }

  /// Allows the UI to display a directory identity before the explicit trust action.
  Future<void> observePeerKeys(String peer, List<PeerDevice> devices) =>
      _run(() async {
        final s = (await _require()).state!;
        OlmFailure? pending;
        for (final d in devices) {
          try {
            await _observe(peer, d, s);
          } on OlmFailure catch (e) {
            if (e.code != 'IDENTITY_CONFIRMATION_REQUIRED') rethrow;
            pending = e;
          }
        }
        if (pending != null) throw pending;
      });

  Future<void> trustIdentity(String peer, String device, String ed) => _run(
    () async {
      final snap = await _require(), s = snap.state!;
      final k = _key(peer, device), candidate = _observed[k];
      if (candidate == null || candidate.ed25519 != ed) {
        throw const OlmFailure('IDENTITY_NOT_OBSERVED');
      }
      final pins = _map(s, 'pins'), active = _map(s, 'active');
      final old = pins[k] == null ? null : asMap(pins[k]);
      final rawLegacy = s['legacyKnownIdentities'] is Map
          ? asMap(s['legacyKnownIdentities'])[peer]
          : null;
      final legacy = rawLegacy is Map ? asMap(rawLegacy) : null;
      final baseline = old ?? (legacy?['deviceId'] == device ? legacy : null);
      // Existing safety-number API authenticates Ed only. A curve-only change
      // cannot be approved by the same Ed string; require signed device proof
      // and a separate explicit verified rebind, not a silent trust operation.
      if (baseline?['ed25519'] == ed &&
          baseline?['curve25519'] != candidate.curve25519) {
        throw const OlmFailure('CURVE_CHANGED_WITHOUT_ED_PROOF');
      }
      // Never reuse an old ratchet with a changed identity.
      final sid = active[k];
      if (sid != null) {
        final previous = asMap(_map(s, 'sessions')[sid]);
        if (previous['curve'] != candidate.curve25519 ||
            previous['ed'] != candidate.ed25519) {
          active.remove(k);
        }
      }
      if (old != null &&
          (old['curve25519'] != candidate.curve25519 ||
              old['ed25519'] != candidate.ed25519)) {
        active.remove(k);
      }
      pins[k] = candidate.identity;
      s['pins'] = pins;
      s['active'] = active;
      await storage.commit(accountId, snap, s);
    },
  );
  Future<String> safetyNumber(String peerEd) => _run(() async {
    final my = await _identity((await _require()).state!);
    final r = await rust.call('safety', {'a': my['ed25519'], 'b': peerEd});
    return requiredString(r['number']);
  });

  Future<JsonMap> encrypt(
    String peer,
    List<PeerDevice> devices,
    JsonMap payload,
  ) => _run(() async {
    if (devices.isEmpty) throw const OlmFailure('NO_PEER_KEYS');
    final snap = await _require(), s = snap.state!;
    final unique = <String>{};
    OlmFailure? pending;
    for (final d in devices) {
      if (!unique.add(d.deviceId)) throw const OlmFailure('DUPLICATE_DEVICE');
      try {
        await _observe(peer, d, s);
      } on OlmFailure catch (e) {
        if (e.code != 'IDENTITY_CONFIRMATION_REQUIRED') rethrow;
        pending = e;
      }
    }
    if (pending != null) throw pending;
    final entries = <JsonMap>[],
        sessions = _map(s, 'sessions'),
        active = _map(s, 'active');
    for (final d in devices) {
      final k = _key(peer, d.deviceId), sid = active[k];
      final current = sid == null ? null : asMap(sessions[sid]);
      if (current != null &&
          (current['curve'] != d.curve25519 || current['ed'] != d.ed25519)) {
        throw const OlmFailure('SESSION_IDENTITY_MISMATCH');
      }
      final otk = d.oneTimeKey ?? d.fallbackKey;
      if (current == null && (otk == null || otk.isEmpty)) {
        throw const OlmFailure('NO_PREKEY');
      }
      final r = await rust.call('encrypt', {
        'accountPickle': s['accountPickle'],
        'sessionPickle': current?['pickle'],
        'peerCurve': d.curve25519,
        'oneTimeKey': otk,
        'plaintext': jsonEncode(payload),
      });
      s['accountPickle'] = r['accountPickle'];
      final id = requiredString(r['sessionId']);
      sessions[id] = {
        'peer': peer,
        'device': d.deviceId,
        'curve': d.curve25519,
        'ed': d.ed25519,
        'pickle': r['sessionPickle'],
      };
      active[k] = id;
      // Match the historical serializer before committing a new send. Rust
      // map iteration order can put body before type. Never rewrite retries.
      final result = asMap(r['result']);
      if (result.length != 2 ||
          result['type'] is! int ||
          (result['type'] != 0 && result['type'] != 1)) {
        throw const OlmFailure('INVALID_ENCRYPTED_ENVELOPE');
      }
      entries.add({
        'deviceId': d.deviceId,
        'type': result['type'],
        'body': requiredString(result['body']),
        'sessionId': id,
      });
    }
    s['sessions'] = sessions;
    s['active'] = active;
    await storage.commit(accountId, snap, s);
    return {
      'ciphertext': jsonEncode({'v': 1, 'envelopes': entries}),
      'senderDeviceId': s['deviceId'],
    };
  });

  int _type(Object? value) {
    if (value == 0 || value == '0' || value == 'olm.prekey') return 0;
    if (value == 1 || value == '1' || value == 'olm.message') return 1;
    throw const OlmFailure('INVALID_MESSAGE_TYPE');
  }

  Future<JsonMap> decrypt(String sender, String ciphertext) => _run(() async {
    final snap = await _require(), s = snap.state!;
    if (!isLegacyOlmEnvelope(ciphertext)) {
      throw const OlmFailure('INVALID_ENVELOPE');
    }
    final envelope = asMap(jsonDecode(ciphertext));
    final raw = envelope['envelopes'];
    if (envelope['v'] != 1 || raw is! List) {
      throw const OlmFailure('INVALID_ENVELOPE');
    }
    final entries = raw
        .map(asMap)
        .where((e) => e['deviceId'] == s['deviceId'])
        .toList();
    if (entries.isEmpty) throw const OlmFailure('NOT_FOR_DEVICE');
    if (entries.length != 1) {
      throw const OlmFailure('DUPLICATE_DEVICE_ENVELOPE');
    }
    final e = entries.single, sid = requiredString(e['sessionId']);
    final msg = {'type': _type(e['type']), 'body': requiredString(e['body'])};
    final receiptKey = requiredString(
      (await rust.call('hash', {
        'input': jsonEncode([sender, ciphertext]),
      }))['hash'],
    );
    final sessions = _map(s, 'sessions'),
        active = _map(s, 'active'),
        pins = _map(s, 'pins');
    final current = sessions[sid] == null ? null : asMap(sessions[sid]);
    if (current != null && current['peer'] != sender) {
      throw const OlmFailure('SENDER_MISMATCH');
    }
    final authoritative = directory;
    if (authoritative == null) {
      throw const OlmFailure('PEER_DIRECTORY_REQUIRED');
    }
    final peerKeys = await authoritative(sender);
    if (peerKeys.isEmpty) throw const OlmFailure('NO_PEER_KEYS');
    PeerDevice selected;
    if (current != null) {
      final matches = peerKeys
          .where((d) => d.deviceId == current['device'])
          .toList();
      if (matches.length != 1) throw const OlmFailure('SENDER_DEVICE_UNKNOWN');
      selected = matches.single;
    } else {
      if (msg['type'] != 0) throw const OlmFailure('SESSION_REQUIRED');
      final info = await rust.call('inspectPrekey', {'message': msg});
      if (info['sessionId'] != sid) throw const OlmFailure('SESSION_MISMATCH');
      final matches = peerKeys
          .where((d) => d.curve25519 == info['curve25519'])
          .toList();
      if (matches.length != 1) throw const OlmFailure('SENDER_DEVICE_UNKNOWN');
      selected = matches.single;
    }
    await _observe(sender, selected, s);
    final k = _key(sender, selected.deviceId);
    if (!pins.containsKey(k)) {
      throw const OlmFailure('IDENTITY_CONFIRMATION_REQUIRED');
    }
    if (current != null &&
        (current['curve'] != selected.curve25519 ||
            current['ed'] != selected.ed25519)) {
      throw const OlmFailure('SESSION_IDENTITY_MISMATCH');
    }
    final cached = await storage.readReceipt(accountId, receiptKey);
    if (cached != null) return cached;
    final r = await rust.call('decrypt', {
      'accountPickle': s['accountPickle'],
      'sessionPickle': current?['pickle'],
      'peerCurve': selected.curve25519,
      'sessionId': sid,
      'message': msg,
    });
    final payload = asMap(jsonDecode(requiredString(r['result'])));
    s['accountPickle'] = r['accountPickle'];
    sessions[sid] = {
      'peer': sender,
      'device': selected.deviceId,
      'curve': selected.curve25519,
      'ed': selected.ed25519,
      'pickle': r['sessionPickle'],
    };
    active[k] = sid;
    s['sessions'] = sessions;
    s['active'] = active;
    await storage.commit(
      accountId,
      snap,
      s,
      receiptId: receiptKey,
      receiptPayload: payload,
    );
    return payload;
  });
}
