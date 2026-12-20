import 'package:client/core/network/api_client.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('HTTPS only, same server', () {
    expect(ApiClient.validatePath('/api/posts', {'feed': 'rec'}).origin, apiOrigin);
  });
  test('reject management, URL and query credentials', () {
    for (final path in [
      'http://47.239.0.90/api/posts', 'https://other.example/api/posts',
      '/api/admin/users', '/api/../admin', '/api/posts?token=secret',
      '/api/%2e%2e/admin', '/api/posts#secret', '/api//evil'
    ]) {
      expect(() => ApiClient.validatePath(path, {}), throwsArgumentError);
    }
    expect(() => ApiClient.validatePath('/api/posts', {'token': 'secret'}), throwsArgumentError);
  });
}
