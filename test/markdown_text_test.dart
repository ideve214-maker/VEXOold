import 'package:client/shared/markdown_text.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('plain strips markdown markers', () {
    expect(MarkdownText.plain('**粗** *斜* `码` ~~删~~'), '粗 斜 码 删');
    expect(MarkdownText.plain('# 标题\n- 一\n- 二'), '标题\n• 一\n• 二');
    expect(MarkdownText.plain('[链接](https://example.com)'), '链接');
    expect(MarkdownText.plain('普通文本'), '普通文本');
    expect(MarkdownText.hasMarkdown('**粗**'), isTrue);
    expect(MarkdownText.hasMarkdown('普通文本'), isFalse);
  });

  testWidgets('renders without leaking markers', (tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(body: MarkdownText('**粗体**和普通')),
      ),
    );
    final rich = tester.widget<RichText>(find.byType(RichText));
    expect(rich.text.toPlainText(), '粗体和普通');
  });
}
