import 'dart:async';
import 'dart:io';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../../chat_dto.dart';
import '../../e2ee_engine.dart';
import '../../events_client.dart';
import '../../juggleim_adapter.dart';
import '../juggle_mobile_sdk_port.dart';
import '../juggle_mobile_message_projection.dart';
import '../jim_adapter_codec.dart';
import '../native_juggle_im_adapter.dart';
import '../sse_http_juggle_im_adapter.dart';
import '../legacy_sse_projection.dart';
import '../private_ciphertext_client.dart';
import '../ciphertext_transport.dart';
import 'runtime.dart';
import 'database.dart';
import 'events_mapping.dart';
import 'sse.dart';
import 'push_wiring.dart';

/// Only the production root supplies an account and DB. Missing authenticated
/// services stay closed, without reaching platform plugins.
final class Stage5Services {
  final Stage5Flags flags;
  // TODO verify VEXO content registration, SDK storage and logging on devices.
  final bool mobileContractVerified;
  final Future<String> Function(String account)? token, keyId;
  final String? Function(String account)? readToken;
  final Future<List<ClaimedDeviceKey>> Function(String account, String peer)?
  directory;
  final ConversationPrivacy Function(String cid)? classify;
  final String? Function(String peer)? directConversationId;
  final MobileJimCredentials Function(ImCredentials)? mobileCredentials;
  final FlutterSecureStorage secure;
  final PushSetup? push;
  final ({String upload, String download})? attachmentPaths;
  const Stage5Services({
    this.flags = const Stage5Flags(),
    this.mobileContractVerified = false,
    this.token,
    this.readToken,
    this.keyId,
    this.directory,
    this.classify,
    this.directConversationId,
    this.mobileCredentials,
    this.push,
    this.attachmentPaths,
    this.secure = const FlutterSecureStorage(),
  });
}

final stage5ServicesProvider = Provider<Stage5Services>(
  (_) => const Stage5Services(),
);
final stage5AccountIdProvider = Provider<String?>((_) => null);
final stage5OwnerProvider = Provider<Stage5DatabaseOwner?>((_) => null);
final stage5AccountProvider = Provider<Stage5Account?>((ref) {
  final id = ref.watch(stage5AccountIdProvider);
  if (id == null || id.isEmpty) return null;
  final owner = ref.watch(stage5OwnerProvider);
  if (owner == null) return null;
  final s = ref.watch(stage5ServicesProvider);
  var live = true;
  final a = Stage5Account(
    AccountConfig(
      id: id,
      run: owner.withStage5Database,
      secure: s.secure,
      isCurrent: (v) =>
          live && v == id && ref.read(stage5AccountIdProvider) == v,
      flags: s.flags,
      pushBinding: s.push?.binding,
      attachmentPaths: s.attachmentPaths,
      readToken: s.readToken,
      accessToken:
          s.token ??
          (id) async =>
              s.readToken?.call(id) ?? (throw StateError('AUTH_REQUIRED')),
      selectedKeyId:
          s.keyId ?? (_) => throw E2eeException('DEVICE_BINDING_KEY_MISSING'),
      directory:
          s.directory ??
          (_, __) => throw E2eeException('PEER_DIRECTORY_REQUIRED'),
    ),
  );
  ref.onDispose(() {
    live = false;
    unawaited(a.close());
  });
  return a;
});
final privateCiphertextClientProvider = Provider<PrivateCiphertextClient?>((
  ref,
) {
  final a = ref.watch(stage5AccountProvider);
  if (a == null ||
      !a.config.flags.olm ||
      !a.config.flags.send ||
      !a.config.flags.privateContractVerified) {
    return null;
  }
  return a.privateClient;
});
final stage5IdentityChangesProvider =
    StreamProvider.autoDispose<IdentityKeyChanged>(
      (ref) =>
          ref.watch(stage5AccountProvider)?.engine.identityKeyChanges ??
          const Stream.empty(),
    );
final stage5PushProvider = Provider<AccountPush?>((ref) {
  final account = ref.watch(stage5AccountProvider),
      p = ref.watch(stage5ServicesProvider).push;
  if (account == null ||
      p == null ||
      !p.serverContractVerified ||
      p.accountId != account.config.id ||
      !account.config.flags.push) {
    return null;
  }
  final result = AccountPush(account, p);
  ref.onDispose(() {
    unawaited(
      result.close().catchError((Object _) {
        /* account may already be revoked */
      }),
    );
  });
  return result;
});

/// Await this before revoking the auth token. Never unbind with a new account token.
Future<void> stopStage5BeforeLogout(Ref container) async {
  final push = container.read(stage5PushProvider),
      receiver = container.read(stage5ReceiverProvider),
      account = container.read(stage5AccountProvider);
  try {
    await push?.close();
  } finally {
    try {
      await receiver?.close();
    } finally {
      await account?.close();
    }
  }
}

class EventFactories {
  final StreamResponse<SseConnection> connection;
  final EventsClient Function(SseTransport transport, Stage5Account account)
  client;
  final JimAdapterCodec Function(ConversationPrivacy Function(String)) codec;
  const EventFactories(this.connection, this.client, this.codec);
}

