import 'dart:math' as math;
import 'package:flutter/foundation.dart';

@immutable
class AnchorRow {
  const AnchorRow(this.key, this.extent, {this.isPost = true});
  final String key;
  final double extent;
  final bool isPost;
}

/// Layout contract: every row has a known exact extent for the active width.
/// The list and anchors use the same prefix geometry (no offscreen guessing).
class AnchorGeometry {
  AnchorGeometry(List<AnchorRow> rows)
    : rows = List.unmodifiable(rows),
      offsets = [0],
      indices = {} {
    for (var i = 0; i < rows.length; i++) {
      final row = rows[i];
      if (!row.extent.isFinite ||
          row.extent <= 0 ||
          indices.containsKey(row.key)) {
        throw ArgumentError('Invalid anchor geometry');
      }
      indices[row.key] = i;
      offsets.add(offsets.last + row.extent);
    }
  }
  final List<AnchorRow> rows;
  final List<double> offsets;
  final Map<String, int> indices;

  double get extent => offsets.last;
  double? offsetOf(String key) =>
      indices.containsKey(key) ? offsets[indices[key]!] : null;

  bool sameAs(AnchorGeometry other) {
    if (rows.length != other.rows.length) return false;
    for (var i = 0; i < rows.length; i++) {
      final a = rows[i], b = other.rows[i];
      if (a.key != b.key || a.extent != b.extent || a.isPost != b.isPost) {
        return false;
      }
    }
    return true;
  }

  int indexAt(double pixels) {
    if (rows.isEmpty) return -1;
    var lo = 0, hi = rows.length;
    while (lo < hi) {
      final mid = (lo + hi) ~/ 2;
      if (offsets[mid + 1] <= pixels) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    return math.min(lo, rows.length - 1);
  }

  Set<String> visiblePosts(double pixels, double viewport) {
    if (rows.isEmpty || viewport <= 0) return {};
    final first = indexAt(pixels);
    return {
      for (
        var i = first;
        i < rows.length && offsets[i] < pixels + viewport;
        i++
      )
        if (rows[i].isPost &&
            math.min(offsets[i + 1], pixels + viewport) -
                    math.max(offsets[i], pixels) >=
                rows[i].extent * .5)
          rows[i].key,
    };
  }
}

/// Session/route/segment are provided by the owning scroll controller.
class ScrollSnapshot {
  const ScrollSnapshot(
    this.geometry,
    this.pixels, {
    required this.account,
    required this.route,
    required this.segment,
  });
  final AnchorGeometry geometry;
  final double pixels;
  final String account, route, segment;

  double restore(AnchorGeometry next, double min, double max) {
    if (pixels <= 4.0 || geometry.rows.isEmpty || next.rows.isEmpty) {
      return min;
    }
    final first = geometry.indexAt(pixels);
    var anchor = first;
    // Prefer a real visible post rather than an ad anchor.
    while (anchor < geometry.rows.length && !geometry.rows[anchor].isPost) {
      anchor++;
    }
    if (anchor >= geometry.rows.length) anchor = first;
    double? target(int i) {
      final row = geometry.rows[i];
      if (!row.isPost && i != anchor) return null;
      final offset = next.offsetOf(row.key);
      if (offset == null) return null;
      return offset - (geometry.offsets[i] - pixels);
    }

    var value = target(anchor);
    for (var i = anchor + 1; value == null && i < geometry.rows.length; i++) {
      value = target(i);
    }
    for (var i = anchor - 1; value == null && i >= 0; i--) {
      value = target(i);
    }
    return (value ?? pixels).clamp(min, max).toDouble();
  }
}
