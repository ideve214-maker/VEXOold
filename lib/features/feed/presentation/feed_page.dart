import 'dart:async';
import '../../../core/i18n/i18n.dart';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import '../../../core/cd/cd_binding.dart';
import '../../../core/cd/cd_api.dart';
import '../../../core/scroll/anchored_scroll_snapshot.dart';
import '../../../core/scroll/anchored_feed_view.dart';
import '../../../core/theme/vexo_theme.dart';
import '../../composer/presentation/compose_page.dart';
import '../../interest/state/interest_controller.dart';
import '../../assistant/state/assistant_controller.dart';
import '../../interest/presentation/interest_sheet.dart';
import '../../weather/data/weather_repository.dart';
import '../../weather/presentation/weather_card.dart';
import '../state/feed_controller.dart';
import 'post_card.dart';
import 'post_detail_page.dart';
import 'ad_card.dart';
import 'story_strip.dart';

const segmentLabels = ['为你推荐', '最新', '正在关注', '热门话题'];

class FeedPage extends StatelessWidget {
  const FeedPage({super.key});
  @override
  Widget build(BuildContext context) {
    try {
      ProviderScope.containerOf(context, listen: false);
    } on StateError {
      // Stage1 standalone preview/widget tests have no ProviderScope.
      return const _FeedContent(binding: null);
    }
    return Consumer(
      builder: (context, ref, _) {
        final binding = ref.watch(cdBindingProvider);
        return _FeedContent(key: ObjectKey(binding), binding: binding);
      },
    );
  }
}

class _FeedContent extends StatefulWidget {
  const _FeedContent({super.key, required this.binding});
  final CdBinding? binding;
  @override
  State<_FeedContent> createState() => _FeedContentState();
}

