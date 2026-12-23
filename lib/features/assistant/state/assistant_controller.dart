import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../feed/state/post_entities.dart';
import '../data/assistant_dto.dart';
import '../data/assistant_repository.dart';

/// AI 助手状态层（阶段6），按账号隔离（旧版历史键 vexo_vxa_uid）。
/// 本地历史保留 40 条；提问失败保留用户问题并追加事实化错误回复
/// （79b_ai.js vxaAsk 同语义）。翻译结果按 key 缓存，私聊场景拒绝。
class AssistantController extends ChangeNotifier {
  AssistantController({
    required this.accountId,
    required AssistantRepository repository,
    this.lang = 'zh',
  }) : _repository = repository;
  final String accountId;
  final AssistantRepository _repository;
  final String lang;

  List<AssistantMessage> _messages = const [];
  List<AssistantFaqItem> _faq = const [];
  final Map<String, TranslateResult> _translations = {};
  bool _busy = false;
  String? _error;
  bool _disposed = false;

  List<AssistantMessage> get messages => _messages;
  List<AssistantFaqItem> get faq => _faq;
  bool get busy => _busy;
  String? get error => _error;
  TranslateResult? translation(String key) => _translations[key];

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }

  void _append(AssistantMessage message) {
    final next = [..._messages, message];
    _messages = List.unmodifiable(
      next.length > assistantHistoryKeep
          ? next.sublist(next.length - assistantHistoryKeep)
          : next,
    );
  }

  Future<bool> ask(String rawQuestion) async {
    final question = rawQuestion.trim();
    if (_busy || question.isEmpty) return false;
    if (question.runes.length > assistantQuestionMaxRunes) {
      _error = '问题最多 300 字';
      _notify();
      return false;
    }
    final history = _messages.length > assistantHistorySend
        ? _messages.sublist(_messages.length - assistantHistorySend)
        : _messages;
    _append(AssistantMessage(role: 'user', text: question));
    _busy = true;
    _error = null;
    _notify();
    try {
      final answer = await _repository.ask(
        question: question,
        history: history,
        lang: lang,
      );
      _append(answer);
      return true;
    } catch (e) {
      _append(const AssistantMessage(
        role: 'assistant',
        text: '暂时无法回答，请稍后再试',
        source: 'err',
      ));
      _error = e.toString();
      return false;
    } finally {
      _busy = false;
      _notify();
    }
  }

  Future<bool> loadFaq() async {
    try {
      _faq = List.unmodifiable(await _repository.fetchFaq(lang: lang));
      _error = null;
      _notify();
      return true;
    } catch (e) {
      _error = e.toString();
      _notify();
      return false;
    }
  }

  Future<TranslateResult?> translate(
    String key,
    String text, {
    required TranslateScene scene,
    String? to,
  }) async {
    final cached = _translations[key];
    if (cached != null) return cached;
    try {
      final result =
          await _repository.translate(text, scene: scene, to: to);
      _translations[key] = result;
      _error = null;
      _notify();
      return result;
    } catch (e) {
      _error = e.toString();
      _notify();
      return null;
    }
  }

  void clear() {
    _messages = const [];
    _translations.clear();
    _notify();
  }
}

final assistantControllerProvider =
    ChangeNotifierProvider<AssistantController>((ref) {
  return AssistantController(
    accountId: ref.watch(currentAccountIdProvider),
    repository: ref.watch(assistantRepositoryProvider),
  );
});

/// 自动翻译开关（照旧版首页顶栏「译」）：开后外文帖子自动翻译。
final autoTranslateProvider = StateProvider<bool>((ref) => false);

bool needsAutoTranslate(String text) {
  final t = text.replaceAll(RegExp(r'https?://\S+'), '')
      .replaceAll(RegExp(r'[@#][^\s#@]+'), '')
      .replaceAll(RegExp(r'[\s\d\p{P}\p{S}]', unicode: true), '');
  if (t.length < 2) return false;
  final han = RegExp(r'[\u3400-\u9fff]').allMatches(t).length;
  return han / t.length < 0.3;
}
