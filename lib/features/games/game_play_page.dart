import 'dart:convert';
import '../../core/i18n/i18n.dart';

import 'package:flutter/material.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/network/api_client.dart';
import '../auth/session.dart';
import 'games_page.dart';

/// 游戏内嵌网页：本体从服务器按需加载（照旧版 iframe 地址）。
/// 时尚都市登录 token 经 JS 消息传递，不进 URL（照旧版 postMessage）。
class GamePlayPage extends ConsumerStatefulWidget {
  const GamePlayPage({super.key, required this.game});
  final GameEntry game;

  @override
  ConsumerState<GamePlayPage> createState() => _GamePlayPageState();
}

class _GamePlayPageState extends ConsumerState<GamePlayPage> {
  InAppWebViewController? _controller;
  bool _loading = true;

  String get _url =>
      '$apiOrigin/updates/user/games/${widget.game.id}/index.html'
      '${widget.game.id == 'fashion-city' ? '?_g=20261219b' : ''}';

  Future<void> _sendToken() async {
    if (widget.game.id != 'fashion-city') return;
    final token = ref.read(sessionProvider.notifier).bearer;
    if (token == null || token.isEmpty) return;
    final payload = jsonEncode({'type': 'nova-token', 'token': token});
    await _controller?.evaluateJavascript(
      source:
          "window.dispatchEvent(new MessageEvent('message',"
          "{data:$payload,origin:location.origin}));",
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(widget.game.name)),
    body: InAppWebViewPlatform.instance == null
        ? Center(child: Text(tr('游戏加载中')))
        : Stack(
      children: [
        InAppWebView(
          initialUrlRequest: URLRequest(url: WebUri(_url)),
          initialSettings: InAppWebViewSettings(
            javaScriptEnabled: true,
            mediaPlaybackRequiresUserGesture: false,
          ),
          onWebViewCreated: (c) {
            _controller = c;
            c.addJavaScriptHandler(
              handlerName: 'novaTokenRequest',
              callback: (_) async {
                await _sendToken();
                return null;
              },
            );
          },
          onLoadStart: (_, __) => setState(() => _loading = true),
          onLoadStop: (_, __) async {
            if (mounted) setState(() => _loading = false);
            await _controller?.evaluateJavascript(
              source:
                  "window.addEventListener('message',function(e){"
                  "if(e.data&&e.data.type==='nova-token-request'&&"
                  "window.flutter_inappwebview){"
                  "window.flutter_inappwebview.callHandler('novaTokenRequest');}});",
            );
            await _sendToken();
          },
        ),
        if (_loading) const Center(child: CircularProgressIndicator()),
      ],
    ),
  );
}
