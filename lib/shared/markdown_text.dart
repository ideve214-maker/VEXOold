import 'package:flutter/material.dart';

/// 轻量 Markdown 渲染（帖子/评论正文）：标题、粗体、斜体、删除线、
/// 行内代码、代码块、引用、无序/有序列表、链接文字。
/// 不引第三方包；未知语法原样显示，绝不吞字。
class MarkdownText extends StatelessWidget {
  const MarkdownText(
    this.text, {
    super.key,
    this.style = const TextStyle(fontSize: 16, height: 1.5),
    this.overflow,
  });
  final String text;
  final TextStyle style;
  final TextOverflow? overflow;

  /// 去掉 Markdown 标记后的纯文本（高度估算/翻译判断用）。
  static String plain(String input) {
    var s = input.replaceAll(RegExp(r'^```[^\n]*$', multiLine: true), '');
    s = s.replaceAllMapped(
      RegExp(r'^#{1,6}\s+', multiLine: true),
      (_) => '',
    );
    s = s.replaceAllMapped(RegExp(r'^>\s?', multiLine: true), (_) => '');
    s = s.replaceAllMapped(
      RegExp(r'^(\s*)[-*+]\s+', multiLine: true),
      (m) => '${m[1]}• ',
    );
    s = s.replaceAllMapped(
      RegExp(r'\[([^\]\n]+)\]\([^)\n]+\)'),
      (m) => m[1]!,
    );
    s = s.replaceAllMapped(RegExp(r'\*\*([^*\n]+)\*\*'), (m) => m[1]!);
    s = s.replaceAllMapped(RegExp(r'__([^_\n]+)__'), (m) => m[1]!);
    s = s.replaceAllMapped(RegExp(r'~~([^~\n]+)~~'), (m) => m[1]!);
    s = s.replaceAllMapped(RegExp(r'`([^`\n]+)`'), (m) => m[1]!);
    s = s.replaceAllMapped(
      RegExp(r'(?<![\w*])\*([^*\n]+)\*(?![\w*])'),
      (m) => m[1]!,
    );
    return s;
  }

  static bool hasMarkdown(String input) => plain(input) != input;

  List<TextSpan> _inline(String line, TextStyle base) {
    final spans = <TextSpan>[];
    final pattern = RegExp(
      r'(\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)|\*[^*\n]+\*)',
    );
    var pos = 0;
    for (final m in pattern.allMatches(line)) {
      if (m.start > pos) {
        spans.add(TextSpan(text: line.substring(pos, m.start), style: base));
      }
      final raw = m[0]!;
      if (raw.startsWith('**') || raw.startsWith('__')) {
        spans.add(TextSpan(
          text: raw.substring(2, raw.length - 2),
          style: base.copyWith(fontWeight: FontWeight.bold),
        ));
      } else if (raw.startsWith('~~')) {
        spans.add(TextSpan(
          text: raw.substring(2, raw.length - 2),
          style: base.copyWith(decoration: TextDecoration.lineThrough),
        ));
      } else if (raw.startsWith('`')) {
        spans.add(TextSpan(
          text: raw.substring(1, raw.length - 1),
          style: base.copyWith(fontFamily: 'monospace'),
        ));
      } else if (raw.startsWith('[')) {
        final close = raw.indexOf(']');
        spans.add(TextSpan(
          text: raw.substring(1, close),
          style: base.copyWith(
            color: const Color(0xFF2D88FF),
            decoration: TextDecoration.underline,
          ),
        ));
      } else {
        spans.add(TextSpan(
          text: raw.substring(1, raw.length - 1),
          style: base.copyWith(fontStyle: FontStyle.italic),
        ));
      }
      pos = m.end;
    }
    if (pos < line.length) {
      spans.add(TextSpan(text: line.substring(pos), style: base));
    }
    return spans;
  }

  @override
  Widget build(BuildContext context) {
    if (!hasMarkdown(text)) {
      return Text(text, style: style, overflow: overflow);
    }
    final spans = <TextSpan>[];
    final lines = text.split('\n');
    var inCode = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (i > 0) spans.add(const TextSpan(text: '\n'));
      if (line.trimLeft().startsWith('```')) {
        inCode = !inCode;
        continue;
      }
      if (inCode) {
        spans.add(TextSpan(
          text: line,
          style: style.copyWith(fontFamily: 'monospace'),
        ));
        continue;
      }
      var base = style;
      final heading = RegExp(r'^#{1,6}\s+').firstMatch(line);
      if (heading != null) {
        line = line.substring(heading.end);
        base = style.copyWith(fontWeight: FontWeight.bold);
      } else if (line.startsWith('>')) {
        line = line.replaceFirst(RegExp(r'^>\s?'), '');
        base = style.copyWith(color: const Color(0xFF9AA3B2));
        spans.add(TextSpan(text: '│ ', style: base));
      } else {
        final bullet = RegExp(r'^(\s*)[-*+]\s+').firstMatch(line);
        if (bullet != null) {
          line = '${bullet[1]}• ${line.substring(bullet.end)}';
        }
      }
      spans.addAll(_inline(line, base));
    }
    return RichText(
      text: TextSpan(children: spans),
      overflow: overflow ?? TextOverflow.clip,
    );
  }
}
