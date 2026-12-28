import 'package:flutter/widgets.dart';

Widget buildPlatformImage(
  String path, {
  double? width,
  double? height,
  BoxFit fit = BoxFit.cover,
  required WidgetBuilder fallbackBuilder,
}) {
  return Image.network(
    path,
    width: width,
    height: height,
    fit: fit,
    errorBuilder: (context, _, _) => fallbackBuilder(context),
  );
}
