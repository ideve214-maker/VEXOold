import 'dart:typed_data';
import '../../core/i18n/i18n.dart';
import 'dart:io';
import 'dart:async';
import 'package:path_provider/path_provider.dart';
import 'package:path/path.dart' as path;
import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'package:media_kit/media_kit.dart';
import 'package:media_kit_video/media_kit_video.dart';
import 'media_repository.dart';
import '../../core/theme/vexo_theme.dart';

class MediaGrid extends StatelessWidget {
  const MediaGrid({
    super.key,
    required this.repository,
    required this.media,
    this.detail = false,
    this.onMore,
  });
  final MediaRepository repository;
  final List<MediaRef> media;
  final bool detail;
  final VoidCallback? onMore;
  static double heightFor(
    List<MediaRef> items,
    double width,
    double viewportHeight, {
    bool detail = false,
  }) {
    if (items.isEmpty) return 0;
    if (items.length == 1) {
      if (items.first.video) return width * 9 / 16;
      return math.min(
        width * 0.86,
        math.min(detail ? 560 : 380, viewportHeight * (detail ? 0.70 : 0.48)),
      );
    }
    final rows = detail ? (items.length / 2).ceil() : 1;
    return width * 9 / 16 * rows + (rows - 1) * 2;
  }

  @override
  Widget build(BuildContext context) {
    if (media.isEmpty) return const SizedBox.shrink();
    return LayoutBuilder(
      builder: (context, box) {
        final h = heightFor(
          media,
          box.maxWidth,
          MediaQuery.sizeOf(context).height,
          detail: detail,
        );
        final shown = detail ? media : media.take(4).toList();
        Widget cell(int i) => _MediaCell(
          key: ValueKey('${shown[i].id ?? shown[i].url}:$i'),
          repo: repository,
          ref: shown[i],
          extra: !detail && i == 3 ? media.length - 4 : 0,
          onTap: () {
            if (!detail && i == 3 && media.length > 4 && onMore != null) {
              onMore!();
              return;
            }
            Navigator.of(context, rootNavigator: true).push(
              MaterialPageRoute<void>(
                builder: (_) =>
                    MediaViewer(repository: repository, media: media, index: i),
              ),
            );
          },
        );
        Widget pair(int a, int b) => Row(
          children: [
            Expanded(child: cell(a)),
            const SizedBox(width: 2),
            Expanded(
              child: b < shown.length ? cell(b) : const SizedBox.expand(),
            ),
          ],
        );
        Widget content;
        if (shown.length == 1) {
          content = cell(0);
        } else if (shown.length == 2) {
          content = pair(0, 1);
        } else if (shown.length == 3 && !detail) {
          content = Row(
            children: [
              Expanded(child: cell(0)),
              const SizedBox(width: 2),
              Expanded(
                child: Column(
                  children: [
                    Expanded(child: cell(1)),
                    const SizedBox(height: 2),
                    Expanded(child: cell(2)),
                  ],
                ),
              ),
            ],
          );
        } else {
          content = Column(
            children: [
              for (var i = 0; i < shown.length; i += 2) ...[
                if (i > 0) const SizedBox(height: 2),
                Expanded(child: pair(i, i + 1)),
              ],
            ],
          );
        }
        return SizedBox(
          height: h,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(16),
            child: content,
          ),
        );
      },
    );
  }
}

class _MediaCell extends StatelessWidget {
  const _MediaCell({
    super.key,
    required this.repo,
    required this.ref,
    required this.extra,
    required this.onTap,
  });
  final MediaRepository repo;
  final MediaRef ref;
  final int extra;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) => GestureDetector(
    onTap: onTap,
    child: Stack(
      fit: StackFit.expand,
      children: [
        MediaImage(
          repository: repo,
          media: ref,
          preview: ref.video,
          fit: BoxFit.cover,
        ),
        if (ref.video)
          const Center(
            child: Icon(Icons.play_circle_fill, size: 42, color: Colors.white),
          ),
        if (extra > 0)
          ColoredBox(
            color: Colors.black54,
            child: Center(
              child: Text('+$extra', style: const TextStyle(fontSize: 24)),
            ),
          ),
      ],
    ),
  );
}

class MediaImage extends StatefulWidget {
  const MediaImage({
    super.key,
    required this.repository,
    required this.media,
    this.preview = false,
    this.fit = BoxFit.cover,
  });
  final MediaRepository repository;
  final MediaRef media;
  final bool preview;
  final BoxFit fit;
  @override
  State<MediaImage> createState() => _MediaImageState();
}

class _MediaImageState extends State<MediaImage> {
  late Future<Uint8List> _load;
  void _start() {
    _load = widget.repository.bytes(widget.media, preview: widget.preview);
  }

