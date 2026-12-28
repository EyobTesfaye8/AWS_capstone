import 'package:flutter/material.dart';

import '../theme/app_colors.dart';

class StatusPill extends StatelessWidget {
  const StatusPill({
    super.key,
    required this.label,
    required this.backgroundColor,
    required this.foregroundColor,
    this.dotColor,
  });

  final String label;
  final Color backgroundColor;
  final Color foregroundColor;
  final Color? dotColor;

  factory StatusPill.diagnosed() => const StatusPill(
        label: 'Diagnosed',
        backgroundColor: AppColors.diagnosedBg,
        foregroundColor: AppColors.diagnosedFg,
      );

  factory StatusPill.healthy() => const StatusPill(
        label: 'Healthy',
        backgroundColor: AppColors.healthyBg,
        foregroundColor: AppColors.healthyFg,
      );

  factory StatusPill.inReview() => const StatusPill(
        label: 'In review',
        backgroundColor: AppColors.warningBg,
        foregroundColor: AppColors.warningFg,
        dotColor: AppColors.warningDot,
      );

  factory StatusPill.resolved() => const StatusPill(
        label: 'Resolved',
        backgroundColor: AppColors.softGreen,
        foregroundColor: AppColors.primary,
      );

  factory StatusPill.pending() => const StatusPill(
        label: 'Pending',
        backgroundColor: AppColors.warningBg,
        foregroundColor: AppColors.warningFg,
        dotColor: AppColors.warningDot,
      );

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(20),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(
              color: dotColor ?? foregroundColor,
              shape: BoxShape.circle,
            ),
          ),
          const SizedBox(width: 6),
          Text(
            label,
            style: TextStyle(
              color: foregroundColor,
              fontSize: 11,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}
