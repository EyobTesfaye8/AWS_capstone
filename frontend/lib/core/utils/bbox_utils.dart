import 'dart:math' as math;
import 'dart:ui';

class BboxUtils {
  BboxUtils._();

  /// Converts `[x1, y1, x2, y2]` coordinates into a display [Rect] for
  /// [renderSize]. Supports:
  /// - Normalized `0..1` coordinates (e.g. `[0.1, 0.2, 0.5, 0.6]`)
  /// - Pixel coordinates when [sourceSize] is known
  /// - Percentage `0..100` demo/compact boxes when [sourceSize] is omitted
  /// - Pixel coordinates fallback (> 100) when [sourceSize] is omitted
  static Rect? toDisplayRect({
    required List<double> bbox,
    required Size renderSize,
    Size? sourceSize,
  }) {
    if (bbox.length != 4 || renderSize.width <= 0 || renderSize.height <= 0) {
      return null;
    }

    final rawX1 = bbox[0];
    final rawY1 = bbox[1];
    final rawX2 = bbox[2];
    final rawY2 = bbox[3];
    final maxCoord = [rawX1, rawY1, rawX2, rawY2].reduce(math.max);

    late final double x1;
    late final double y1;
    late final double x2;
    late final double y2;

    if (maxCoord <= 1.0) {
      x1 = rawX1 * renderSize.width;
      y1 = rawY1 * renderSize.height;
      x2 = rawX2 * renderSize.width;
      y2 = rawY2 * renderSize.height;
    } else if (sourceSize != null &&
        sourceSize.width > 0 &&
        sourceSize.height > 0) {
      x1 = (rawX1 / sourceSize.width) * renderSize.width;
      y1 = (rawY1 / sourceSize.height) * renderSize.height;
      x2 = (rawX2 / sourceSize.width) * renderSize.width;
      y2 = (rawY2 / sourceSize.height) * renderSize.height;
    } else if (maxCoord <= 100.0) {
      x1 = (rawX1 / 100.0) * renderSize.width;
      y1 = (rawY1 / 100.0) * renderSize.height;
      x2 = (rawX2 / 100.0) * renderSize.width;
      y2 = (rawY2 / 100.0) * renderSize.height;
    } else {
      final inferredW = math.max(rawX2 * 1.15, 640.0);
      final inferredH = math.max(rawY2 * 1.15, 480.0);
      x1 = (rawX1 / inferredW) * renderSize.width;
      y1 = (rawY1 / inferredH) * renderSize.height;
      x2 = (rawX2 / inferredW) * renderSize.width;
      y2 = (rawY2 / inferredH) * renderSize.height;
    }

    final left = x1.clamp(0.0, renderSize.width);
    final top = y1.clamp(0.0, renderSize.height);
    final right = x2.clamp(0.0, renderSize.width);
    final bottom = y2.clamp(0.0, renderSize.height);

    if (right <= left || bottom <= top) return null;
    return Rect.fromLTRB(left, top, right, bottom);
  }
}