class _FeedContentState extends State<_FeedContent>
    with WidgetsBindingObserver {
  FeedSegment _selected = FeedSegment.recommend;
  final _loaded = <FeedSegment>{};
  late final _controllers = {
    for (final s in FeedSegment.values)
      s: AnchoredScrollController(
        account: widget.binding?.accountId ?? 'preview',
        route: '/home',
        segment: s.name,
      ),
  };
  WeatherRepository? weather;
  AdTracker? tracker;
  bool _foreground = true, _visible = true, _detail = false;
  final _hiddenAds = <String>{};
  DateTime? _hiddenOn;
  Timer? _refreshTimer;
  CdBinding? get b => widget.binding;
  bool get active => _foreground && _visible && !_detail;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (b != null) {
      weather = WeatherRepository(b!.api);
      tracker = AdTracker(b!.api);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) {
          _load(_selected);
          _weather();
          _interest();
        }
      });
      _refreshTimer = Timer.periodic(const Duration(seconds: 120), (_) {
        if (active) _refresh();
      });
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _visible = TickerMode.of(context);
    if (!active) {
      tracker?.pause();
      b?.onVisiblePosts?.call(_selected, {});
    }
  }

  Future<void> _weather() async {
    await weather?.load();
    if (mounted) setState(() {});
  }

  Future<void> _interest() async {
    final control = InterestController(b!);
    try {
      await control.load();
      if (!mounted ||
          !active ||
          control.preferences == null ||
          control.preferences!.onboarded) {
        return;
      }
      final dir = await getApplicationSupportDirectory();
      final file = File(
        p.join(
          dir.path,
          'vexo_int_asked_${base64Url.encode(utf8.encode(b!.accountId))}',
        ),
      );
      if (await file.exists() || !mounted || !active) return;
      await file.writeAsString('1');
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        builder: (_) => InterestSheet(controller: control, first: true),
      );
    } catch (_) {
      /* source hides unavailable interest endpoint */
    } finally {
      control.dispose();
    }
  }

  Future<void> _load(FeedSegment s) async {
    if (b == null || !_loaded.add(s)) return;
    try {
      await b!.feed.loadInitial(s);
    } catch (_) {
      _loaded.remove(s);
    }
  }

  Future<void> _refresh() async {
    try {
      await b?.feed.refresh(_selected);
    } catch (_) {}
  }

  void _select(FeedSegment s) {
    if (s == _selected) return;
    b?.onVisiblePosts?.call(_selected, {});
    tracker?.pause();
    setState(() => _selected = s);
    _load(s);
  }

  Future<void> _route(Widget page) async {
    if (!mounted || _detail) return;
    b?.onVisiblePosts?.call(_selected, {});
    tracker?.pause();
    setState(() => _detail = true);
    try {
      await Navigator.of(
        context,
        rootNavigator: true,
      ).push(MaterialPageRoute(builder: (_) => page));
    } finally {
      if (mounted) setState(() => _detail = false);
    }
  }

  void _open(String id) {
    if (b != null) _route(PostDetailPage(binding: b!, postId: id));
  }

  void _compose() {
    if (b != null) _route(ComposePage(binding: b!));
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (!mounted) return;
    final visible = s == AppLifecycleState.resumed;
    if (_foreground == visible) return;
    setState(() => _foreground = visible);
    if (!visible) {
      _hiddenOn = DateTime.now();
      tracker?.pause();
      b?.onVisiblePosts?.call(_selected, {});
    } else if (_hiddenOn == null ||
        DateTime.now().difference(_hiddenOn!) >= const Duration(seconds: 15)) {
      if (active) _refresh();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _refreshTimer?.cancel();
    tracker?.dispose();
    for (final c in _controllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  Widget _tabs() => Material(
    color: VexoColors.surface,
    child: Row(
      children: [
        for (final s in FeedSegment.values)
          Expanded(
            child: InkWell(
              onTap: () => _select(s),
              child: Semantics(
                button: true,
                selected: _selected == s,
                child: Container(
                  alignment: Alignment.center,
                  height: 48,
                  decoration: BoxDecoration(
                    border: Border(
                      bottom: BorderSide(
                        width: 3,
                        color: _selected == s
                            ? VexoColors.accent
                            : Colors.transparent,
                      ),
                    ),
                  ),
                  padding: const EdgeInsets.symmetric(horizontal: 2),
                  child: Text(
                    segmentLabels[s.index],
                    maxLines: 2,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 13,
                      color: _selected == s
                          ? VexoColors.accent
                          : VexoColors.secondary,
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('VEXO'),
      actions: [
        if (b == null)
          const IconButton(onPressed: null, icon: Icon(Icons.translate))
        else
        Consumer(
          builder: (context, ref, _) {
            final on = ref.watch(autoTranslateProvider);
            return IconButton(
              onPressed: () {
                ref.read(autoTranslateProvider.notifier).state = !on;
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(on ? '已关闭自动翻译' : '已开启自动翻译')),
                );
              },
              icon: Icon(Icons.translate,
                  color: on ? VexoColors.accent : null),
              tooltip: tr('自动翻译'),
            );
          },
        ),
        IconButton(
          onPressed: b == null ? null : _compose,
          icon: const Icon(Icons.add),
          tooltip: tr('发帖'),
        ),
        IconButton(
          onPressed: b?.onSearch,
          icon: const Icon(Icons.search),
          tooltip: tr('搜索'),
        ),
        IconButton(
          onPressed: b?.onNotifications,
          icon: const Icon(Icons.notifications_none),
          tooltip: tr('通知'),
        ),
      ],
    ),
    body: b == null
        ? Column(
            children: [
              _tabs(),
              Expanded(
                child: IndexedStack(
                  index: _selected.index,
                  children: [
                    for (final _ in FeedSegment.values)
                      Center(child: Text(tr('预览模式'))),
                  ],
                ),
              ),
            ],
          )
        : ListenableBuilder(
            listenable: b!.feedChanges,
            builder: (context, _) => IndexedStack(
              index: _selected.index,
              children: [
                for (final s in FeedSegment.values)
                  TickerMode(
                    enabled: active && s == _selected,
                    child: _SegmentView(
                      key: ValueKey(s),
                      binding: b!,
                      segment: s,
                      scroll: _controllers[s]!,
                      active: active && s == _selected,
                      tabs: _tabs,
                      weather: weather!,
                      tracker: tracker!,
                      hiddenAds: _hiddenAds,
                      open: _open,
                      compose: _compose,
                      onHideAd: (id) => setState(() => _hiddenAds.add(id)),
                      onDismissWeather: () =>
                          setState(() => weather!.dismissed = true),
                    ),
                  ),
              ],
            ),
          ),
  );
}

class _SegmentView extends StatefulWidget {
  const _SegmentView({
    super.key,
    required this.binding,
    required this.segment,
    required this.scroll,
    required this.active,
    required this.tabs,
    required this.weather,
    required this.tracker,
    required this.hiddenAds,
    required this.open,
    required this.compose,
    required this.onHideAd,
    required this.onDismissWeather,
  });
  final CdBinding binding;
  final FeedSegment segment;
  final AnchoredScrollController scroll;
  final bool active;
  final Widget Function() tabs;
  final WeatherRepository weather;
  final AdTracker tracker;
  final Set<String> hiddenAds;
  final void Function(String) open, onHideAd;
  final VoidCallback compose, onDismissWeather;
  @override
  State<_SegmentView> createState() => _SegmentViewState();
}

class _SegmentViewState extends State<_SegmentView> {
  bool _sticky = false, _scheduled = false, _moreBusy = false;
  CdBinding get b => widget.binding;
  AnchoredScrollController get scroll => widget.scroll;
  List<FeedPlacement> _placements = [];
  @override
  void initState() {
    super.initState();
    scroll.addListener(_scroll);
  }

  @override
  void dispose() {
    scroll.removeListener(_scroll);
    super.dispose();
  }

  Future<void> _more() async {
    if (_moreBusy || !widget.active) return;
    final dynamic state = b.segmentState(widget.segment);
    if (state.loading == true || state.hasMore != true) return;
    _moreBusy = true;
    try {
      await b.feed.loadMore(widget.segment);
    } catch (_) {
    } finally {
      _moreBusy = false;
    }
  }

  void _scroll() {
    if (!widget.active ||
        !scroll.hasClients ||
        !scroll.position.hasContentDimensions) {
      return;
    }
    final sticky = scroll.offset >= 160;
    if (sticky != _sticky && mounted) setState(() => _sticky = sticky);
    if (scroll.offset > 4 && scroll.position.extentAfter < 420) _more();
    _after();
  }

  void _after() {
    if (_scheduled || !widget.active) return;
    _scheduled = true;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _scheduled = false;
      if (!mounted ||
          !widget.active ||
          !scroll.hasClients ||
          !scroll.position.hasContentDimensions) {
        return;
      }
      final g = scroll.geometry;
      final start = scroll.offset + (_sticky ? 48 : 0);
      final viewport = scroll.position.viewportDimension - (_sticky ? 48 : 0);
      b.onVisiblePosts?.call(
        widget.segment,
        g
            .visiblePosts(start, viewport)
            .map((key) => key.substring('post:'.length))
            .toSet(),
      );
      final keys = <String>{};
      for (final row in _placements) {
        if (row.ad == null) continue;
        final adId = idOf(row.ad!['id']);
        if (adId == null) continue;
        final i = g.indices[row.key];
        if (i == null) continue;
        final extent = g.rows[i].extent;
        final overlap =
            (g.offsets[i + 1].clamp(start, start + viewport) -
            g.offsets[i].clamp(start, start + viewport));
        final key =
            '${widget.segment.name}:${b.adGeneration?.call(widget.segment) ?? 0}:${row.id}';
        if (overlap >= extent * .5) {
          keys.add(key);
          widget.tracker.visible(key, adId, true);
        }
      }
      widget.tracker.retainVisible(keys);
    });
  }

  @override
  Widget build(BuildContext context) {
    final all = b.rows(widget.segment);
    final ids = {
      for (final r in all)
        if (r.ad == null) r.id,
      ...?b.storyIds?.call(widget.segment),
    };
    final listenable = Listenable.merge(ids.map(b.postChanges).toList());
    return ListenableBuilder(
      listenable: listenable,
      builder: (context, _) => LayoutBuilder(
        builder: (context, box) {
          final dynamic state = b.segmentState(widget.segment);
          final scale = MediaQuery.textScalerOf(context);
          final factor = scale.scale(12) / 12;
          final viewH = MediaQuery.sizeOf(context).height;
          final placements = <FeedPlacement>[];
          for (final row in all) {
            if (row.ad != null) {
              final adId = idOf(row.ad!['id']);
              if (adId != null && !widget.hiddenAds.contains(adId)) {
                placements.add(row);
              }
            } else {
              final post = b.postOf(row.id);
              if (post != null && !isStory(post)) placements.add(row);
            }
          }
          _placements = placements;
          final stories =
              b.storyIds?.call(widget.segment) ??
              all
                  .where(
                    (r) =>
                        r.ad == null &&
                        b.postOf(r.id) != null &&
                        isStory(b.postOf(r.id)!),
                  )
                  .map((r) => r.id)
                  .toList();
          final showWeather =
              widget.weather.shown &&
              widget.weather.data != null &&
              !widget.weather.dismissed &&
              widget.weather.configured;
          final widgets = <String, Widget>{
            'header:story': StoryStrip(
              key: ValueKey('story:${widget.segment.name}'),
              binding: b,
              ids: stories,
            ),
            'header:compose': SizedBox(
              height: 56,
              child: ListTile(
                leading: const Icon(Icons.person_outline),
                title: Text(tr('分享一下你的新鲜事')),
                trailing: const Icon(Icons.image_outlined),
                onTap: widget.compose,
              ),
            ),
            'header:tabs': widget.tabs(),
            if (showWeather)
              'header:weather': WeatherCard(
                repository: widget.weather,
                binding: b,
                onDismiss: widget.onDismissWeather,
              ),
          };
          final geometry = AnchorGeometry([
            const AnchorRow('header:story', 104, isPost: false),
            const AnchorRow('header:compose', 56, isPost: false),
            const AnchorRow('header:tabs', 48, isPost: false),
            if (showWeather)
              AnchorRow(
                'header:weather',
                WeatherCard.height * factor.clamp(1.0, 2.5),
                isPost: false,
              ),
            for (final r in placements)
              if (r.ad != null)
                AnchorRow(
                  r.key,
                  AdCard.extent(
                    r.ad!,
                    box.maxWidth,
                    viewH,
                    factor.clamp(1.0, 3.0),
                  ),
                  isPost: false,
                )
              else
                AnchorRow(
                  r.key,
                  PostCard.extent(
                    b.postOf(r.id)!,
                    b,
                    box.maxWidth,
                    viewH,
                    scale,
                  ),
                ),
          ]);
          final rows = {for (final row in placements) row.key: row};
          _after();
          final pending = b.newPostsCount?.call(widget.segment) ?? 0;
          return Stack(
            children: [
              Positioned.fill(
                child: AnchoredFeedView(
                  controller: scroll,
                  geometry: geometry,
                  onRefresh: () async {
                    try {
                      await b.feed.refresh(widget.segment);
                    } catch (_) {}
                  },
                  itemBuilder: (_, i) {
                    final key = geometry.rows[i].key;
                    if (widgets.containsKey(key)) return widgets[key]!;
                    final row = rows[key]!;
                    if (row.ad != null) {
                      return AdCard(
                        binding: b,
                        ad: row.ad!,
                        tracker: widget.tracker,
                        onHide: () => widget.onHideAd(idOf(row.ad!['id'])!),
                      );
                    }
                    return ListenableBuilder(
                      listenable: b.postChanges(row.id),
                      builder: (context, _) {
                        final post = b.postOf(row.id);
                        return post == null
                            ? const SizedBox.shrink()
                            : PostCard(
                                binding: b,
                                post: post,
                                boosted: row.boosted,
                                onOpen: widget.open,
                                onComment: () => widget.open(row.id),
                              );
                      },
                    );
                  },
                  footer: SizedBox(
                    height: 72,
                    child: Center(
                      child: state.loading == true
                          ? const CircularProgressIndicator()
                          : state.error != null &&
                                state.error.toString().isNotEmpty
                          ? TextButton(
                              onPressed: () => b.feed.refresh(widget.segment),
                              child: Text(tr('加载失败 · 重试')),
                            )
                          : state.hasMore == true
                          ? TextButton(
                              onPressed: _more,
                              child: Text(tr('加载更多')),
                            )
                          : placements.isEmpty
                          ? Text(tr('暂无动态'))
                          : const SizedBox.shrink(),
                    ),
                  ),
                ),
              ),
              if (_sticky)
                Positioned(top: 0, left: 0, right: 0, child: widget.tabs()),
              if (pending > 0 && b.onNewPosts != null)
                Positioned(
                  top: _sticky ? 56 : 8,
                  left: 0,
                  right: 0,
                  child: Center(
                    child: FilledButton(
                      onPressed: () {
                        if (scroll.hasClients) scroll.jumpTo(0);
                        b.onNewPosts!();
                      },
                      child: Text(trf('有 {0} 条新动态', [pending > 99 ? "99+" : pending])),
                    ),
                  ),
                ),
              if (_sticky)
                Positioned(
                  right: 16,
                  bottom: 16,
                  child: FloatingActionButton.small(
                    heroTag: 'top:${widget.segment.name}',
                    onPressed: () {
                      if (scroll.hasClients) {
                        scroll.animateTo(
                          0,
                          duration: const Duration(milliseconds: 240),
                          curve: Curves.easeOutCubic,
                        );
                      }
                    },
                    tooltip: tr('回到顶部'),
                    child: const Icon(Icons.keyboard_arrow_up),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