final stage5EventFactoriesProvider = Provider<EventFactories?>((_) => null);
final stage5EventsClientProvider = Provider<EventsClient?>((ref) {
  final a = ref.watch(stage5AccountProvider),
      f = ref.watch(stage5EventFactoriesProvider);
  if (a == null ||
      f == null ||
      !a.config.flags.sse ||
      ref.watch(stage5ServicesProvider).readToken == null) {
    return null;
  }
  final source = DioEventSource<SseConnection>(f.connection, () => a.active);
  final client = f.client(source.call, a);
  ref.onDispose(() {
    source.close();
    client.resetCursor();
    unawaited(client.dispose());
  });
  return client;
});
final stage5ReceiverProvider = Provider<Stage5Receiver?>((ref) {
  final client = ref.watch(stage5EventsClientProvider);
  if (client == null) return null;
  final s = ref.watch(stage5ServicesProvider),
      a = ref.watch(stage5AccountProvider)!;
  final codec = ref
      .watch(stage5EventFactoriesProvider)!
      .codec(s.classify ?? (_) => ConversationPrivacy.unknown);
  final windows = SseHttpJuggleImAdapter(eventsClient: client, codec: codec);
  MobileJuggleSdkPort? port;
  if ((Platform.isIOS || Platform.isAndroid) &&
      s.flags.mobileJim &&
      s.mobileContractVerified &&
      s.mobileCredentials != null &&
      s.directConversationId != null) {
    port = MobileJuggleSdkPort(
      mapCredentials: (credential) {
        if (!a.active || credential.userId != a.config.id) {
          throw StateError('ACCOUNT_CLOSED');
        }
        final mapped = s.mobileCredentials!(credential);
        if (mapped.servers.any((url) {
          final uri = Uri.tryParse(url);
          return uri == null ||
              uri.scheme != 'https' ||
              uri.host.isEmpty ||
              uri.origin != VexoCiphertextTransport.origin ||
              uri.userInfo.isNotEmpty ||
              uri.hasQuery ||
              uri.hasFragment ||
              url.contains(mapped.token);
        })) {
          throw StateError('IM_SERVER_NOT_HTTPS');
        }
        return mapped;
      },
      verified: s.mobileContractVerified,
      projectEncrypted: (m, r) => projectVerifiedMobileMessage(
        m,
        r,
        directConversationId: s.directConversationId!,
      ),
    );
  }
  final value = Stage5Receiver(a, client, codec, windows, port);
  ref.onDispose(() {
    unawaited(value.close().catchError((Object _) {}));
  });
  return value;
});

final class Stage5Receiver {
  final Stage5Account account;
  final EventsClient client;
  final JimAdapterCodec codec;
  final SseHttpJuggleImAdapter sse;
  final MobileJuggleSdkPort? port;
  late final NativeJuggleImAdapter? sdk = port == null
      ? null
      : NativeJuggleImAdapter(port!, codec);
  JuggleImAdapter get adapter => sdk ?? sse;
  Stage5Receiver(this.account, this.client, this.codec, this.sse, this.port);
  bool _closed = false, _started = false;
  int _generation = 0;
  String? lastError;
  Future<void>? _closing;

  /// SSE feeds the existing controller reducer once. The SSE-only adapter
  /// provides connection state and optional separate consumers. No startJim
  /// is performed in SSE-only mode, avoiding a duplicate controller subscription.
  Future<void> attach({
    required void Function(Stream<ServerEvent>) attachEvents,
    required FutureOr<void> Function() startJim,
  }) async {
    if (_closed || !account.active) return;
    final ticket = ++_generation;
    attachEvents(
      canonicalChatEvents(
        client,
        codec,
        () => !_closed && account.active && ticket == _generation,
      ),
    );
    if (_started) {
      if (sdk != null) await startJim();
      return;
    }
    _started = true;

    if (sdk == null) await sse.startSseOnly();
    if (_closed || !account.active) return;
    unawaited(
      client.start().catchError((Object _) {
        if (!_closed) {
          lastError = 'SSE_START_FAILED';
          client.stop();
        }
      }),
    );
    if (sdk != null) await startJim();
  }

  Future<void> close() => _closing ??= _close();
  Future<void> _close() async {
    _closed = true;
    client.stop();
    client.resetCursor();
    try {
      await sdk?.dispose();
    } finally {
      await sse.dispose();
      await port?.dispose();
    }
  }
}

void attachReceiver(
  Stage5Receiver r,
  void Function(Stream<ServerEvent>) attach,
  FutureOr<void> Function() start,
) {
  unawaited(
    r.attach(attachEvents: attach, startJim: start).catchError((Object _) {
      if (r.account.active) r.lastError = 'CHAT_RECEIVER_FAILED';
    }),
  );
}

void stopController(FutureOr<void> Function() stop) {
  unawaited(
    Future<void>.sync(stop).catchError((Object _) {
      /* already closing */
    }),
  );
}
