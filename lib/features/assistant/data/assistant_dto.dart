import 'package:flutter/foundation.dart';

import '../../profile/data/profile_dto.dart';

/// AI 助手/翻译 DTO（阶段6）。照 79b_ai.js 实读：
/// translate 请求 {text}（截断 2000 字），回 {text,to}；
/// ask 请求 {question,history[{role,text}]（最近6条）,lang}，
/// 回 {answer,source}，问题上限 300 字，本地历史保留 40 条。
/// TODO assistant/faq 未在旧源码/API清单出现，字段待脱敏样本定型，
/// 解析按 {items:[{question,answer}]} 容错，不编造内容。

const assistantQuestionMaxRunes = 300;
const translateMaxRunes = 2000;
const assistantHistoryKeep = 40;
const assistantHistorySend = 6;

String truncateRunes(String text, int maxRunes) {
  final runes = text.runes;
  if (runes.length <= maxRunes) return text;
  return String.fromCharCodes(runes.take(maxRunes));
}

@immutable
class AssistantMessage {
  const AssistantMessage({
    required this.role,
    required this.text,
    this.source = '',
  });
  final String role; // user / assistant
  final String text;
  final String source;
  bool get isUser => role == 'user';
  Map<String, dynamic> toHistoryJson() => {'role': role, 'text': text};
}

@immutable
class TranslateResult {
  const TranslateResult({required this.text, this.to});
  final String text;
  final String? to;
  factory TranslateResult.fromJson(Map<String, dynamic> json) =>
      TranslateResult(
        text: profileStrOrNull(json['text']) ?? '',
        to: profileStrOrNull(json['to']),
      );
}

@immutable
class AssistantFaqItem {
  const AssistantFaqItem({required this.question, required this.answer});
  final String question;
  final String answer;
  factory AssistantFaqItem.fromJson(Map<String, dynamic> json) =>
      AssistantFaqItem(
        question: profileStrOrNull(json['question']) ?? '',
        answer: profileStrOrNull(json['answer']) ?? '',
      );
}

/// 翻译场景：私聊原文禁止走服务器翻译接口（阶段5发布阻断项）。
enum TranslateScene { post, groupChat, privateChat, other }

class PrivateChatTranslateRejected implements Exception {
  const PrivateChatTranslateRejected();
  @override
  String toString() =>
      'PrivateChatTranslateRejected: 私聊原文不发送服务器翻译，待端侧翻译';
}
