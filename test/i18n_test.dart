import 'package:client/core/i18n/i18n.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  tearDown(() => i18nEnglish = false);
  test('中文模式原样', () {
    i18nEnglish = false;
    expect(tr('首页'), '首页');
  });
  test('英文模式翻界面文字，用户内容不动', () {
    i18nEnglish = true;
    expect(tr('聊天'), 'Chat');
    expect(tr('3分钟前'), '3 min ago');
    expect(tr('这是一段用户写的话'), '这是一段用户写的话');
  });
  test('带插值模板：参数含中文也翻界面部分', () {
    i18nEnglish = true;
    expect(trf('订单 {0}', [42]), 'Order 42');
    expect(trf('举报 {0}', ['小明']), 'Report 小明');
    expect(trf('{0}人报名{1}', [3, ' / cap 10']), '3 signed up / cap 10');
    i18nEnglish = false;
    expect(trf('订单 {0}', [42]), '订单 42');
  });
}
