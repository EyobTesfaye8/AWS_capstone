import 'package:flutter/material.dart';

/// Demo mode UI has been removed now that live AWS services are integrated.
class DemoModeBanner extends StatelessWidget {
  const DemoModeBanner({
    super.key,
    this.text = '',
    this.onTap,
  });

  final String text;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => const SizedBox.shrink();
}
