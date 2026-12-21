import 'receiver_probe.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:client/features/chat/data/stage5/integration/providers.dart';
import 'package:client/features/chat/data/stage5/integration/runtime.dart';
import 'contract_probe.dart';
import 'sse_probe.dart';

void main() {
  test('SSE-only receiver and controller attachment', runReceiverProbe);
  test('default scope creates no network or crypto objects', () {
    final c = ProviderContainer();
    addTearDown(c.dispose);
    const f = Stage5Flags();
    expect([
      f.olm,
      f.send,
      f.migration,
      f.push,
      f.sse,
      f.mobileJim,
      f.privateContractVerified,
      f.private.encryptedAttachments,
      f.private.encryptedForwards,
      f.private.messageRequests,
      f.private.messageRequestContractVerified,
    ], everyElement(isFalse));
    expect(c.read(stage5AccountProvider), isNull);
    expect(c.read(stage5ReceiverProvider), isNull);
    expect(c.read(privateCiphertextClientProvider), isNull);
    expect(c.read(stage5PushProvider), isNull);
  });
  test('DTO and disabled actions', runContractProbe);
  test('Dio SSE synthetic adapter', runSseProbe);
}
