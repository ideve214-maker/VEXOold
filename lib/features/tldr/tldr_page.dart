import 'package:flutter/material.dart';
import '../../core/i18n/i18n.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/network/authenticated_client.dart';
import '../../core/theme/vexo_theme.dart';
import '../auth/session.dart';
import '../chat/chat_widgets.dart';
import '../profile/profile_widgets.dart';

/// 命令速查（tldr-pages，CC BY 4.0）。接口与字段照旧源码 34_tldr.js：
/// GET /api/tldr?q= → {items:[{name,platforms,languages}],attribution}；
/// GET /api/tldr?cmd= → {title,description,platform,examples:[{text,code}],
/// attribution}。入口旧版在社区页与小游戏并排。
class TldrPage extends ConsumerStatefulWidget {
  const TldrPage({super.key});

  @override
  ConsumerState<TldrPage> createState() => _TldrPageState();
}

class _TldrPageState extends ConsumerState<TldrPage> {
  final _query = TextEditingController();
  List<Map<String, dynamic>>? _items;
  Map<String, dynamic>? _attribution;
  bool _loading = false;
  String? _error;
  int _token = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _search(''));
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  Future<void> _search(String q) async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) return;
    final token = ++_token;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final reply = await ref
          .read(authenticatedClientProvider)
          .get('/api/tldr', query: {'q': q});
      if (!mounted || token != _token) return;
      if (!reply.ok) {
        setState(() {
          _loading = false;
          _items = const [];
          _error = '暂时无法获取命令目录，请检查网络后再试';
        });
        return;
      }
      final items = reply.json['items'];
      setState(() {
        _loading = false;
        _items = items is List
            ? items
                  .whereType<Map>()
                  .map((e) => Map<String, dynamic>.from(e))
                  .toList()
            : const [];
        final attr = reply.json['attribution'];
        _attribution = attr is Map ? Map<String, dynamic>.from(attr) : null;
      });
    } catch (_) {
      if (!mounted || token != _token) return;
      setState(() {
        _loading = false;
        _items = const [];
        _error = '暂时无法获取命令目录，请检查网络后再试';
      });
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: Text(tr('命令速查'))),
    body: PreviewGuard(
      child: WideContent(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
              child: TextField(
                controller: _query,
                decoration: InputDecoration(
                  hintText: tr('搜索命令，例如 ls、git、curl'),
                  prefixIcon: Icon(Icons.search),
                ),
                textInputAction: TextInputAction.search,
                onSubmitted: _search,
              ),
            ),
            Expanded(child: _body()),
            _Attribution(attribution: _attribution),
          ],
        ),
      ),
    ),
  );

  Widget _body() {
    if (_loading && _items == null) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null) {
      return StateMessage(
        text: _error!,
        onRetry: () => _search(_query.text.trim()),
      );
    }
    final items = _items ?? const [];
    if (items.isEmpty) return const StateMessage(text: '无命令结果');
    return ListView.separated(
      key: const PageStorageKey('tldr-list'),
      itemCount: items.length,
      separatorBuilder: (_, __) => const Divider(height: 1),
      itemBuilder: (context, i) {
        final item = items[i];
        final name = item['name']?.toString() ?? '';
        final platforms = item['platforms'] is List
            ? (item['platforms'] as List).join(' · ')
            : '';
        final languages = item['languages'] is List
            ? (item['languages'] as List).map((e) => e.toString()).toList()
            : const <String>[];
        final meta = [
          if (platforms.isNotEmpty) platforms,
          if (languages.contains('zh')) '中文',
        ].join(' · ');
        return ListTile(
          key: ValueKey('tldr-$name'),
          title: Text(name),
          subtitle: meta.isEmpty ? null : Text(meta),
          onTap: name.isEmpty
              ? null
              : () => context.push('/tldr/${Uri.encodeComponent(name)}'),
        );
      },
    );
  }
}

class TldrDetailPage extends ConsumerStatefulWidget {
  const TldrDetailPage({super.key, required this.command});
  final String command;

  @override
  ConsumerState<TldrDetailPage> createState() => _TldrDetailPageState();
}

class _TldrDetailPageState extends ConsumerState<TldrDetailPage> {
  Map<String, dynamic>? _page;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    if (ref.read(sessionProvider).phase != SessionPhase.signedIn) {
      if (mounted) setState(() => _loading = false);
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final reply = await ref
          .read(authenticatedClientProvider)
          .get('/api/tldr', query: {'cmd': widget.command});
      if (!mounted) return;
      if (!reply.ok) {
        setState(() {
          _loading = false;
          _error = '暂时无法获取命令说明，请检查网络后再试';
        });
        return;
      }
      setState(() {
        _loading = false;
        _page = reply.json;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = '暂时无法获取命令说明，请检查网络后再试';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final page = _page;
    final examples = page?['examples'] is List
        ? (page!['examples'] as List).whereType<Map>().toList()
        : const <Map>[];
    final attribution = page?['attribution'] is Map
        ? Map<String, dynamic>.from(page!['attribution'] as Map)
        : null;
    return Scaffold(
      appBar: AppBar(title: Text(widget.command)),
      body: PreviewGuard(
        child: WideContent(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : _error != null
              ? StateMessage(text: _error!, onRetry: _load)
              : page == null
              ? const StateMessage(text: '命令说明未加载')
              : ListView(
                  key: PageStorageKey('tldr-${widget.command}'),
                  padding: const EdgeInsets.all(16),
                  children: [
                    Text(
                      page['title']?.toString() ?? widget.command,
                      style: const TextStyle(
                        fontSize: 20,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    if ((page['description']?.toString() ?? '').isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text(
                        page['description'].toString(),
                        style: const TextStyle(fontSize: 15, height: 1.5),
                      ),
                    ],
                    if ((page['platform']?.toString() ?? '').isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text(
                        page['platform'].toString(),
                        style: const TextStyle(
                          fontSize: 13,
                          color: VexoColors.secondary,
                        ),
                      ),
                    ],
                    for (final example in examples) ...[
                      const SizedBox(height: 16),
                      if ((example['text']?.toString() ?? '').isNotEmpty)
                        Text(
                          example['text'].toString(),
                          style: const TextStyle(fontSize: 15, height: 1.5),
                        ),
                      if ((example['code']?.toString() ?? '').isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Material(
                          color: VexoColors.surface2,
                          borderRadius: BorderRadius.circular(8),
                          child: Padding(
                            padding: const EdgeInsets.all(12),
                            child: SelectableText(
                              example['code'].toString(),
                              style: const TextStyle(
                                fontFamily: 'monospace',
                                fontSize: 13,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ],
                    const SizedBox(height: 24),
                    _Attribution(attribution: attribution),
                  ],
                ),
        ),
      ),
    );
  }
}

class _Attribution extends StatelessWidget {
  const _Attribution({required this.attribution});
  final Map<String, dynamic>? attribution;

  @override
  Widget build(BuildContext context) {
    final text = attribution?['text']?.toString();
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 16),
      child: Text(
        (text == null || text.isEmpty)
            ? '内容来自 tldr-pages，按 CC BY 4.0 许可使用。'
            : text,
        style: const TextStyle(fontSize: 12, color: VexoColors.tertiary),
      ),
    );
  }
}
