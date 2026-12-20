import '../chat_dto.dart';
import '../juggleim_adapter.dart';
import 'sse_http_juggle_im_adapter.dart';

/// Local result of existing GET /api/im/token, not an invented API response.
final class ImTokenOutcome {
  final int status;
  final ImCredentials? credentials;
  const ImTokenOutcome(this.status, this.credentials);
}

/// SDK receive path is optional; SSE remains canonical. No sending method here.
final class ImReceiverCoordinator {
  final Future<ImTokenOutcome> Function() getImToken;
  final JuggleImAdapter? mobileOrVendorSdk;
  final SseHttpJuggleImAdapter sse;
  ImReceiverCoordinator({
    required this.getImToken,
    required this.sse,
    this.mobileOrVendorSdk,
  });
  Future<void> start({required bool windowsSseOnly}) async {
    if (windowsSseOnly) {
      await sse.startSseOnly();
      return;
    }
    final outcome = await getImToken();
    if (outcome.status == 503) {
      await sse.startSseOnly();
      return;
    }
    if (outcome.status != 200 || outcome.credentials == null) {
      throw StateError('IM_CREDENTIALS_UNAVAILABLE');
    }
    await sse.startSseOnly();
    final sdk = mobileOrVendorSdk;
    if (sdk == null) return;
    try {
      await sdk.connect(outcome.credentials!);
    } catch (_) {
      // Keep receive-only SSE; do not claim native SDK connected.
      await sdk.disconnect();
    }
  }

  Future<void> stop() async {
    try {
      await mobileOrVendorSdk?.disconnect();
    } finally {
      await sse.disconnect();
    }
  }
}
