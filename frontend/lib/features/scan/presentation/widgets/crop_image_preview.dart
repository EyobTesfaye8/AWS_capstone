import 'dart:typed_data';

import 'package:flutter/widgets.dart';

import 'crop_image_preview_web.dart'
    if (dart.library.io) 'crop_image_preview_io.dart' as platform_image;

class CropImagePreview extends StatelessWidget {
  final String? imagePath;
  final Uint8List? imageBytes;
  final double? width;
  final double? height;
  final BoxFit fit;
  final WidgetBuilder fallbackBuilder;

  const CropImagePreview({
    super.key,
    this.imagePath,
    this.imageBytes,
    this.width,
    this.height,
    this.fit = BoxFit.cover,
    required this.fallbackBuilder,
  });

  @override
  Widget build(BuildContext context) {
    if (imageBytes != null && imageBytes!.isNotEmpty) {
      return Image.memory(
        imageBytes!,
        width: width,
        height: height,
        fit: fit,
        errorBuilder: (context, _, _) => fallbackBuilder(context),
      );
    }

    final path = imagePath?.trim();
    if (path == null || path.isEmpty) {
      return fallbackBuilder(context);
    }

    return platform_image.buildPlatformImage(
      path,
      width: width,
      height: height,
      fit: fit,
      fallbackBuilder: fallbackBuilder,
    );
  }
}