  @override
  void initState() {
    super.initState();
    _start();
  }

  @override
  void didUpdateWidget(covariant MediaImage old) {
    super.didUpdateWidget(old);
    if (old.repository != widget.repository ||
        old.media.id != widget.media.id ||
        old.media.url != widget.media.url ||
        old.preview != widget.preview) {
      _start();
    }
  }

  @override
  Widget build(BuildContext context) => FutureBuilder<Uint8List>(
    future: _load,
    builder: (context, snap) {
      if (snap.hasError) {
        return GestureDetector(
          onTap: () => setState(_start),
          child: ColoredBox(
            color: VexoColors.surface2,
            child: Center(child: Text(tr('媒体加载失败'))),
          ),
        );
      }
      if (!snap.hasData) return const ColoredBox(color: VexoColors.surface2);
      final w =
          MediaQuery.sizeOf(context).width *
          MediaQuery.devicePixelRatioOf(context);
      return Image.memory(
        snap.data!,
        fit: widget.fit,
        cacheWidth: w.clamp(64, 2048).toInt(),
        gaplessPlayback: true,
        errorBuilder: (_, __, ___) => Center(child: Text(tr('媒体加载失败'))),
      );
    },
  );
}

class MediaViewer extends StatefulWidget {
  const MediaViewer({
    super.key,
    required this.repository,
    required this.media,
    required this.index,
  });
  final MediaRepository repository;
  final List<MediaRef> media;
  final int index;
  @override
  State<MediaViewer> createState() => _MediaViewerState();
}

class _MediaViewerState extends State<MediaViewer> {
  late final PageController _page = PageController(initialPage: widget.index);
  late int _current = widget.index;
  @override
  void dispose() {
    _page.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: Colors.black,
    appBar: AppBar(title: Text('${_current + 1} / ${widget.media.length}')),
    body: PageView.builder(
      controller: _page,
      itemCount: widget.media.length,
      onPageChanged: (i) => setState(() => _current = i),
      itemBuilder: (_, i) {
        final ref = widget.media[i];
        if (ref.video) {
          return i == _current
              ? MediaVideo(
                  key: ValueKey(i),
                  repository: widget.repository,
                  media: ref,
                )
              : const SizedBox.shrink();
        }
        return InteractiveViewer(
          child: Center(
            child: MediaImage(
              repository: widget.repository,
              media: ref,
              fit: BoxFit.contain,
            ),
          ),
        );
      },
    ),
  );
}

class MediaVideo extends StatefulWidget {
  const MediaVideo({
    super.key,
    required this.repository,
    required this.media,
    this.autoplay = false,
    this.onEnded,
  });
  final MediaRepository repository;
  final MediaRef media;
  final bool autoplay;
  final VoidCallback? onEnded;
  @override
  State<MediaVideo> createState() => _MediaVideoState();
}

class _MediaVideoState extends State<MediaVideo> with WidgetsBindingObserver {
  Player? _player;
  VideoController? _controller;
  Directory? _scratch;
  bool _failed = false;
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _open();
  }

  Future<void> _open() async {
    try {
      // The native player has its own redirect handling. Download through
      // the HTTPS-only, no-redirect transport, then play a local temporary file.
      final bytes = await widget.repository.bytes(widget.media);
      if (!mounted || !widget.repository.api.active) return;
      final scratch = await (await getTemporaryDirectory()).createTemp(
        'vexo_video_',
      );
      _scratch = scratch;
      final file = File(path.join(scratch.path, 'clip.mp4'));
      await file.writeAsBytes(bytes, flush: true);
      if (!mounted || !widget.repository.api.active) {
        await scratch.delete(recursive: true);
        return;
      }
      MediaKit.ensureInitialized();
      final player = Player();
      _player = player;
      final controller = VideoController(player);
      if (widget.autoplay) await player.setVolume(0);
      player.stream.completed.listen((done) {
        if (done && mounted) widget.onEnded?.call();
      });
      if (!mounted) return;
      final autoplay = widget.autoplay && TickerMode.of(context);
      await player.open(Media(file.path), play: autoplay);
      if (mounted) setState(() => _controller = controller);
    } catch (_) {
      if (mounted) setState(() => _failed = true);
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) {
      _player?.pause();
    }
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!TickerMode.of(context)) _player?.pause();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    final player = _player;
    final scratch = _scratch;
    unawaited(() async {
      try {
        await player?.dispose();
      } finally {
        try {
          if (scratch != null && await scratch.exists()) {
            await scratch.delete(recursive: true);
          }
        } catch (_) {}
      }
    }());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _failed
      ? Center(child: Text(tr('视频加载失败')))
      : _controller == null
      ? const Center(child: CircularProgressIndicator())
      : Video(controller: _controller!);
}
