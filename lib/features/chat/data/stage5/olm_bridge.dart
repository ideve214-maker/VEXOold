import 'dart:convert';

typedef JsonMap = Map<String, Object?>;
JsonMap asMap(Object? value) {
  if (value is! Map) throw const OlmFailure('INVALID_OBJECT');
  return Map<String, Object?>.from(value);
}

String requiredString(Object? value) {
  if (value is! String || value.isEmpty) {
    throw const OlmFailure('INVALID_STRING');
  }
  return value;
}

final class OlmFailure implements Exception {
  final String code;
  const OlmFailure(this.code);
  @override
  String toString() => code;
}

/// The callback must be the generated FRB function in production.
/// No substitute crypto implementation is provided.
final class RustOlmBridge {
  final Future<String> Function(String request) invoke;
  RustOlmBridge(this.invoke);

  Future<JsonMap> call(String op, [JsonMap data = const {}]) async {
    try {
      final response = asMap(
        jsonDecode(await invoke(jsonEncode({...data, 'op': op}))),
      );
      if (response['ok'] != true) {
        final code = response['error'];
        throw OlmFailure(
          code is String && RegExp(r'^[A-Z0-9_]{1,64}$').hasMatch(code)
              ? code
              : 'NATIVE_FAILURE',
        );
      }
      return asMap(response['value']);
    } on OlmFailure {
      rethrow;
    } catch (_) {
      throw const OlmFailure('NATIVE_BRIDGE_UNAVAILABLE');
    }
  }
}
