import 'package:flutter/material.dart';

import '../theme/app_colors.dart';

class RiskAlertBanner extends StatelessWidget {
  const RiskAlertBanner({
    super.key,
    required this.title,
    this.subtitle,
    this.isHighSeverity = false,
    this.onTap,
  });

  final String title;
  final String? subtitle;
  final bool isHighSeverity;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final bg = isHighSeverity ? AppColors.dangerBg : AppColors.warningBg;
    final fg = isHighSeverity ? AppColors.dangerFg : AppColors.warningFg;

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: fg.withValues(alpha: 0.2)),
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(Icons.warning_amber_rounded, color: fg, size: 18),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      color: fg,
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  if (subtitle != null && subtitle!.isNotEmpty) ...[
                    const SizedBox(height: 3),
                    Text(
                      subtitle!,
                      style: TextStyle(
                        color: fg.withValues(alpha: 0.85),
                        fontSize: 12,
                        height: 1.35,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
