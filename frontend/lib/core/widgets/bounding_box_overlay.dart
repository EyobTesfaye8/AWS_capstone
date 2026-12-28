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

class BoundingBoxOverlay extends StatelessWidget {
  const BoundingBoxOverlay({
    super.key,
    required this.child,
    required this.boxes,
    this.sourceSize,
  });

  final Widget child;
  final List<BoundingBoxSpec> boxes;
  final Size? sourceSize;

  @override
  Widget build(BuildContext context) {
    if (boxes.isEmpty) return child;

    return LayoutBuilder(
      builder: (context, constraints) {
        final renderSize = Size(constraints.maxWidth, constraints.maxHeight);
        return Stack(
          fit: StackFit.passthrough,
          children: [
            child,
            ...boxes.map((spec) {
              final rect = BboxUtils.toDisplayRect(
                bbox: spec.bbox,
                renderSize: renderSize,
                sourceSize: sourceSize,
              );
              if (rect == null) return const SizedBox.shrink();
              return Positioned(
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                child: Container(
                  decoration: BoxDecoration(
                    border: Border.all(color: AppColors.accent, width: 2),
                    borderRadius: BorderRadius.circular(6),
                  ),
                  alignment: Alignment.topLeft,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 6,
                      vertical: 2,
                    ),
                    decoration: const BoxDecoration(
                      color: AppColors.primary,
                      borderRadius: BorderRadius.only(
                        topLeft: Radius.circular(4),
                        bottomRight: Radius.circular(6),
                      ),
                    ),
                    child: Text(
                      '${spec.label} ${(spec.confidence * 100).round()}%',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
                ),
              );
            }),
          ],
        );
      },
    );
  }
}
