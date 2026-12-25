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
  (
    RegExp(r'^(\d+(?:\.\d+)?)\s*万$'),
    (m) => '${(double.parse(m[1]!) * 10).toStringAsFixed(0)}k',
  ),
  (
    RegExp(r'^(\d+)\s*[位名]成员$'),
    (m) => '${m[1]}${m[1] == '1' ? ' member' : ' members'}',
  ),
  (
    RegExp(r'^展开\s*(\d+)\s*条回复$'),
    (m) => 'Show ${m[1]}${m[1] == '1' ? ' more reply' : ' more replies'}',
  ),
  (
    RegExp(r'^(\d+)\s*条回复$'),
    (m) => '${m[1]}${m[1] == '1' ? ' reply' : ' replies'}',
  ),
  (RegExp(r'^(\d+)\s*天$'), (m) => '${m[1]}${m[1] == '1' ? ' day' : ' days'}'),
  (
    RegExp(r'^(\d+)\s*人$'),
    (m) => '${m[1]}${m[1] == '1' ? ' person' : ' people'}',
  ),
  (RegExp(r'^(\d+)\s*次$'), (m) => '${m[1]}${m[1] == '1' ? ' time' : ' times'}'),
  (RegExp(r'^(\d+)\s*岁$'), (m) => '${m[1]} yrs'),
  (RegExp(r'^昨天\s*(\d{1,2}:\d{2})$'), (m) => 'Yesterday ${m[1]}'),
];

/// 带插值的界面文字模板（{0}、{1}…为参数）。参数多为数字/名字等
/// 用户内容，整段过 tr 会被其中的中文挡住，故模板与参数分开处理。
const Map<String, String> _templatesEn = {
  ' / 上限 {0}': ' / cap {0}',
  '[草稿] {0}': '[Draft] {0}',
  '{0} 个选项 · {1}': '{0} options · {1}',
  '{0} 位好友': '{0} friends',
  '{0} 分钟前': '{0} min ago',
  '{0} 名成员': '{0} members',
  '{0} 天': '{0} days',
  '{0} 张媒体': '{0} media',
  '{0} 次曝光': '{0} impressions',
  '{0}{1} 人报名': '{0}{1} signed up',
  '{0}{1}月{2}日 {3}': '{0}{1}/{2} {3}',
  '{0}人报名{1}': '{0} signed up{1}',
  '{0}年': '{0}/',
  '{0}票': '{0} votes',
  '不看{0}的帖子': "Don't show posts from {0}",
  '为你找到 {0} 条匹配': 'Found {0} matches for you',
  '举报 {0}': 'Report {0}',
  '今天 {0}': 'Today {0}',
  '今日天气 {0}': "Today's weather {0}",
  '任务 {0}/{1}': 'Tasks {0}/{1}',
  '体感 {0}°': 'Feels like {0}°',
  '全部 {0}': 'All {0}',
  '共 {0} / {1} 条{2}': '{0} / {1} total{2}',
  '共 {0} 条': '{0} total',
  '共创项目 {0}': 'Projects {0}',
  '共同好友 {0}': '{0} mutual friends',
  '关注 {0}': 'Following {0}',
  '删除「{0}」后，频道消息全部移除。': 'Deleting "{0}" removes all its messages.',
  '到期 {0}': 'Expires {0}',
  '发现 {0}': 'Discover {0}',
  '回复 @{0}': 'Reply to @{0}',
  '回复：{0}': 'Reply: {0}',
  '好友 {0}': 'Friends {0}',
  '好友 · {0}': 'Friends · {0}',
  '安全号码\n{0}': 'Safety number\n{0}',
  '将「{0}」移出社区。': 'Remove "{0}" from the community.',
  '少推「{0}」类内容': 'Show less "{0}" content',
  '展开 {0} 条回复': 'Show {0} more replies',
  '已于 {0} 到期': 'Expired on {0}',
  '已加入 {0}': 'Joined {0}',
  '已投放 {0} / {1}': 'Delivered {0} / {1}',
  '已用 {0}{1} 次': 'Used {0}{1} times',
  '已隐藏会话 {0}': 'Hidden chats {0}',
  '帖子 {0}': 'Posts {0}',
  '开始 {0}': 'Starts {0}',
  '待审核申请 {0}': 'Pending requests {0}',
  '成员 {0}': 'Members {0}',
  '成员 {0}/{1}': 'Members {0}/{1}',
  '我的群昵称：{0}': 'My group nickname: {0}',
  '截止 {0}': 'Closes {0}',
  '技能交换 {0}': 'Skill exchange {0}',
  '报名名单 {0}': 'Sign-ups {0}',
  '拉黑 {0}？': 'Block {0}?',
  '拒绝原因：{0}': 'Rejection reason: {0}',
  '昨天 {0}': 'Yesterday {0}',
  '有 {0} 条新动态': '{0} new posts',
  '有人{0}': 'Someone {0}',
  '来自 {0}': 'From {0}',
  '标记好友 {0}': 'Tag friends {0}',
  '湿度 {0}%': 'Humidity {0}%',
  '照片 / 视频 {0}/{1}': 'Photos / videos {0}/{1}',
  '版本 {0}': 'Version {0}',
  '生效日期：{0}': 'Effective date: {0}',
  '用户 {0}': 'Users {0}',
  '申请 {0}': 'Requests {0}',
  '社区 {0}': 'Communities {0}',
  '粉丝 {0}': 'Followers {0}',
  '结束 {0}': 'Ends {0}',
  '群聊 · {0}人': 'Group · {0} people',
  '解散「{0}」后，社区、频道与成员关系全部移除。':
      'Dissolving "{0}" removes the community, its channels and members.',
  '订单 {0}': 'Order {0}',
  '设为{0}': 'Set as {0}',
  '评论 {0} · 收藏 {1} · 转帖 {2}': 'Comments {0} · Saved {1} · Reposts {2}',
  '语音 {0}秒': 'Voice {0}s',
  '负责人 {0}': 'Owner {0}',
  '账号  {0}\n设备  {1}': 'Account  {0}\nDevice  {1}',
  '赞 {0}': 'Likes {0}',
  '退出「{0}」后，频道消息不再显示。':
      'After leaving "{0}", its messages will no longer be shown.',
  '选项 {0}': 'Option {0}',
  '频道 {0}': 'Channels {0}',
  '风 {0}{1}级': 'Wind {0} force {1}',
  ' · 剩余 {0} 天': ' · {0} days left',
};

/// 英文模式下按模板翻译并填参数；中文模式填原模板。
String trf(String template, List<Object?> args) {
  var out = i18nEnglish ? (_templatesEn[template] ?? template) : template;
  for (var i = 0; i < args.length; i++) {
    out = out.replaceAll('{$i}', '${args[i]}');
  }
  return out;
}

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
