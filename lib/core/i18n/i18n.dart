import 'i18n_dict.dart';

/// 界面语言：简体中文 / English。照套壳版 11_i18n.js：只翻译应用自带
/// 界面文字，用户内容不翻；一段里还剩不认识的中文就整段保持原样。
bool i18nEnglish = false;

final _hasZh = RegExp(r'[\u3400-\u9fff]');

List<String>? _keys;
RegExp? _re;

void _init() {
  if (_keys != null) return;
  _keys = i18nEn.keys.where((k) => _hasZh.hasMatch(k)).toList()
    ..sort((a, b) => b.length.compareTo(a.length));
  _re = RegExp(_keys!.map(RegExp.escape).join('|'));
}

typedef _Pat = (RegExp, String Function(Match));

final List<_Pat> _patterns = [
  (RegExp(r'^(\d+)\s*分钟前$'), (m) => '${m[1]} min ago'),
  (RegExp(r'^(\d+)\s*小时前$'), (m) => '${m[1]} h ago'),
  (RegExp(r'^(\d+)\s*天前$'), (m) => '${m[1]} d ago'),
  (RegExp(r'^(\d+(?:\.\d+)?)\s*万$'),
      (m) => '${(double.parse(m[1]!) * 10).toStringAsFixed(0)}k'),
  (RegExp(r'^(\d+)\s*[位名]成员$'),
      (m) => '${m[1]}${m[1] == '1' ? ' member' : ' members'}'),
  (RegExp(r'^展开\s*(\d+)\s*条回复$'),
      (m) => 'Show ${m[1]}${m[1] == '1' ? ' more reply' : ' more replies'}'),
  (RegExp(r'^(\d+)\s*条回复$'),
      (m) => '${m[1]}${m[1] == '1' ? ' reply' : ' replies'}'),
  (RegExp(r'^(\d+)\s*天$'), (m) => '${m[1]}${m[1] == '1' ? ' day' : ' days'}'),
  (RegExp(r'^(\d+)\s*人$'),
      (m) => '${m[1]}${m[1] == '1' ? ' person' : ' people'}'),
  (RegExp(r'^(\d+)\s*次$'),
      (m) => '${m[1]}${m[1] == '1' ? ' time' : ' times'}'),
  (RegExp(r'^(\d+)\s*岁$'), (m) => '${m[1]} yrs'),
  (RegExp(r'^昨天\s*(\d{1,2}:\d{2})$'), (m) => 'Yesterday ${m[1]}'),
];

/// 英文模式下翻译界面文字；中文模式原样返回。
String tr(String s) {
  if (!i18nEnglish || !_hasZh.hasMatch(s)) return s;
  _init();
  final lead = RegExp(r'^\s*').firstMatch(s)![0]!;
  final trail = RegExp(r'\s*$').firstMatch(s)![0]!;
  final core = s.trim();
  final exact = i18nEn[core];
  if (exact != null) return '$lead$exact$trail';
  for (final (re, fn) in _patterns) {
    final m = re.firstMatch(core);
    if (m != null) return '$lead${fn(m)}$trail';
  }
  var lastEnd = -1;
  var glued = false;
  final out = core.replaceAllMapped(_re!, (m) {
    final k = m[0]!;
    // 两个词紧挨着：多半是用户句子，整段不翻（照套壳版）
    if (m.start == lastEnd &&
        m.start > 0 &&
        _hasZh.hasMatch(core[m.start - 1]) &&
        _hasZh.hasMatch(k[0])) {
      glued = true;
    }
    lastEnd = m.end;
    final v = i18nEn[k]!;
    final prev = m.start > 0 ? core[m.start - 1] : '';
    final next = m.end < core.length ? core[m.end] : '';
    final sp1 =
        RegExp(r'[A-Za-z0-9)\]）】」』]').hasMatch(prev) &&
                RegExp(r'^[A-Za-z0-9(]').hasMatch(v)
            ? ' '
            : '';
    final sp2 =
        RegExp(r'[A-Za-z0-9(（【「『]').hasMatch(next) &&
                RegExp(r'[A-Za-z0-9.)]$').hasMatch(v)
            ? ' '
            : '';
    return '$sp1$v$sp2';
  });
  final cleaned = out
      .replaceAll('：', ': ')
      .replaceAll('，', ', ')
      .replaceAll('。', '. ')
      .replaceAll('；', '; ')
      .replaceAll('（', ' (')
      .replaceAll('）', ') ')
      .replaceAll(RegExp(r'[「」“”]'), '"')
      .replaceAll('！', '! ')
      .replaceAll('？', '? ')
      .replaceAll('、', ', ')
      .replaceAll(RegExp(r'[ \t]{2,}'), ' ')
      .replaceAll(RegExp(r'[ \t]+([,.;:!?)])'), r'$1')
      .trim();
  if (glued || _hasZh.hasMatch(cleaned)) return s;
  return '$lead$cleaned$trail';
}
