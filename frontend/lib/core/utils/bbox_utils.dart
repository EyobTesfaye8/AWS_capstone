import 'dart:ui';

/// Converts `[x1, y1, x2, y2]` bounding boxes (either normalized 0..1 or
/// pixel coordinates relative to image dimensions) into a widget [Rect].
class BboxUtils {
  BboxUtils._();

  static Rect? toDisplayRect({
    required List<int> bbox,
    required Size renderSize,
    Size? sourceSize,
  }) {
    if (bbox.length != 4) return null;

    final x1 = bbox[0].toDouble();
    final y1 = bbox[1].toDouble();
    final x2 = bbox[2].toDouble();
    final y2 = bbox[3].toDouble();

    if (x2 <= x1 || y2 <= y1) return null;

    if (sourceSize != null && sourceSize.width > 0 && sourceSize.height > 0) {
      final sx = renderSize.width / sourceSize.width;
      final sy = renderSize.height / sourceSize.height;
      return Rect.fromLTRB(
        (x1 * sx).clamp(0, renderSize.width),
        (y1 * sy).clamp(0, renderSize.height),
        (x2 * sx).clamp(0, renderSize.width),
        (y2 * sy).clamp(0, renderSize.height),
      );
    }

    // Percentage/normalized 0..100 fallback
    if (x2 <= 100 && y2 <= 100) {
      return Rect.fromLTRB(
        (x1 / 100) * renderSize.width,
        (y1 / 100) * renderSize.height,
        (x2 / 100) * renderSize.width,
        (y2 / 100) * renderSize.height,
      );
    }

    return null;
  }
}
