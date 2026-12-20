import 'package:flutter/material.dart';

import '../../core/theme/vexo_theme.dart';
import '../profile/profile_widgets.dart';

/// 小游戏目录。分类与条目照旧源码 31_games.js 的 GAMES 清单实读，
/// 游戏本体旧版按需从服务器加载（iframe）；原生版 WebView 容器未接入，
/// 点击只显示事实文本，不假装能玩（TODO 游戏容器选型后接入，
/// 时尚都市需 postMessage 传 token、不进 URL，照旧版 2.1.4 做法）。
class GameEntry {
  const GameEntry(this.id, this.name, this.desc, this.category, this.score);
  final String id;
  final String name;
  final String desc;
  final String category;
  final bool score;
}

const gameCategories = <(String, String)>[
  ('all', '全部'),
  ('board', '棋类'),
  ('puzzle', '益智'),
  ('casual', '休闲'),
];

const gameCatalog = <GameEntry>[
  GameEntry('gobang', '五子棋', '和电脑下五子棋。', 'board', false),
  GameEntry('c4', '四子棋', '先连成四子的一方获胜。', 'board', false),
  GameEntry('reversi', '黑白棋', '翻转对手的棋子。', 'board', false),
  GameEntry('chess', '中国象棋', '经典象棋对局。', 'board', false),
  GameEntry('mines', '扫雷', '标出所有地雷。', 'puzzle', false),
  GameEntry('2048', '2048', '滑动合并相同数字。', 'puzzle', true),
  GameEntry('calc24', '24点', '用四个数算出 24。', 'puzzle', false),
  GameEntry('sudoku', '数独', '填满九宫格。', 'puzzle', false),
  GameEntry('solitaire', '纸牌接龙', '把牌按花色收齐。', 'puzzle', false),
  GameEntry('snake', '贪吃蛇', '吃到食物就变长。', 'casual', true),
  GameEntry('tower', '盖楼', '把楼层叠得越高越好。', 'casual', true),
  GameEntry('fashion-city', '时尚都市', '开店赚钱，打造你的商业帝国。', 'casual', false),
];

class GamesPage extends StatefulWidget {
  const GamesPage({super.key});

  @override
  State<GamesPage> createState() => _GamesPageState();
}

class _GamesPageState extends State<GamesPage> {
  String _category = 'all';

  void _open(GameEntry game) {
    showDialog<void>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(game.name),
        content: const Text('游戏在应用内打开'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('关闭'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final visible = _category == 'all'
        ? gameCatalog
        : gameCatalog.where((g) => g.category == _category).toList();
    return Scaffold(
      appBar: AppBar(title: const Text('小游戏')),
      body: SafeArea(
        top: false,
        bottom: false,
        child: WideContent(
          child: Column(
            children: [
              SegmentBar(
                labels: [for (final c in gameCategories) c.$2],
                selected: gameCategories.indexWhere((c) => c.$1 == _category),
                onChanged: (i) =>
                    setState(() => _category = gameCategories[i].$1),
              ),
              const Divider(height: 1),
              Expanded(
                child: visible.isEmpty
                    ? const StateMessage(text: '这个分类还没有游戏')
                    : ListView.separated(
                        key: PageStorageKey('games-$_category'),
                        itemCount: visible.length,
                        separatorBuilder: (_, __) => const Divider(height: 1),
                        itemBuilder: (context, i) {
                          final game = visible[i];
                          return ListTile(
                            key: ValueKey('game-${game.id}'),
                            leading: const Icon(
                              Icons.sports_esports_outlined,
                              color: VexoColors.secondary,
                            ),
                            title: Text(game.name),
                            subtitle: Text(game.desc),
                            trailing: game.score
                                ? const Text(
                                    '记分',
                                    style: TextStyle(
                                      fontSize: 12,
                                      color: VexoColors.tertiary,
                                    ),
                                  )
                                : null,
                            onTap: () => _open(game),
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
