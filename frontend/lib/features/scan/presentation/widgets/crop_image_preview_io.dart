import 'dart:io';

import 'package:flutter/widgets.dart';

Widget buildPlatformImage(
  String path, {
  double? width,
  double? height,
  BoxFit fit = BoxFit.cover,
  required WidgetBuilder fallbackBuilder,
}) {
  final uri = Uri.tryParse(path);
  final isRemote =
      uri != null && (uri.scheme == 'http' || uri.scheme == 'https');

  if (isRemote) {
    return Image.network(
      path,
      width: width,
      height: height,
      fit: fit,
      errorBuilder: (context, _, _) => fallbackBuilder(context),
    );
  }

  final file = uri != null && uri.scheme == 'file'
      ? File.fromUri(uri)
      : File(path);

  return Image.file(
    file,
    width: width,
    height: height,
    fit: fit,
    errorBuilder: (context, _, _) => fallbackBuilder(context),
  );
}
