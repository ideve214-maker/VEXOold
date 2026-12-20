import 'dart:convert';
import 'dart:io';

import 'package:client/core/network/api_client.dart';
import 'package:dio/dio.dart';

/// 测试假传输：记录每次请求，按预置队列返回 ApiReply。
/// 不访问生产服务器，不用真实 token。
class FakeTransport {
  FakeTransport(this.replies);

  final List<Object> replies; // ApiReply 或 Exception
  final List<
    ({
      String method,
      String path,
      Map<String, Object?> query,
      Object? body,
      String? bearer,
    })
  >
  calls = [];

  Future<ApiReply> call(
    String method,
    String path, {
    Map<String, Object?> query = const {},
    Object? body,
    String? bearer,
    CancelToken? cancel,
  }) async {
    calls.add((
      method: method,
      path: path,
      query: Map.of(query),
      body: body,
      bearer: bearer,
    ));
    if (replies.isEmpty) throw StateError('FakeTransport 队列已空: $method $path');
    final next = replies.removeAt(0);
    if (next is Exception) throw next;
    return next as ApiReply;
  }
}

Map<String, dynamic> loadFixture(String name) {
  final file = File('test/fixtures/$name');
  return Map<String, dynamic>.from(jsonDecode(file.readAsStringSync()) as Map);
}

Map<String, dynamic> fixturePost(String key) {
  final all = loadFixture('post_contract.json');
  return Map<String, dynamic>.from(all[key] as Map);
}
