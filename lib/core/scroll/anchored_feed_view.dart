import 'package:flutter/material.dart';
import 'anchored_scroll_snapshot.dart';

/// Own one controller for each account / route / segment.
/// Corrections happen in viewport layout, before paint, not post-frame jumps.
class AnchoredScrollController extends ScrollController {
  AnchoredScrollController({
    required this.account,
    required this.route,
    required this.segment,
  }) : super(keepScrollOffset: false);
  final String account, route, segment;
  AnchorGeometry _geometry = AnchorGeometry([]);
  AnchorGeometry get geometry => _geometry;

  void setGeometry(AnchorGeometry next) {
    if (_geometry.sameAs(next)) return;
    _geometry = next;
    for (final position in positions) {
      (position as _AnchorPosition).updateGeometry(next);
    }
  }

  bool get atTop =>
      !hasClients || !position.hasContentDimensions || offset <= 4;

  @override
  ScrollPosition createScrollPosition(
    ScrollPhysics physics,
    ScrollContext context,
    ScrollPosition? oldPosition,
  ) {
    return _AnchorPosition(
      physics: physics,
      context: context,
      oldPosition: oldPosition,
      geometry: _geometry,
      account: account,
      route: route,
      segment: segment,
    );
  }
}

class _AnchorPosition extends ScrollPositionWithSingleContext {
  _AnchorPosition({
    required super.physics,
    required super.context,
    super.oldPosition,
    required AnchorGeometry geometry,
    required this.account,
    required this.route,
    required this.segment,
  }) : _geometry = geometry,
       super(keepScrollOffset: false);

  AnchorGeometry _geometry;
  AnchorGeometry? _beforeLayout;
  final String account, route, segment;

  void updateGeometry(AnchorGeometry next) {
    if (_geometry.sameAs(next)) return;
    _beforeLayout ??= _geometry;
    _geometry = next;
  }

  @override
  bool applyContentDimensions(double minScrollExtent, double maxScrollExtent) {
    final previous = _beforeLayout;
    // Current position at layout arrival, not the pixel at request initiation.
    final oldPixels = hasPixels ? pixels : 0.0;
    final accepted = super.applyContentDimensions(
      minScrollExtent,
      maxScrollExtent,
    );
    if (previous == null) return accepted;
    _beforeLayout = null;
    final target = ScrollSnapshot(
      previous,
      oldPixels,
      account: account,
      route: route,
      segment: segment,
    ).restore(_geometry, minScrollExtent, maxScrollExtent);
    if ((pixels - target).abs() > .01) {
      correctPixels(target);
      return false; // RenderViewport lays out again in the same frame.
    }
    return accepted;
  }
}

class AnchoredFeedView extends StatelessWidget {
  const AnchoredFeedView({
    super.key,
    required this.controller,
    required this.geometry,
    required this.itemBuilder,
    this.footer,
    this.onRefresh,
  });
  final AnchoredScrollController controller;
  final AnchorGeometry geometry;
  final Widget Function(BuildContext, int) itemBuilder;
  final Widget? footer;
  final Future<void> Function()? onRefresh;

  @override
  Widget build(BuildContext context) {
    controller.setGeometry(geometry);
    final view = CustomScrollView(
      controller: controller,
      physics: const AlwaysScrollableScrollPhysics(),
      slivers: [
        SliverVariedExtentList(
          itemExtentBuilder: (index, _) =>
              index < geometry.rows.length ? geometry.rows[index].extent : null,
          delegate: SliverChildBuilderDelegate(
            (context, index) => KeyedSubtree(
              key: ValueKey(geometry.rows[index].key),
              child: itemBuilder(context, index),
            ),
            childCount: geometry.rows.length,
            findChildIndexCallback: (key) =>
                key is ValueKey<String> ? geometry.indices[key.value] : null,
          ),
        ),
        if (footer != null) SliverToBoxAdapter(child: footer),
      ],
    );
    return onRefresh == null
        ? view
        : RefreshIndicator(onRefresh: onRefresh!, child: view);
  }
}
