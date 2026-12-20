import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/authenticated_client.dart';
import '../../profile/data/profile_dto.dart';
import 'assistant_dto.dart';

abstract interface class AssistantRepository {
  Future<AssistantMessage> ask({
    required String question,
    required List<AssistantMessage> history,
    required String lang,
  });
  Future<List<AssistantFaqItem>> fetchFaq({String lang = 'zh'});

  /// [scene] 为 privateChat 时接口层直接拒绝，不发请求。
  /// TODO 私聊端侧翻译方案待阶段5定版。
  Future<TranslateResult> translate(
    String text, {
    required TranslateScene scene,
    String? to,
  });
}

class HttpAssistantRepository implements AssistantRepository {
  HttpAssistantRepository(this._client);
  final AuthenticatedClient _client;

  Map<String, dynamic> _ok(ApiReply reply) {
    if (!reply.ok) {
      throw ApiFailure(reply.status, reply.errorCode ?? 'HTTP_${reply.status}');
    }
    return reply.json;
  }

  @override
  Future<AssistantMessage> ask({
    required String question,
    required List<AssistantMessage> history,
    required String lang,
  }) async {
    final json = _ok(await _client.post('/api/assistant/ask', body: {
      'question': question,
      'history': [
        for (final m in history.length > assistantHistorySend
            ? history.sublist(history.length - assistantHistorySend)
            : history)
          m.toHistoryJson(),
      ],
      'lang': lang,
    }));
    return AssistantMessage(
      role: 'assistant',
      text: profileStrOrNull(json['answer']) ?? '',
      source: profileStrOrNull(json['source']) ?? '',
    );
  }

  @override
  Future<List<AssistantFaqItem>> fetchFaq({String lang = 'zh'}) async {
    // TODO 路径/字段未在旧源码证实，待样本确认。
    final json = _ok(
      await _client.get('/api/assistant/faq', query: {'lang': lang}),
    );
    final items = json['items'] ?? json['faq'];
    return items is List
        ? [
            for (final e in items)
              if (e is Map)
                AssistantFaqItem.fromJson(Map<String, dynamic>.from(e)),
          ]
        : const [];
  }

  @override
  Future<TranslateResult> translate(
    String text, {
    required TranslateScene scene,
    String? to,
  }) async {
    if (scene == TranslateScene.privateChat) {
      throw const PrivateChatTranslateRejected();
    }
    final src = truncateRunes(text.trim(), translateMaxRunes);
    if (src.isEmpty) throw const ApiFailure(0, 'EMPTY_TEXT');
    final json = _ok(await _client.post('/api/ai/translate', body: {
      'text': src,
      if (to != null && to.isNotEmpty) 'to': to,
    }));
    return TranslateResult.fromJson(json);
  }
}

final assistantRepositoryProvider = Provider<AssistantRepository>(
  (ref) => HttpAssistantRepository(ref.watch(authenticatedClientProvider)),
);
