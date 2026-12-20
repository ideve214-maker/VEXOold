import '../../../chat/data/stage5/ciphertext_transport.dart';
import 'push_contract.dart';

/// Server's real endpoints must be explicitly confirmed, no defaults. Request
/// format below is PROPOSED, not an observed /api contract.
final class HttpsPushRegistration implements PushRegistrationPort {
  final CiphertextTransport transport;
  final String upsertPath, unregisterPath;
  final bool confirmed;
  HttpsPushRegistration(
    this.transport, {
    required this.upsertPath,
    required this.unregisterPath,
    this.confirmed = false,
  });
  void _check() {
    if (!confirmed) throw StateError('PUSH_REGISTRATION_SERVER_UNAVAILABLE');
  }

  @override
  Future<void> upsert({
    required String installationId,
    required PushCredential credential,
  }) async {
    _check();
    await transport.post(upsertPath, {
      'installationId': installationId,
      'platform': credential.platform.name,
      'credential': credential.value,
    });
  }

  @override
  Future<void> unregister({required String installationId}) async {
    _check();
    await transport.post(unregisterPath, {'installationId': installationId});
  }
}
