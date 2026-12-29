import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/app_colors.dart';
import '../utils/bbox_utils.dart';

class BoundingBoxSpec {
  const BoundingBoxSpec({
    required this.bbox,
    required this.label,
    required this.confidence,
  });

  final List<double> bbox;
  final String label;
  final double confidence;
}

/// Selects clean non-overlapping boxes to draw:
/// - 0 or 1 box: returns as-is
/// - 2+ boxes: returns at most 2 boxes that are farthest apart (starting from
///   the highest-confidence detection).
List<BoundingBoxSpec> selectDisplayBoxes(
  List<BoundingBoxSpec> raw, {
  int maxBoxes = 2,
}) {
  if (raw.length <= 1 || maxBoxes <= 1) {
    if (raw.isEmpty) return const [];
    final sorted = [...raw]
      ..sort((a, b) => b.confidence.compareTo(a.confidence));
    return [sorted.first];
  }

  final valid = raw.where((b) => b.bbox.length == 4).toList()
    ..sort((a, b) => b.confidence.compareTo(a.confidence));
  if (valid.length <= 1) return valid;

  final primary = valid.first;
  Offset centerOf(BoundingBoxSpec s) => Offset(
        (s.bbox[0] + s.bbox[2]) / 2.0,
        (s.bbox[1] + s.bbox[3]) / 2.0,
      );

  final primaryCenter = centerOf(primary);
  BoundingBoxSpec? farthest;
  double bestDist = -1;

  for (var i = 1; i < valid.length; i++) {
    final c = centerOf(valid[i]);
    final dist = math.sqrt(
      math.pow(c.dx - primaryCenter.dx, 2) +
          math.pow(c.dy - primaryCenter.dy, 2),
    );
    if (dist > bestDist) {
      bestDist = dist;
      farthest = valid[i];
    }
  }

  if (farthest == null) return [primary];
  return [primary, farthest];
}

class BoundingBoxOverlay extends StatelessWidget {
  const BoundingBoxOverlay({
    super.key,
    required this.child,
    required this.boxes,
    this.sourceSize,
    this.maxBoxes = 2,
  });

  final Widget child;
  final List<BoundingBoxSpec> boxes;
  final Size? sourceSize;
  final int maxBoxes;

  @override
  Widget build(BuildContext context) {
    final displayBoxes = selectDisplayBoxes(boxes, maxBoxes: maxBoxes);
    if (displayBoxes.isEmpty) return child;

    return LayoutBuilder(
      builder: (context, constraints) {
        final renderSize = Size(constraints.maxWidth, constraints.maxHeight);
        return Stack(
          fit: StackFit.passthrough,
          clipBehavior: Clip.none,
          children: [
            child,
            ...displayBoxes.map((spec) {
              final rect = BboxUtils.toDisplayRect(
                bbox: spec.bbox,
                renderSize: renderSize,
                sourceSize: sourceSize,
              );
              if (rect == null) return const SizedBox.shrink();

              // Keep label compact and outside above the box when space allows
              // so it never covers or pads the detected leaf spot itself.
              final placeAbove = rect.top >= 20;
              final labelTop = placeAbove ? rect.top - 18 : rect.top + 2;
              final labelLeft = rect.left
                  .clamp(2.0, math.max(2.0, renderSize.width - 140))
                  .toDouble();

              return Stack(
                children: [
                  Positioned(
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height,
                    child: IgnorePointer(
                      child: DecoratedBox(
                        decoration: BoxDecoration(
                          border: Border.all(
                            color: AppColors.accent,
                            width: 1.5,
                          ),
                          borderRadius: BorderRadius.circular(3),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    left: labelLeft,
                    top: labelTop,
                    child: IgnorePointer(
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 5,
                          vertical: 1.5,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.primary.withValues(alpha: 0.9),
                          borderRadius: BorderRadius.circular(4),
                        ),
                        child: Text(
                          '${spec.label} ${(spec.confidence * 100).round()}%',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 9.5,
                            fontWeight: FontWeight.w700,
                            height: 1.15,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ),
                ],
              );
            }),
          ],
        );
      },
    );
  }
}

/// Fullscreen pinch-to-zoom & pan viewer for scanned crop images with accurate
/// bounding boxes drawn directly on top of the image.
class FullscreenImageViewer extends StatelessWidget {
  const FullscreenImageViewer({
    super.key,
    required this.image,
    this.boxes = const [],
    this.title = 'Scan Preview',
    this.sourceSize,
  });

  final Widget image;
  final List<BoundingBoxSpec> boxes;
  final String title;
  final Size? sourceSize;

  static Future<void> show(
    BuildContext context, {
    required Widget image,
    List<BoundingBoxSpec> boxes = const [],
    String title = 'Scan Preview',
    Size? sourceSize,
  }) {
    return Navigator.of(context).push(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => FullscreenImageViewer(
          image: image,
          boxes: boxes,
          title: title,
          sourceSize: sourceSize,
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        backgroundColor: Colors.black,
        foregroundColor: Colors.white,
        elevation: 0,
        title: Text(
          title,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),
      body: SafeArea(
        child: InteractiveViewer(
          minScale: 1.0,
          maxScale: 5.0,
          panEnabled: true,
          scaleEnabled: true,
          child: Center(
            child: boxes.isNotEmpty
                ? BoundingBoxOverlay(
                    boxes: boxes,
                    sourceSize: sourceSize,
                    child: image,
                  )
                : image,
          ),
        ),
      ),
    );
  }
}
