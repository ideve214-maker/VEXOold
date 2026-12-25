import 'package:client/features/chat/data/e2ee_engine.dart';
import 'package:client/features/safety/data/export_decrypt.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('导出私聊能解写明文、不能解保留密文标注', () async {
    final engine = FakeE2eeEngine();
    final env = await engine.encrypt(
      peerId: '2',
      peerKeys: const [
        ClaimedDeviceKey(
          deviceId: 'dv_fake0001',
          identityKey: DeviceIdentity(
            deviceId: 'dv_fake0001',
            curve25519: 'c',
            ed25519: 'e',
          ),
        ),
      ],
      payload: const E2eePayload.text('你好'),
    );
    final data = <String, dynamic>{
      'conversations': [
        {
          'messages': [
            {
              'id': '1',
              'author': {'id': 2},
              'encrypted': true,
              'ciphertext': env.ciphertext,
            },
            {
              'id': '2',
              'author': {'id': 2},
              'encrypted': true,
              'ciphertext': 'not-json',
            },
            {'id': '3', 'text': '群聊明文'},
          ],
        },
      ],
    };
    await decryptExportOnClient(data, engine);
    final msgs =
        ((data['conversations'] as List).first as Map)['messages'] as List;
    expect(msgs[0]['plaintextExport'], '你好');
    expect(msgs[0]['decryptedOnClient'], true);
    expect(msgs[1]['decryptedOnClient'], false);
    expect(msgs[1]['decryptError'], isNotNull);
    expect(msgs[1]['ciphertext'], 'not-json');
    expect(msgs[2].containsKey('decryptedOnClient'), false);
    expect(data['e2eeDecryptedOnClient'], true);
  });
}
